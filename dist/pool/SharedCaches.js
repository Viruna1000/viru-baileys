import { LRUCache } from 'lru-cache';
class LruCacheStore {
    cache;
    constructor(cache) {
        this.cache = cache;
    }
    get(key) {
        const val = this.cache.get(key);
        return val ? val.v : undefined;
    }
    set(key, value) {
        this.cache.set(key, { v: value });
        return true;
    }
    del(key) {
        return this.cache.delete(key);
    }
    flushAll() {
        this.cache.clear();
    }
}
class NamespacedCacheStore {
    base;
    prefix;
    constructor(base, prefix) {
        this.base = base;
        this.prefix = prefix;
    }
    get(key) {
        return this.base.get(`${this.prefix}:${key}`);
    }
    set(key, value) {
        return this.base.set(`${this.prefix}:${key}`, value);
    }
    del(key) {
        return this.base.del(`${this.prefix}:${key}`);
    }
    flushAll() {
        // Intentionally a no-op so one bot resetting never wipes the other 49 bots' shared cache.
    }
}
/**
 * Single bounded LRU cache pool shared by all bots inside a Heroku 512MB dyno.
 * Prevents 50 independent unbounded caches from causing R14/R15 OOM crashes.
 */
export class SharedCaches {
    retryLru;
    groupLru;
    deviceLru;
    cooldownLru;
    retryStore;
    deviceStore;
    constructor(options = {}) {
        this.retryLru = new LRUCache({
            max: options.maxRetryEntries ?? 2_500,
            ttl: options.retryTtlMs ?? 60 * 60_000,
            allowStale: false,
        });
        this.groupLru = new LRUCache({
            max: options.maxGroupEntries ?? 250,
            ttl: options.groupTtlMs ?? 5 * 60_000,
            allowStale: false,
        });
        this.deviceLru = new LRUCache({
            max: options.maxDeviceEntries ?? 2_500,
            ttl: options.deviceTtlMs ?? 10 * 60_000,
            allowStale: false,
        });
        this.cooldownLru = new LRUCache({
            max: options.maxCooldownEntries ?? 5_000,
            ttl: 60 * 60_000,
            allowStale: false,
        });
        this.retryStore = new LruCacheStore(this.retryLru);
        this.deviceStore = new LruCacheStore(this.deviceLru);
    }
    forBot(botId) {
        const prefix = `${botId}:`;
        return {
            msgRetryCounterCache: new NamespacedCacheStore(this.retryStore, botId),
            userDevicesCache: new NamespacedCacheStore(this.deviceStore, botId),
            cachedGroupMetadata: async (jid) => this.groupLru.get(`${prefix}${jid}`),
            setGroupMetadata: (jid, meta) => {
                this.groupLru.set(`${prefix}${jid}`, meta);
            },
            invalidateGroupMetadata: (jid) => {
                this.groupLru.delete(`${prefix}${jid}`);
            },
        };
    }
    /** Called by MemoryGuard on soft/hard pressure to reclaim heap immediately. */
    trim(aggressive = false) {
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
            if (dropped >= dropCount)
                break;
            this.groupLru.delete(key);
            dropped += 1;
        }
    }
    stats() {
        return {
            retry: this.retryLru.size,
            groups: this.groupLru.size,
            devices: this.deviceLru.size,
            cooldowns: this.cooldownLru.size,
        };
    }
}
