import { EventEmitter } from 'node:events';
import type { AutoAnswerConfig } from '../calls/CallAutoAnswer.js';
import type { ViruAuthAdapter } from '../auth/types.js';
import { CommandRouter } from '../commands/CommandRouter.js';
import type { ViruSocketOptions, ViruSocketHandle } from '../core/createViruSocket.js';
import { ConcurrencyLimiter } from './ConcurrencyLimiter.js';
import { MemoryGuard } from './MemoryGuard.js';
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
    onStatus: (status: BotLifecycleStatus, extra?: {
        qr?: string;
        pairingCode?: string;
        error?: string;
    }) => void;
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
export declare class BotPool extends EventEmitter {
    readonly maxBots: number;
    readonly caches: SharedCaches;
    readonly connectLimiter: ConcurrencyLimiter;
    readonly globalCallLimiter: ConcurrencyLimiter;
    readonly memoryGuard: MemoryGuard;
    readonly commandRouter?: CommandRouter;
    private readonly entries;
    private readonly socketFactory?;
    private shuttingDown;
    constructor(options?: BotPoolOptions);
    get size(): number;
    listBots(): PooledBotInfo[];
    getBot(botId: string): ViruSocketHandle | undefined;
    addBot(spec: PooledBotSpec): Promise<ViruSocketHandle>;
    addBotsBatch(specs: PooledBotSpec[]): Promise<{
        started: string[];
        failed: Array<{
            botId: string;
            error: string;
        }>;
    }>;
    removeBot(botId: string, clearSession?: boolean): Promise<boolean>;
    pauseBot(botId: string): Promise<boolean>;
    resumeBot(botId: string): Promise<ViruSocketHandle | undefined>;
    restartBot(botId: string): Promise<ViruSocketHandle | undefined>;
    metrics(): {
        bots: {
            total: number;
            max: number;
            byStatus: Record<string, number>;
        };
        calls: {
            globalActive: number;
            globalMax: number;
            answeredTotal: number;
            rejectedTotal: number;
        };
        caches: {
            retry: number;
            groups: number;
            devices: number;
            cooldowns: number;
        };
        connects: {
            active: number;
            pending: number;
        };
        memory: {
            perBotRssMB: number;
            rssMB: number;
            heapUsedMB: number;
            heapTotalMB: number;
            externalMB: number;
            arrayBuffersMB: number;
            limitMB: number;
            utilizationPct: number;
            level: import("./MemoryGuard.js").MemoryPressureLevel;
            timestamp: number;
        };
        uptimeSec: number;
    };
    shutdown(): Promise<void>;
}
