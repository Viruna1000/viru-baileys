import { EventEmitter } from 'node:events';
import type { AutoAnswerConfig } from '../calls/CallAutoAnswer.js';
import type { ViruAuthAdapter } from '../auth/types.js';
import { CommandRouter } from '../commands/CommandRouter.js';
import type { ViruSocketOptions, ViruSocketHandle } from '../core/createViruSocket.js';
import { ConcurrencyLimiter } from './ConcurrencyLimiter.js';
import { MemoryGuard, type MemorySnapshot } from './MemoryGuard.js';
import { SharedCaches, type SharedCachesOptions } from './SharedCaches.js';

export type BotLifecycleStatus = 'starting' | 'qr' | 'open' | 'reconnecting' | 'paused' | 'stopped' | 'logged_out' | 'error';

export interface PooledBotSpec {
  botId: string;
  auth: ViruAuthAdapter;
  phoneNumber?: string;
  browser?: [string, string, string];
  autoAnswer?: AutoAnswerConfig;
  socketOptions?: Partial<ViruSocketOptions>;
  onMessage?: ViruSocketOptions['onMessage'];
}

export interface PooledBotInfo {
  botId: string;
  status: BotLifecycleStatus;
  connectedAt?: number;
  reconnectAttempts: number;
  lastError?: string;
  qr?: string;
  pairingCode?: string;
  callsEnabled: boolean;
  answeredCalls: number;
  rejectedCalls: number;
}

export interface BotPoolOptions {
  /** Max bots allowed inside one dyno process (Heroku 512MB target: 50). */
  maxBots?: number;
  /** Max concurrent socket handshakes during boot/reconnect storms. */
  maxConcurrentConnects?: number;
  /** Max concurrent active VoIP calls across ALL 50 bots sharing the 512MB dyno. */
  globalMaxConcurrentCalls?: number;
  /** Dyno RAM limit in MB (Heroku Eco/Basic = 512). */
  memoryLimitMB?: number;
  softMemoryLimitMB?: number;
  hardMemoryLimitMB?: number;
  /** Cache sizing shared across all 50 bots. */
  cacheOptions?: SharedCachesOptions;
  /** Shared O(1) command router across all 50 bots. */
  commandRouter?: CommandRouter;
  /** Custom factory (used by unit tests & 50-bot RAM benchmark without hitting live WA servers). */
  socketFactory?: (spec: PooledBotSpec, ctx: BotPoolFactoryContext) => Promise<ViruSocketHandle>;
}

export interface BotPoolFactoryContext {
  caches: SharedCaches;
  globalCallLimiter: ConcurrencyLimiter;
  memoryGuard: MemoryGuard;
  commandRouter?: CommandRouter;
  onStatus: (status: BotLifecycleStatus, extra?: { qr?: string; pairingCode?: string; error?: string }) => void;
}

interface PoolEntry {
  spec: PooledBotSpec;
  status: BotLifecycleStatus;
  handle?: ViruSocketHandle;
  connectedAt?: number;
  reconnectAttempts: number;
  lastError?: string;
  qr?: string;
  pairingCode?: string;
}

/**
 * Multi-tenant BotPool built to run up to 50 concurrent WhatsApp bots inside ONE
 * Heroku 512MB RAM Node.js dyno by sharing:
 *   1. One V8 process & module graph
 *   2. One singleton Rust/WASM VoIP engine (lazy-loaded only when calls are enabled)
 *   3. One bounded SharedCaches LRU pool
 *   4. One shared O(1) CommandRouter
 *   5. One global call concurrency semaphore + MemoryGuard throttle
 *   6. Staggered connection handshake queue
 */
export class BotPool extends EventEmitter {
  public readonly maxBots: number;
  public readonly caches: SharedCaches;
  public readonly connectLimiter: ConcurrencyLimiter;
  public readonly globalCallLimiter: ConcurrencyLimiter;
  public readonly memoryGuard: MemoryGuard;
  public readonly commandRouter?: CommandRouter;

  private readonly entries = new Map<string, PoolEntry>();
  private readonly socketFactory?: BotPoolOptions['socketFactory'];
  private shuttingDown = false;

