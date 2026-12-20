export interface RateLimiterOptions {
    /** Maximum actions allowed per windowMs per key. */
    maxPerWindow?: number;
    /** Sliding window length in ms. */
    windowMs?: number;
    /** Max distinct keys tracked (bounded for 512MB RAM). */
    maxKeys?: number;
    /** Minimum delay before executing actions (ms). */
    minJitterMs?: number;
    /** Maximum delay before executing actions (ms). */
    maxJitterMs?: number;
}
export declare class RateLimiter {
    private readonly buckets;
    private readonly maxPerWindow;
    private readonly windowMs;
    private readonly minJitterMs;
    private readonly maxJitterMs;
    constructor(options?: RateLimiterOptions);
    check(key: string): {
        allowed: boolean;
        remaining: number;
        retryAfterMs: number;
    };
    waitJitter(): Promise<void>;
    clear(): void;
}
export declare const sleep: (ms: number) => Promise<void>;
export declare const randomBetween: (min: number, max: number) => number;
