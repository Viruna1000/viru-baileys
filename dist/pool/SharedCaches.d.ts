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
/**
 * Single bounded LRU cache pool shared by all bots inside a Heroku 512MB dyno.
 * Prevents 50 independent unbounded caches from causing R14/R15 OOM crashes.
 */
export declare class SharedCaches {
    readonly retryLru: LRUCache<string, object>;
    readonly groupLru: LRUCache<string, GroupMetadata>;
    readonly deviceLru: LRUCache<string, object>;
    readonly cooldownLru: LRUCache<string, {
        expiresAt: number;
    }>;
    private readonly retryStore;
    private readonly deviceStore;
    constructor(options?: SharedCachesOptions);
    forBot(botId: string): {
        msgRetryCounterCache: CacheStore;
        userDevicesCache: CacheStore;
        cachedGroupMetadata: (jid: string) => Promise<GroupMetadata | undefined>;
        setGroupMetadata: (jid: string, meta: GroupMetadata) => void;
        invalidateGroupMetadata: (jid: string) => void;
    };
    /** Called by MemoryGuard on soft/hard pressure to reclaim heap immediately. */
    trim(aggressive?: boolean): void;
    stats(): {
        retry: number;
        groups: number;
        devices: number;
        cooldowns: number;
    };
}
