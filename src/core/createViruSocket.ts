import { Boom } from '@hapi/boom';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  type AnyMessageContent,
  type CacheStore,
  type GroupMetadata,
  type MiscMessageGenerationOptions,
  type UserFacingSocketConfig,
  type WAMessage,
  type WASocket,
} from 'baileys';
import { LRUCache } from 'lru-cache';
import type { ViruAuthAdapter } from '../auth/types.js';
import { ViruCallController, type AutoAnswerConfig } from '../calls/CallAutoAnswer.js';
import type { CommandRouter } from '../commands/CommandRouter.js';
import { sendAlbum, type AlbumMediaItem } from '../messages/media.js';
import {
  makeCarouselContent,
  makeListContent,
  makeNativeFlowContent,
  makeReplyButtonsContent,
} from '../messages/interactive.js';
import { buildRichResponseMessage, type RichResponseOptions } from '../messages/richResponse.js';
import type { BotLifecycleStatus } from '../pool/BotPool.js';
import type { ConcurrencyLimiter } from '../pool/ConcurrencyLimiter.js';
import type { MemoryGuard } from '../pool/MemoryGuard.js';
import { RateLimiter } from '../security/RateLimiter.js';
import { ViruBrowsers } from './branding.js';

/** Minimal pino-compatible silent logger (avoids allocating log objects across 50 bots). */
export const silentLogger = {
  level: 'silent',
  child() {
    return this;
  },
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
};

export interface ViruSocketOptions {
  botId: string;
  auth: ViruAuthAdapter;
  browser?: [string, string, string];
  phoneNumber?: string;
  /** Pin WA version tuple or pass `false` to skip remote fetch on boot (saves memory & startup time). */
  version?: [number, number, number] | false;
  /** Auto-reconnect on transient disconnects (default: true). */
  autoReconnect?: boolean;
  /** Max exponential backoff delay between reconnects (default: 60s). */
  maxReconnectDelayMs?: number;
  /** Enable VoIP call controller even if `autoAnswer.enabled` is false (default: false = lazy). */
  enableCalling?: boolean;
  /** Auto-answer voice/video call settings. */
  autoAnswer?: AutoAnswerConfig;
  /** Shared O(1) command router. */
  commandRouter?: CommandRouter;
  /** Shared global call limiter (for 50-bot pools). */
  globalCallLimiter?: ConcurrencyLimiter;
  /** Shared caller cooldown LRU. */
  sharedCooldowns?: LRUCache<string, { expiresAt: number }>;
  /** Shared MemoryGuard. */
  memoryGuard?: MemoryGuard;
  /** Bounded shared caches injected by BotPool. */
  msgRetryCounterCache?: CacheStore;
  userDevicesCache?: CacheStore;
  cachedGroupMetadata?: (jid: string) => Promise<GroupMetadata | undefined>;
  onGroupMetadataUpdate?: (jid: string, meta: GroupMetadata) => void;
  /** Anti-ban outgoing rate limiter config (optional). */
  rateLimit?: { maxPerWindow?: number; windowMs?: number; minJitterMs?: number; maxJitterMs?: number };
  /** Ignore noisy JIDs by default (`status@broadcast` / newsletters) unless opted in. */
  ignoreBroadcasts?: boolean;
  ignoreNewsletters?: boolean;
  /** Additional Baileys socket config overrides. */
  baileysConfig?: Partial<UserFacingSocketConfig>;
  /** Custom incoming message handler. */
  onMessage?: (ctx: { botId: string; sock: WASocket; msg: WAMessage; type: string }) => Promise<void> | void;
  /** Lifecycle status callback. */
  onStatus?: (status: BotLifecycleStatus, extra?: { qr?: string; pairingCode?: string; error?: string }) => void;
}

export interface ViruHelperApi {
  readonly botId: string;
  sendAlbum(jid: string, items: AlbumMediaItem[], options?: MiscMessageGenerationOptions): ReturnType<typeof sendAlbum>;
  sendRichResponse(jid: string, options: RichResponseOptions, quoted?: WAMessage): Promise<WAMessage | undefined>;
  sendReplyButtons(
    jid: string,
    options: Parameters<typeof makeReplyButtonsContent>[0],
    quoted?: WAMessage
  ): Promise<WAMessage | undefined>;
  sendList(
    jid: string,
    options: Parameters<typeof makeListContent>[0],
    quoted?: WAMessage
  ): Promise<WAMessage | undefined>;
  sendNativeFlow(
    jid: string,
    options: Parameters<typeof makeNativeFlowContent>[0],
    quoted?: WAMessage
  ): Promise<WAMessage | undefined>;
  sendCarousel(
    jid: string,
    options: Parameters<typeof makeCarouselContent>[0],
    quoted?: WAMessage
  ): Promise<WAMessage | undefined>;
  /** Sends a raw proto payload via `relayMessage` (opt-in advanced helper). */
  sendRawProto(jid: string, message: Record<string, unknown>, messageId?: string): Promise<string>;
  /** Checks anti-ban rate limiter before sending. */
  sendSafe(jid: string, content: AnyMessageContent, options?: MiscMessageGenerationOptions): Promise<WAMessage | undefined>;
  /** Requests a pairing code if not yet registered. */
  requestPairingCode(phoneNumber: string, customCode?: string): Promise<string>;
  /** Enables/attaches calling lazily on demand. */
  enableCalls(config?: Partial<AutoAnswerConfig>): Promise<ViruCallController>;
}

