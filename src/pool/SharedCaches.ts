import { LRUCache } from 'lru-cache';
import type { CacheStore, GroupMetadata } from 'baileys';

export interface SharedCachesOptions {
  /** Total retry counter entries across all bots (512MB safe default: 2500). */
  maxRetryEntries?: number;
  retryTtlMs?: number;
  /** Total cached group metadata objects across all bots (512MB safe default: 250). */
  maxGroupEntries?: number;
  groupTtlMs?: number;
  /** Total cached user device-list entries across all bots (512MB safe default: 2500). */
  maxDeviceEntries?: number;
  deviceTtlMs?: number;
  /** Total cached caller cooldown entries across all bots (512MB safe default: 5000). */
  maxCooldownEntries?: number;
}

class LruCacheStore implements CacheStore {
  constructor(private readonly cache: LRUCache<string, object>) {}

  get<T>(key: string): T | undefined {
    const val = this.cache.get(key) as { v: T } | undefined;
    return val ? val.v : undefined;
  }

  set<T>(key: string, value: T): boolean {
    this.cache.set(key, { v: value });
    return true;
  }

  del(key: string): boolean {
    return this.cache.delete(key);
  }

  flushAll(): void {
    this.cache.clear();
  }
}

class NamespacedCacheStore implements CacheStore {
  constructor(
    private readonly base: CacheStore,
    private readonly prefix: string
  ) {}

  get<T>(key: string): Promise<T> | T | undefined {
    return this.base.get<T>(`${this.prefix}:${key}`);
  }

  set<T>(key: string, value: T): Promise<void> | void | number | boolean {
    return this.base.set<T>(`${this.prefix}:${key}`, value);
  }

  del(key: string): void | Promise<void> | number | boolean {
    return this.base.del(`${this.prefix}:${key}`);
  }

  flushAll(): void | Promise<void> {
    // Intentionally a no-op so one bot resetting never wipes the other 49 bots' shared cache.
  }
}

/**
 * Single bounded LRU cache pool shared by all bots inside a Heroku 512MB dyno.
 * Prevents 50 independent unbounded caches from causing R14/R15 OOM crashes.
 */
export class SharedCaches {
  public readonly retryLru: LRUCache<string, object>;
  public readonly groupLru: LRUCache<string, GroupMetadata>;
  public readonly deviceLru: LRUCache<string, object>;
  public readonly cooldownLru: LRUCache<string, { expiresAt: number }>;

  private readonly retryStore: CacheStore;
  private readonly deviceStore: CacheStore;

  constructor(options: SharedCachesOptions = {}) {
    this.retryLru = new LRUCache<string, object>({
      max: options.maxRetryEntries ?? 2_500,
      ttl: options.retryTtlMs ?? 60 * 60_000,
      allowStale: false,
    });
    this.groupLru = new LRUCache<string, GroupMetadata>({
      max: options.maxGroupEntries ?? 250,
      ttl: options.groupTtlMs ?? 5 * 60_000,
      allowStale: false,
    });
    this.deviceLru = new LRUCache<string, object>({
      max: options.maxDeviceEntries ?? 2_500,
      ttl: options.deviceTtlMs ?? 10 * 60_000,
      allowStale: false,
    });
    this.cooldownLru = new LRUCache<string, { expiresAt: number }>({
      max: options.maxCooldownEntries ?? 5_000,
      ttl: 60 * 60_000,
      allowStale: false,
    });

    this.retryStore = new LruCacheStore(this.retryLru);
    this.deviceStore = new LruCacheStore(this.deviceLru);
  }

  forBot(botId: string): {
    msgRetryCounterCache: CacheStore;
    userDevicesCache: CacheStore;
    cachedGroupMetadata: (jid: string) => Promise<GroupMetadata | undefined>;
    setGroupMetadata: (jid: string, meta: GroupMetadata) => void;
    invalidateGroupMetadata: (jid: string) => void;
  } {
    const prefix = `${botId}:`;
    return {
      msgRetryCounterCache: new NamespacedCacheStore(this.retryStore, botId),
      userDevicesCache: new NamespacedCacheStore(this.deviceStore, botId),
      cachedGroupMetadata: async (jid: string) => this.groupLru.get(`${prefix}${jid}`),
      setGroupMetadata: (jid: string, meta: GroupMetadata) => {
        this.groupLru.set(`${prefix}${jid}`, meta);
      },
      invalidateGroupMetadata: (jid: string) => {
        this.groupLru.delete(`${prefix}${jid}`);
      },
    };
  }

  /** Called by MemoryGuard on soft/hard pressure to reclaim heap immediately. */
  trim(aggressive = false): void {
    if (aggressive) {
      this.groupLru.clear();
      this.deviceLru.clear();
      this.retryLru.clear();
      return;
    }
    this.groupLru.purgeStale();
    this.deviceLru.purgeStale();
    this.retryLru.purgeStale();
    this.cooldownLru.purgeStale();
    // Shrink group cache by dropping oldest half under soft pressure.
    const dropCount = Math.floor(this.groupLru.size / 2);
    let dropped = 0;
    for (const key of this.groupLru.rkeys()) {
      if (dropped >= dropCount) break;
      this.groupLru.delete(key);
      dropped += 1;
    }
  }

  stats(): { retry: number; groups: number; devices: number; cooldowns: number } {
    return {
      retry: this.retryLru.size,
      groups: this.groupLru.size,
      devices: this.deviceLru.size,
      cooldowns: this.cooldownLru.size,
    };
  }
}
