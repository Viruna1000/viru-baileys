import type { ViruAuthAdapter } from './types.js';
/** Minimal structural subset of a `pg.Pool` so `pg` remains an optional peer dep. */
export interface PgPoolLike {
    query(text: string, values?: unknown[]): Promise<{
        rows: Array<Record<string, unknown>>;
    }>;
}
export interface PostgresAuthOptions {
    /** Shared Postgres pool across all 50 bots (ideal for Heroku Postgres!). */
    pool: PgPoolLike;
    sessionId: string;
    tableName?: string;
    flushDebounceMs?: number;
    maxKeyCache?: number;
    autoCreateTable?: boolean;
}
/**
 * Production Heroku Postgres auth adapter with shared pool, bounded LRU cache,
 * and batched upserts/deletes to keep RAM and query count tiny across 50 bots.
 */
export declare function createPostgresAuth(options: PostgresAuthOptions): Promise<ViruAuthAdapter>;
