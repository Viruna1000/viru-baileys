import { EventEmitter } from 'node:events';
import type { AnyMessageContent, WASocket } from 'baileys';
import { LRUCache } from 'lru-cache';
import { ConcurrencyLimiter } from '../pool/ConcurrencyLimiter.js';
import type { MemoryGuard } from '../pool/MemoryGuard.js';
import { type ViruAudioMedia, type ViruVideoMedia } from './MediaLibrary.js';
type BaileysVoipModule = typeof import('baileys-voip');
type CallManagerInstance = import('baileys-voip').CallManager;
type ActiveCallInstance = import('baileys-voip').Call;
export interface CooldownStore {
    has(key: string): boolean | Promise<boolean>;
    set(key: string, ttlMs: number): void | Promise<void>;
}
export interface AutoAnswerConfig {
    /** Enable automatic call answering for this bot (default: false). */
    enabled?: boolean;
    /** Audio clip(s) played on voice calls (and fallback for video calls without videoMedia). */
    audio?: ViruAudioMedia | ViruAudioMedia[];
    /** Video clip(s) played on video calls. */
    video?: ViruVideoMedia | ViruVideoMedia[];
    /** Sequential or random playlist selection when multiple clips are configured. */
    playlistMode?: 'sequential' | 'random';
    /** Policy for group calls / invitations (default: 'reject'). */
    groupPolicy?: 'reject' | 'ignore' | 'answer';
    /** Max concurrent answered calls for THIS bot (default: 1). */
    maxConcurrentCalls?: number;
    /** Global max concurrent calls across ALL 50 bots sharing the dyno (default: 2). */
    globalMaxConcurrentCalls?: number;
    /** Delay before answering so it feels natural (ms). */
    minDelayMs?: number;
    maxDelayMs?: number;
    /** Per-caller cooldown in ms (default: 10 minutes). */
    callerCooldownMs?: number;
    /** Maximum active call duration before automatic hang-up (default: 60s). */
    maxDurationMs?: number;
    /** Timeout waiting for CallStatus.Active after accept (default: 30s). */
    connectTimeoutMs?: number;
    /** Auto hang-up once audio/video playback finishes (default: true). */
    hangupOnEnd?: boolean;
    /** Allow FFmpeg transcoding for non-raw files (default: true; set false on tight 512MB dynos to enforce pre-encoded .pcm/.h264). */
    allowLiveFfmpeg?: boolean;
    /** Optional allowlist of caller phone digits / JIDs (when non-empty, only listed callers are answered). */
    allowList?: string[];
    /** Optional blocklist of caller phone digits / JIDs. */
    blockList?: string[];
    /** Optional message sent to the caller when a call is rejected/throttled/cooldown-skipped. */
    busyMessage?: AnyMessageContent;
    /** Optional message sent after the auto-answered call completes. */
    afterCallMessage?: AnyMessageContent;
    /** Optional external/persistent cooldown store (falls back to shared bounded LRU). */
    cooldownStore?: CooldownStore;
}
export interface CallAttachmentOptions extends AutoAnswerConfig {
    botId: string;
    /** Shared global semaphore across all 50 bots. */
    globalCallLimiter?: ConcurrencyLimiter;
    /** Shared global cooldown LRU across all 50 bots. */
    sharedCooldowns?: LRUCache<string, {
        expiresAt: number;
    }>;
    /** Optional memory guard: auto-rejects new calls while dyno RSS is in 'hard' pressure. */
    memoryGuard?: MemoryGuard;
}
export interface CallStatsSnapshot {
    botId: string;
    enabled: boolean;
    activeBotCalls: number;
    globalActiveCalls: number;
    answeredTotal: number;
    rejectedTotal: number;
    failedTotal: number;
}
/** Lazy-loads `baileys-voip` once across the entire process (0MB overhead when calling is unused). */
export declare function loadBaileysVoip(): Promise<BaileysVoipModule>;
/**
 * Full VoIP Auto-Answer Controller for one bot socket.
 *
 * Uses official `baileys-voip` (singleton `whatsapp-rust` WASM shared across all 50 bots).
 * Supports zero-FFmpeg streaming via pre-encoded `.pcm` (s16le mono 16kHz) and
 * `.h264` (Constrained Baseline Annex-B) files, keeping Heroku 512MB RSS safe.
 */
export declare class ViruCallController extends EventEmitter {
    readonly botId: string;
    private readonly sock;
    private readonly globalLimiter;
    private readonly botLimiter;
    private readonly memoryGuard?;
    private readonly sharedCooldowns;
    private config;
    private audioPicker;
    private videoPicker;
    private voip?;
    private manager?;
    private destroyed;
    private answeredTotal;
    private rejectedTotal;
    private failedTotal;
    constructor(sock: WASocket, options: CallAttachmentOptions);
    attach(): Promise<CallManagerInstance>;
    updateConfig(patch: Partial<AutoAnswerConfig>): void;
    setEnabled(enabled: boolean): void;
    stats(): CallStatsSnapshot;
    place(jid: string, options?: {
        video?: boolean;
        fps?: number;
    }): Promise<ActiveCallInstance>;
    placeGroupCall(targets: string[] | string, options?: import('baileys-voip').GroupCallOptions): Promise<ActiveCallInstance>;
    joinCallLink(link: string, options?: import('baileys-voip').JoinCallLinkOptions): Promise<ActiveCallInstance>;
    createCallLink(media?: 'audio' | 'video'): Promise<import("baileys-voip").CallLink>;
    previewCallLink(link: string, media?: 'audio' | 'video'): Promise<import("baileys-voip").CallLinkPreview>;
    private isOnCooldown;
    private markCooldown;
    private rejectWithOptionalMessage;
    private handleIncoming;
    private playMediaOnCall;
    destroy(): Promise<void>;
}
export {};
