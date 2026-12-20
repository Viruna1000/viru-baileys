import { type AnyMessageContent, type CacheStore, type GroupMetadata, type MiscMessageGenerationOptions, type UserFacingSocketConfig, type WAMessage, type WASocket } from 'baileys';
import { LRUCache } from 'lru-cache';
import type { ViruAuthAdapter } from '../auth/types.js';
import { ViruCallController, type AutoAnswerConfig } from '../calls/CallAutoAnswer.js';
import type { CommandRouter } from '../commands/CommandRouter.js';
import { sendAlbum, type AlbumMediaItem } from '../messages/media.js';
import { makeCarouselContent, makeListContent, makeNativeFlowContent, makeReplyButtonsContent } from '../messages/interactive.js';
import { type RichResponseOptions } from '../messages/richResponse.js';
import type { BotLifecycleStatus } from '../pool/BotPool.js';
import type { ConcurrencyLimiter } from '../pool/ConcurrencyLimiter.js';
import type { MemoryGuard } from '../pool/MemoryGuard.js';
import { RateLimiter } from '../security/RateLimiter.js';
/** Minimal pino-compatible silent logger (avoids allocating log objects across 50 bots). */
export declare const silentLogger: {
    level: string;
    child(): /*elided*/ any;
    trace(): void;
    debug(): void;
    info(): void;
    warn(): void;
    error(): void;
    fatal(): void;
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
    sharedCooldowns?: LRUCache<string, {
        expiresAt: number;
    }>;
    /** Shared MemoryGuard. */
    memoryGuard?: MemoryGuard;
    /** Bounded shared caches injected by BotPool. */
    msgRetryCounterCache?: CacheStore;
    userDevicesCache?: CacheStore;
    cachedGroupMetadata?: (jid: string) => Promise<GroupMetadata | undefined>;
    onGroupMetadataUpdate?: (jid: string, meta: GroupMetadata) => void;
    /** Anti-ban outgoing rate limiter config (optional). */
    rateLimit?: {
        maxPerWindow?: number;
        windowMs?: number;
        minJitterMs?: number;
        maxJitterMs?: number;
    };
    /** Ignore noisy JIDs by default (`status@broadcast` / newsletters) unless opted in. */
    ignoreBroadcasts?: boolean;
    ignoreNewsletters?: boolean;
    /** Additional Baileys socket config overrides. */
    baileysConfig?: Partial<UserFacingSocketConfig>;
    /** Custom incoming message handler. */
    onMessage?: (ctx: {
        botId: string;
        sock: WASocket;
        msg: WAMessage;
        type: string;
    }) => Promise<void> | void;
    /** Lifecycle status callback. */
    onStatus?: (status: BotLifecycleStatus, extra?: {
        qr?: string;
        pairingCode?: string;
        error?: string;
    }) => void;
}
export interface ViruHelperApi {
    readonly botId: string;
    sendAlbum(jid: string, items: AlbumMediaItem[], options?: MiscMessageGenerationOptions): ReturnType<typeof sendAlbum>;
    sendRichResponse(jid: string, options: RichResponseOptions, quoted?: WAMessage): Promise<WAMessage | undefined>;
    sendReplyButtons(jid: string, options: Parameters<typeof makeReplyButtonsContent>[0], quoted?: WAMessage): Promise<WAMessage | undefined>;
    sendList(jid: string, options: Parameters<typeof makeListContent>[0], quoted?: WAMessage): Promise<WAMessage | undefined>;
    sendNativeFlow(jid: string, options: Parameters<typeof makeNativeFlowContent>[0], quoted?: WAMessage): Promise<WAMessage | undefined>;
    sendCarousel(jid: string, options: Parameters<typeof makeCarouselContent>[0], quoted?: WAMessage): Promise<WAMessage | undefined>;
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
export declare function createViruSocket(options: ViruSocketOptions): Promise<ViruSocketHandle>;
