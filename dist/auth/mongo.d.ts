import type { ViruAuthAdapter } from './types.js';
/** Minimal structural subset of a MongoDB Collection so `mongodb` stays an optional peer dep. */
export interface MongoCollectionLike {
    findOne(filter: Record<string, unknown>): Promise<{
        _id: string;
        sessionId: string;
        data: string;
    } | null>;
    find(filter: Record<string, unknown>): {
        toArray(): Promise<Array<{
            _id: string;
            sessionId: string;
            data: string;
        }>>;
    };
    bulkWrite(ops: Array<Record<string, unknown>>, options?: {
        ordered?: boolean;
    }): Promise<unknown>;
    deleteMany(filter: Record<string, unknown>): Promise<unknown>;
}
export interface MongoAuthOptions {
    /** Shared MongoDB collection across all 50 bots (one connection pool = low RAM!). */
    collection: MongoCollectionLike;
    /** Unique ID per bot session (e.g. phone number or bot ID). */
    sessionId: string;
    /** Debounce window to batch rapid Signal key writes into a single bulkWrite. */
    flushDebounceMs?: number;
    /** Bounded per-session Signal key LRU cache size (default: 256 for 512MB RAM). */
    maxKeyCache?: number;
}
/**
 * Production Heroku-ready MongoDB auth adapter designed for 50 concurrent bots on 1 shared MongoClient.
 * Uses `BufferJSON`, bounded LRU caching, and debounced `bulkWrite` batching.
 */
export declare function createMongoAuth(options: MongoAuthOptions): Promise<ViruAuthAdapter>;
