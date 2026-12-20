import { LRUCache } from 'lru-cache';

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

interface BucketEntry {
  count: number;
  resetAt: number;
}

export class RateLimiter {
  private readonly buckets: LRUCache<string, BucketEntry>;
  private readonly maxPerWindow: number;
  private readonly windowMs: number;
  private readonly minJitterMs: number;
  private readonly maxJitterMs: number;

  constructor(options: RateLimiterOptions = {}) {
    this.maxPerWindow = options.maxPerWindow ?? 20;
    this.windowMs = options.windowMs ?? 60_000;
    this.minJitterMs = options.minJitterMs ?? 0;
    this.maxJitterMs = options.maxJitterMs ?? 0;
    this.buckets = new LRUCache<string, BucketEntry>({
      max: options.maxKeys ?? 5_000,
      ttl: this.windowMs,
    });
  }

  check(key: string): { allowed: boolean; remaining: number; retryAfterMs: number } {
    const now = Date.now();
    let entry = this.buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + this.windowMs };
    }
    if (entry.count >= this.maxPerWindow) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, entry.resetAt - now),
      };
    }
    entry.count += 1;
    this.buckets.set(key, entry, { ttl: Math.max(1_000, entry.resetAt - now) });
    return {
      allowed: true,
      remaining: Math.max(0, this.maxPerWindow - entry.count),
      retryAfterMs: 0,
    };
  }

  async waitJitter(): Promise<void> {
    if (this.maxJitterMs <= 0) return;
    const min = Math.max(0, this.minJitterMs);
    const max = Math.max(min, this.maxJitterMs);
    const delay = min + Math.floor(Math.random() * (max - min + 1));
    if (delay > 0) {
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  clear(): void {
    this.buckets.clear();
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const randomBetween = (min: number, max: number): number =>
  min >= max ? min : min + Math.floor(Math.random() * (max - min + 1));
