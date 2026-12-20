export class ConcurrencyLimiter {
    maxConcurrency;
    maxQueueSize;
    activeCount = 0;
    queue = [];
    constructor(maxConcurrency, maxQueueSize = 200) {
        this.maxConcurrency = maxConcurrency;
        this.maxQueueSize = maxQueueSize;
        if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1) {
            throw new RangeError('maxConcurrency must be a positive integer');
        }
    }
    get active() {
        return this.activeCount;
    }
    get pending() {
        return this.queue.length;
    }
    tryAcquire() {
        if (this.activeCount >= this.maxConcurrency) {
            return null;
        }
        this.activeCount += 1;
        let released = false;
        return () => {
            if (released)
                return;
            released = true;
            this.activeCount -= 1;
            const next = this.queue.shift();
            if (next)
                next();
        };
    }
    acquire(signal) {
        const immediate = this.tryAcquire();
        if (immediate)
            return Promise.resolve(immediate);
        if (this.queue.length >= this.maxQueueSize) {
            return Promise.reject(new Error(`Concurrency queue full (max ${this.maxQueueSize})`));
        }
        return new Promise((resolve, reject) => {
            const onAbort = () => {
                const idx = this.queue.indexOf(grant);
                if (idx !== -1)
                    this.queue.splice(idx, 1);
                reject(signal?.reason ?? new Error('Acquire aborted'));
            };
            const grant = () => {
                if (signal)
                    signal.removeEventListener('abort', onAbort);
                this.activeCount += 1;
                let released = false;
                resolve(() => {
                    if (released)
                        return;
                    released = true;
                    this.activeCount -= 1;
                    const next = this.queue.shift();
                    if (next)
                        next();
                });
            };
            if (signal) {
                if (signal.aborted) {
                    reject(signal.reason ?? new Error('Acquire aborted'));
                    return;
                }
                signal.addEventListener('abort', onAbort, { once: true });
            }
            this.queue.push(grant);
        });
    }
    async run(fn, signal) {
        const release = await this.acquire(signal);
        try {
            return await fn();
        }
        finally {
            release();
        }
    }
}