export interface ViruSocketHandle {
  readonly botId: string;
  sock: WASocket;
  calls?: ViruCallController;
  readonly viru: ViruHelperApi;
  readonly rateLimiter: RateLimiter;
  destroy(): Promise<void>;
}

/**
 * Creates a memory-slimmed, full-featured VIRU Baileys socket tuned so 50 concurrent
 * instances can share one Heroku 512MB dyno.
 */
export async function createViruSocket(options: ViruSocketOptions): Promise<ViruSocketHandle> {
  const { botId, auth } = options;
  const rateLimiter = new RateLimiter(options.rateLimit ?? { maxPerWindow: 25, windowMs: 60_000 });
  const maxReconnectDelayMs = options.maxReconnectDelayMs ?? 60_000;

  let resolvedVersion: [number, number, number] | undefined;
  if (Array.isArray(options.version)) {
    resolvedVersion = options.version;
  } else if (options.version !== false) {
    try {
      const latest = await fetchLatestBaileysVersion();
      resolvedVersion = latest.version;
    } catch {
      resolvedVersion = undefined;
    }
  }

  let destroyed = false;
  let reconnectTimer: NodeJS.Timeout | undefined;
  let reconnectAttempt = 0;
  let pairingRequested = false;

  const ignoreBroadcasts = options.ignoreBroadcasts ?? false;
  const ignoreNewsletters = options.ignoreNewsletters ?? false;

  let currentCalls: ViruCallController | undefined;

  const shouldIgnoreJid = (jid: string): boolean => {
    if (ignoreBroadcasts && jid === 'status@broadcast') return true;
    if (ignoreNewsletters && jid.endsWith('@newsletter')) return true;
    return false;
  };

  const buildSocket = async (): Promise<WASocket> => {
    const config: UserFacingSocketConfig = {
      auth: auth.state,
      browser: options.browser ?? ViruBrowsers.android(),
      logger: silentLogger as unknown as UserFacingSocketConfig['logger'],
      ...(resolvedVersion ? { version: resolvedVersion } : {}),
      // --- 512MB RAM multi-tenant slimming defaults ---
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      shouldIgnoreJid,
      msgRetryCounterCache: options.msgRetryCounterCache,
      userDevicesCache: options.userDevicesCache,
      cachedGroupMetadata: options.cachedGroupMetadata,
      keepAliveIntervalMs: 30_000,
      connectTimeoutMs: 45_000,
      defaultQueryTimeoutMs: 45_000,
      maxMsgRetryCount: 3,
      ...options.baileysConfig,
    };

    const sock = makeWASocket(config);

    sock.ev.on('creds.update', () => {
      void auth.saveCreds().catch(() => {});
    });

    if (options.onGroupMetadataUpdate) {
      const cb = options.onGroupMetadataUpdate;
      sock.ev.on('groups.update', (updates) => {
        for (const u of updates) {
          if (u.id) void sock.groupMetadata(u.id).then((m) => cb(u.id!, m)).catch(() => {});
        }
      });
    }

    sock.ev.on('messages.upsert', (event) => {
      if (destroyed) return;
      for (const msg of event.messages) {
        if (!msg.message) continue;
        if (options.commandRouter && (event.type === 'notify' || event.type === 'append')) {
          void options.commandRouter.dispatch(botId, sock, msg).catch(() => {});
        }
        if (options.onMessage) {
          void Promise.resolve(options.onMessage({ botId, sock, msg, type: event.type })).catch(() => {});
        }
      }
    });

    // Attach VoIP ONLY when calling is requested (lazy WASM loading!).
    if (options.enableCalling || options.autoAnswer?.enabled) {
      const controller = new ViruCallController(sock, {
        ...options.autoAnswer,
        botId,
        globalCallLimiter: options.globalCallLimiter,
        sharedCooldowns: options.sharedCooldowns,
        memoryGuard: options.memoryGuard,
      });
      await controller.attach();
      currentCalls = controller;
      handle.calls = controller;
    }

    sock.ev.on('connection.update', async (update) => {
      if (destroyed) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        options.onStatus?.('qr', { qr });
        if (options.phoneNumber && !auth.state.creds.registered && !pairingRequested) {
          pairingRequested = true;
          try {
            const code = await sock.requestPairingCode(options.phoneNumber.replace(/\D/g, ''));
            options.onStatus?.('qr', { pairingCode: code });
          } catch (err) {
            options.onStatus?.('error', { error: err instanceof Error ? err.message : String(err) });
          }
        }
      }

      if (connection === 'open') {
        reconnectAttempt = 0;
        options.onStatus?.('open');
      } else if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;

        if (currentCalls) {
          const old = currentCalls;
          currentCalls = undefined;
          handle.calls = undefined;
          await old.destroy().catch(() => {});
        }

        if (isLoggedOut) {
          options.onStatus?.('logged_out', { error: 'Session logged out' });
          return;
        }

        if (options.autoReconnect === false) {
          options.onStatus?.('stopped');
          return;
        }

        reconnectAttempt += 1;
        const base = Math.min(maxReconnectDelayMs, 2_000 * 2 ** Math.min(reconnectAttempt, 5));
        const jitter = Math.floor(Math.random() * 1_500);
        const pressurePenalty = options.memoryGuard?.isThrottled ? 15_000 : 0;
        const delay = base + jitter + pressurePenalty;

        options.onStatus?.('reconnecting', {
          error: lastDisconnect?.error instanceof Error ? lastDisconnect.error.message : undefined,
        });

        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          if (destroyed) return;
          void buildSocket()
            .then((nextSock) => {
              handle.sock = nextSock;
            })
            .catch((err) => {
              options.onStatus?.('error', { error: err instanceof Error ? err.message : String(err) });
            });
        }, delay);
        reconnectTimer.unref?.();
      }
    });

    return sock;
  };

  const handle: ViruSocketHandle = {
    botId,
    sock: undefined as unknown as WASocket,
    calls: undefined,
    rateLimiter,
    viru: {
      botId,
      sendAlbum: (jid, items, opts) => sendAlbum(handle.sock, jid, items, opts),
      sendRichResponse: async (jid, richOpts, quoted) => {
        const payload = buildRichResponseMessage(richOpts);
        await handle.sock.relayMessage(jid, payload as Parameters<WASocket['relayMessage']>[1], {
          messageId: undefined,
          additionalAttributes: quoted ? undefined : undefined,
        });
        return undefined;
      },
      sendReplyButtons: (jid, opts, quoted) =>
        handle.sock.sendMessage(jid, makeReplyButtonsContent(opts), quoted ? { quoted } : undefined),
      sendList: (jid, opts, quoted) =>
        handle.sock.sendMessage(jid, makeListContent(opts), quoted ? { quoted } : undefined),
      sendNativeFlow: (jid, opts, quoted) =>
        handle.sock.sendMessage(jid, makeNativeFlowContent(opts), quoted ? { quoted } : undefined),
      sendCarousel: (jid, opts, quoted) =>
        handle.sock.sendMessage(jid, makeCarouselContent(opts), quoted ? { quoted } : undefined),
      sendRawProto: async (jid, message, messageId) =>
        handle.sock.relayMessage(jid, message as Parameters<WASocket['relayMessage']>[1], { messageId }),
      sendSafe: async (jid, content, opts) => {
        const check = rateLimiter.check(`${botId}:${jid}`);
        if (!check.allowed) {
          throw new Error(`Rate limited for ${jid}. Retry after ${check.retryAfterMs}ms`);
        }
        await rateLimiter.waitJitter();
        return handle.sock.sendMessage(jid, content, opts);
      },
      requestPairingCode: (phone, customCode) =>
        handle.sock.requestPairingCode(phone.replace(/\D/g, ''), customCode),
      enableCalls: async (patch) => {
        if (currentCalls) {
          if (patch) currentCalls.updateConfig(patch);
          return currentCalls;
        }
        const controller = new ViruCallController(handle.sock, {
          ...options.autoAnswer,
          ...patch,
          botId,
          enabled: patch?.enabled ?? options.autoAnswer?.enabled ?? true,
          globalCallLimiter: options.globalCallLimiter,
          sharedCooldowns: options.sharedCooldowns,
          memoryGuard: options.memoryGuard,
        });
        await controller.attach();
        currentCalls = controller;
        handle.calls = controller;
        return controller;
      },
    },
    async destroy() {
      if (destroyed) return;
      destroyed = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
      if (currentCalls) {
        const c = currentCalls;
        currentCalls = undefined;
        handle.calls = undefined;
        await c.destroy().catch(() => {});
      }
      try {
        handle.sock?.end(undefined);
      } catch {
        // Ignore close race.
      }
      await auth.flush?.().catch(() => {});
      rateLimiter.clear();
    },
  };

  handle.sock = await buildSocket();
  return handle;
}
