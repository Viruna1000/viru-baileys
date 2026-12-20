export class ConcurrencyLimiter {
  private activeCount = 0;
  private readonly queue: Array<() => void> = [];

  constructor(
    public readonly maxConcurrency: number,
    public readonly maxQueueSize = 200
  ) {
    if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1) {
      throw new RangeError('maxConcurrency must be a positive integer');
    }
  }

  get active(): number {
    return this.activeCount;
  }

  get pending(): number {
    return this.queue.length;
  }

  tryAcquire(): (() => void) | null {
    if (this.activeCount >= this.maxConcurrency) {
      return null;
    }
    this.activeCount += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeCount -= 1;
      const next = this.queue.shift();
      if (next) next();
    };
  }

  acquire(signal?: AbortSignal): Promise<() => void> {
    const immediate = this.tryAcquire();
    if (immediate) return Promise.resolve(immediate);

    if (this.queue.length >= this.maxQueueSize) {
      return Promise.reject(new Error(`Concurrency queue full (max ${this.maxQueueSize})`));
    }

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const idx = this.queue.indexOf(grant);
        if (idx !== -1) this.queue.splice(idx, 1);
        reject(signal?.reason ?? new Error('Acquire aborted'));
      };

      const grant = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        this.activeCount += 1;
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          this.activeCount -= 1;
          const next = this.queue.shift();
          if (next) next();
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

  async run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const release = await this.acquire(signal);
    try {
      return await fn();
    } finally {
      release();
    }
  }
}