  constructor(options: BotPoolOptions = {}) {
    super();
    this.maxBots = options.maxBots ?? 50;
    this.caches = new SharedCaches(options.cacheOptions);
    this.connectLimiter = new ConcurrencyLimiter(options.maxConcurrentConnects ?? 5, Math.max(100, this.maxBots * 2));
    this.globalCallLimiter = new ConcurrencyLimiter(options.globalMaxConcurrentCalls ?? 2, 0);
    this.commandRouter = options.commandRouter;
    this.socketFactory = options.socketFactory;

    this.memoryGuard = new MemoryGuard({
      limitMB: options.memoryLimitMB ?? 512,
      softLimitMB: options.softMemoryLimitMB ?? 380,
      hardLimitMB: options.hardMemoryLimitMB ?? 440,
      onTrim: () => {
        this.caches.trim(this.memoryGuard.level === 'hard');
        this.commandRouter?.trimCaches();
      },
    });
    this.memoryGuard.on('levelChange', (snap: MemorySnapshot, prev) => {
      this.emit('memoryLevel', snap, prev);
    });
    this.memoryGuard.start();
  }

  get size(): number {
    return this.entries.size;
  }

  listBots(): PooledBotInfo[] {
    const out: PooledBotInfo[] = [];
    for (const e of this.entries.values()) {
      const callStats = e.handle?.calls?.stats();
      out.push({
        botId: e.spec.botId,
        status: e.status,
        connectedAt: e.connectedAt,
        reconnectAttempts: e.reconnectAttempts,
        lastError: e.lastError,
        qr: e.qr,
        pairingCode: e.pairingCode,
        callsEnabled: Boolean(callStats?.enabled ?? e.spec.autoAnswer?.enabled),
        answeredCalls: callStats?.answeredTotal ?? 0,
        rejectedCalls: callStats?.rejectedTotal ?? 0,
      });
    }
    return out;
  }

  getBot(botId: string): ViruSocketHandle | undefined {
    return this.entries.get(botId)?.handle;
  }

  async addBot(spec: PooledBotSpec): Promise<ViruSocketHandle> {
    if (this.shuttingDown) throw new Error('BotPool is shutting down');
    if (this.entries.has(spec.botId)) {
      throw new Error(`Bot "${spec.botId}" already exists in pool`);
    }
    if (this.entries.size >= this.maxBots) {
      throw new Error(`BotPool limit reached (${this.maxBots} bots max)`);
    }

    const entry: PoolEntry = {
      spec,
      status: 'starting',
      reconnectAttempts: 0,
    };
    this.entries.set(spec.botId, entry);
    this.emit('botStatus', spec.botId, 'starting');

    const factoryCtx: BotPoolFactoryContext = {
      caches: this.caches,
      globalCallLimiter: this.globalCallLimiter,
      memoryGuard: this.memoryGuard,
      commandRouter: this.commandRouter,
      onStatus: (status, extra) => {
        entry.status = status;
        if (status === 'open') {
          entry.connectedAt = Date.now();
          entry.qr = undefined;
          entry.lastError = undefined;
        }
        if (status === 'reconnecting') entry.reconnectAttempts += 1;
        if (extra?.qr !== undefined) entry.qr = extra.qr;
        if (extra?.pairingCode !== undefined) entry.pairingCode = extra.pairingCode;
        if (extra?.error !== undefined) entry.lastError = extra.error;
        this.emit('botStatus', spec.botId, status, extra);
      },
    };

    try {
      const handle = await this.connectLimiter.run(async () => {
        if (this.socketFactory) {
          return this.socketFactory(spec, factoryCtx);
        }
        const { createViruSocket } = await import('../core/createViruSocket.js');
        const botCaches = this.caches.forBot(spec.botId);
        return createViruSocket({
          botId: spec.botId,
          auth: spec.auth,
          browser: spec.browser,
          phoneNumber: spec.phoneNumber,
          autoAnswer: spec.autoAnswer,
          commandRouter: this.commandRouter,
          globalCallLimiter: this.globalCallLimiter,
          sharedCooldowns: this.caches.cooldownLru,
          memoryGuard: this.memoryGuard,
          msgRetryCounterCache: botCaches.msgRetryCounterCache,
          userDevicesCache: botCaches.userDevicesCache,
          cachedGroupMetadata: botCaches.cachedGroupMetadata,
          onGroupMetadataUpdate: botCaches.setGroupMetadata,
          onMessage: spec.onMessage,
          onStatus: factoryCtx.onStatus,
          ...spec.socketOptions,
        });
      });

      entry.handle = handle;
      return handle;
    } catch (err) {
      entry.status = 'error';
      entry.lastError = err instanceof Error ? err.message : String(err);
      this.entries.delete(spec.botId);
      throw err;
    }
  }

