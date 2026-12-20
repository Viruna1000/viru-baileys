export declare class ConcurrencyLimiter {
    readonly maxConcurrency: number;
    readonly maxQueueSize: number;
    private activeCount;
    private readonly queue;
    constructor(maxConcurrency: number, maxQueueSize?: number);
    get active(): number;
    get pending(): number;
    tryAcquire(): (() => void) | null;
    acquire(signal?: AbortSignal): Promise<() => void>;
    run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T>;
}
