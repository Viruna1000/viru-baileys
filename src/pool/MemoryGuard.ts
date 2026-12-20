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

const MB = 1024 * 1024;

export class MemoryGuard extends EventEmitter {
  public readonly limitMB: number;
  public readonly softLimitMB: number;
  public readonly hardLimitMB: number;
  private readonly intervalMs: number;
  private readonly gcCooldownMs: number;
  private readonly onTrim?: () => void;

  private timer?: NodeJS.Timeout;
  private lastGcAt = 0;
  private currentLevel: MemoryPressureLevel = 'ok';
  private lastSnapshot: MemorySnapshot;

  constructor(options: MemoryGuardOptions = {}) {
    super();
    this.limitMB = options.limitMB ?? 512;
    this.softLimitMB = options.softLimitMB ?? 380;
    this.hardLimitMB = options.hardLimitMB ?? 440;
    this.intervalMs = options.intervalMs ?? 5_000;
    this.gcCooldownMs = options.gcCooldownMs ?? 15_000;
    this.onTrim = options.onTrim;
    this.lastSnapshot = this.sample();
  }

  get level(): MemoryPressureLevel {
    return this.currentLevel;
  }

  get snapshot(): MemorySnapshot {
    return this.lastSnapshot;
  }

  get isThrottled(): boolean {
    return this.currentLevel === 'hard';
  }

  sample(): MemorySnapshot {
    const usage = process.memoryUsage();
    const rssMB = +(usage.rss / MB).toFixed(2);
    const heapUsedMB = +(usage.heapUsed / MB).toFixed(2);
    const heapTotalMB = +(usage.heapTotal / MB).toFixed(2);
    const externalMB = +(usage.external / MB).toFixed(2);
    const arrayBuffersMB = +(usage.arrayBuffers / MB).toFixed(2);
    const utilizationPct = +((rssMB / this.limitMB) * 100).toFixed(1);

    let level: MemoryPressureLevel = 'ok';
    if (rssMB >= this.hardLimitMB) level = 'hard';
    else if (rssMB >= this.softLimitMB) level = 'soft';

    const snap: MemorySnapshot = {
      rssMB,
      heapUsedMB,
      heapTotalMB,
      externalMB,
      arrayBuffersMB,
      limitMB: this.limitMB,
      utilizationPct,
      level,
      timestamp: Date.now(),
    };
    this.lastSnapshot = snap;
    return snap;
  }

  forceGC(ignoreCooldown = false): boolean {
    const gcFn = (globalThis as { gc?: () => void }).gc;
    if (typeof gcFn !== 'function') return false;
    const now = Date.now();
    if (!ignoreCooldown && now - this.lastGcAt < this.gcCooldownMs) return false;
    this.lastGcAt = now;
    gcFn();
    return true;
  }

  check(): MemorySnapshot {
    const prev = this.currentLevel;
    const snap = this.sample();
    this.currentLevel = snap.level;

    if (snap.level === 'soft' || snap.level === 'hard') {
      try {
        this.onTrim?.();
      } catch {
        // Keep guard alive even if a trim callback fails.
      }
      this.forceGC(snap.level === 'hard');
    }

    if (snap.level !== prev) {
      this.emit('levelChange', snap, prev);
      if (snap.level === 'soft') this.emit('soft', snap);
      else if (snap.level === 'hard') this.emit('hard', snap);
      else this.emit('recovered', snap);
    }

    return snap;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.check(), this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