  async addBotsBatch(specs: PooledBotSpec[]): Promise<{ started: string[]; failed: Array<{ botId: string; error: string }> }> {
    const started: string[] = [];
    const failed: Array<{ botId: string; error: string }> = [];
    await Promise.all(
      specs.map(async (spec) => {
        try {
          await this.addBot(spec);
          started.push(spec.botId);
        } catch (err) {
          failed.push({ botId: spec.botId, error: err instanceof Error ? err.message : String(err) });
        }
      })
    );
    return { started, failed };
  }

  async removeBot(botId: string, clearSession = false): Promise<boolean> {
    const entry = this.entries.get(botId);
    if (!entry) return false;
    this.entries.delete(botId);
    await entry.handle?.destroy().catch(() => {});
    if (clearSession) await entry.spec.auth.clearSession().catch(() => {});
    else await entry.spec.auth.close().catch(() => {});
    entry.status = 'stopped';
    this.emit('botStatus', botId, 'stopped');
    return true;
  }

  async pauseBot(botId: string): Promise<boolean> {
    const entry = this.entries.get(botId);
    if (!entry) return false;
    await entry.handle?.destroy().catch(() => {});
    entry.handle = undefined;
    entry.status = 'paused';
    this.emit('botStatus', botId, 'paused');
    return true;
  }

  async resumeBot(botId: string): Promise<ViruSocketHandle | undefined> {
    const entry = this.entries.get(botId);
    if (!entry) return undefined;
    if (entry.handle) return entry.handle;
    const spec = entry.spec;
    this.entries.delete(botId);
    return this.addBot(spec);
  }

  async restartBot(botId: string): Promise<ViruSocketHandle | undefined> {
    const entry = this.entries.get(botId);
    if (!entry) return undefined;
    const spec = entry.spec;
    await this.removeBot(botId, false);
    return this.addBot(spec);
  }

  metrics() {
    const byStatus: Record<string, number> = {};
    let answeredCalls = 0;
    let rejectedCalls = 0;
    for (const e of this.entries.values()) {
      byStatus[e.status] = (byStatus[e.status] ?? 0) + 1;
      const cs = e.handle?.calls?.stats();
      if (cs) {
        answeredCalls += cs.answeredTotal;
        rejectedCalls += cs.rejectedTotal;
      }
    }
    const memory = this.memoryGuard.sample();
    const perBotRssMB = this.entries.size > 0 ? +(memory.rssMB / this.entries.size).toFixed(2) : 0;
    return {
      bots: {
        total: this.entries.size,
        max: this.maxBots,
        byStatus,
      },
      calls: {
        globalActive: this.globalCallLimiter.active,
        globalMax: this.globalCallLimiter.maxConcurrency,
        answeredTotal: answeredCalls,
        rejectedTotal: rejectedCalls,
      },
      caches: this.caches.stats(),
      connects: {
        active: this.connectLimiter.active,
        pending: this.connectLimiter.pending,
      },
      memory: {
        ...memory,
        perBotRssMB,
      },
      uptimeSec: Math.floor(process.uptime()),
    };
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    this.memoryGuard.stop();
    const ids = [...this.entries.keys()];
    await Promise.allSettled(ids.map((id) => this.removeBot(id, false)));
    this.caches.trim(true);
    this.removeAllListeners();
  }
}
