import { EventEmitter } from 'node:events';
export type MemoryPressureLevel = 'ok' | 'soft' | 'hard';
export interface MemorySnapshot {
    rssMB: number;
    heapUsedMB: number;
    heapTotalMB: number;
    externalMB: number;
    arrayBuffersMB: number;
    limitMB: number;
    utilizationPct: number;
    level: MemoryPressureLevel;
    timestamp: number;
}
export interface MemoryGuardOptions {
    /** Dyno RAM limit in MB (Heroku Eco/Basic = 512). */
    limitMB?: number;
    /** Soft pressure threshold in MB: trim LRU caches and request GC. */
    softLimitMB?: number;
    /** Hard pressure threshold in MB: throttle new calls and delay reconnects. */
    hardLimitMB?: number;
    /** Polling interval in ms. */
    intervalMs?: number;
    /** Minimum cooldown between forced global.gc() calls. */
    gcCooldownMs?: number;
    /** Optional callback to trim caches when soft/hard pressure hits. */
    onTrim?: () => void;
}
export declare class MemoryGuard extends EventEmitter {
    readonly limitMB: number;
    readonly softLimitMB: number;
    readonly hardLimitMB: number;
    private readonly intervalMs;
    private readonly gcCooldownMs;
    private readonly onTrim?;
    private timer?;
    private lastGcAt;
    private currentLevel;
    private lastSnapshot;
    constructor(options?: MemoryGuardOptions);
    get level(): MemoryPressureLevel;
    get snapshot(): MemorySnapshot;
    get isThrottled(): boolean;
    sample(): MemorySnapshot;
    forceGC(ignoreCooldown?: boolean): boolean;
    check(): MemorySnapshot;
    start(): void;
    stop(): void;
}
