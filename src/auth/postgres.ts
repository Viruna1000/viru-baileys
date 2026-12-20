import { BufferJSON, initAuthCreds, proto, type AuthenticationCreds, type SignalDataSet, type SignalDataTypeMap } from 'baileys';
import { LRUCache } from 'lru-cache';
import type { ViruAuthAdapter } from './types.js';

/** Minimal structural subset of a `pg.Pool` so `pg` remains an optional peer dep. */
export interface PgPoolLike {
  query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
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

const VALID_TABLE_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/**
 * Production Heroku Postgres auth adapter with shared pool, bounded LRU cache,
 * and batched upserts/deletes to keep RAM and query count tiny across 50 bots.
 */
export async function createPostgresAuth(options: PostgresAuthOptions): Promise<ViruAuthAdapter> {
  const { pool, sessionId } = options;
  const tableName = options.tableName ?? 'viru_wa_auth';
  if (!VALID_TABLE_NAME.test(tableName)) {
    throw new Error(`Invalid Postgres table name: ${tableName}`);
  }
  const debounceMs = options.flushDebounceMs ?? 250;

  if (options.autoCreateTable !== false) {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ${tableName} (
        session_id TEXT NOT NULL,
        key_id TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (session_id, key_id)
      );
    `);
  }

  const credsRow = await pool.query(
    `SELECT data FROM ${tableName} WHERE session_id = $1 AND key_id = $2`,
    [sessionId, 'creds']
  );
  const creds: AuthenticationCreds = credsRow.rows[0]?.data
    ? (JSON.parse(String(credsRow.rows[0].data), BufferJSON.reviver) as AuthenticationCreds)
    : initAuthCreds();

  const keyCache = new LRUCache<string, object>({ max: options.maxKeyCache ?? 256 });
  const pendingWrites = new Map<string, string | null>();
  let credsDirty = false;
  let flushTimer: NodeJS.Timeout | undefined;
  let flushPromise: Promise<void> | null = null;

  const keyFor = (type: string, id: string) => `${type}::${id}`;

  const flush = async (): Promise<void> => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = undefined;
    }
    if (flushPromise) {
      await flushPromise;
      if (pendingWrites.size === 0 && !credsDirty) return;
    }

    const upserts: Array<[string, string]> = [];
    const deletes: string[] = [];

    if (credsDirty) {
      credsDirty = false;
      upserts.push(['creds', JSON.stringify(creds, BufferJSON.replacer)]);
    }

    for (const [keyId, val] of pendingWrites.entries()) {
      if (val === null) deletes.push(keyId);
      else upserts.push([keyId, val]);
    }
    pendingWrites.clear();

    if (upserts.length === 0 && deletes.length === 0) return;

    flushPromise = (async () => {
      if (upserts.length > 0) {
        const keyIds = upserts.map((u) => u[0]);
        const payloads = upserts.map((u) => u[1]);
        await pool.query(
          `INSERT INTO ${tableName} (session_id, key_id, data, updated_at)
           SELECT $1, k, d, NOW()
           FROM UNNEST($2::text[], $3::text[]) AS t(k, d)
           ON CONFLICT (session_id, key_id)
           DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          [sessionId, keyIds, payloads]
        );
      }
      if (deletes.length > 0) {
        await pool.query(
          `DELETE FROM ${tableName} WHERE session_id = $1 AND key_id = ANY($2::text[])`,
          [sessionId, deletes]
        );
      }
    })();

    try {
      await flushPromise;
    } finally {
      flushPromise = null;
    }
  };

  const scheduleFlush = () => {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      void flush().catch(() => {});
    }, debounceMs);
    flushTimer.unref?.();
  };

  const state = {
    creds,
    keys: {
      async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
        const result: { [id: string]: SignalDataTypeMap[T] } = {};
        const misses: string[] = [];

        for (const id of ids) {
          const k = keyFor(type, id);
          if (pendingWrites.has(k)) {
            const pending = pendingWrites.get(k);
            if (pending) {
              let value = JSON.parse(pending, BufferJSON.reviver) as SignalDataTypeMap[T];
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value as Record<string, unknown>) as unknown as SignalDataTypeMap[T];
              }
              result[id] = value;
            }
            continue;
          }
          const cached = keyCache.get(k) as { v: SignalDataTypeMap[T] } | undefined;
          if (cached) result[id] = cached.v;
          else misses.push(id);
        }

        if (misses.length > 0) {
          const dbKeys = misses.map((id) => keyFor(type, id));
          const res = await pool.query(
            `SELECT key_id, data FROM ${tableName} WHERE session_id = $1 AND key_id = ANY($2::text[])`,
            [sessionId, dbKeys]
          );
          const map = new Map(res.rows.map((r) => [String(r.key_id), String(r.data)]));
          for (const id of misses) {
            const raw = map.get(keyFor(type, id));
            if (!raw) continue;
            let value = JSON.parse(raw, BufferJSON.reviver) as SignalDataTypeMap[T];
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value as Record<string, unknown>) as unknown as SignalDataTypeMap[T];
            }
            keyCache.set(keyFor(type, id), { v: value });
            result[id] = value;
          }
        }
        return result;
      },
      async set(data: SignalDataSet) {
        for (const category of Object.keys(data) as Array<keyof SignalDataSet>) {
          const bucket = data[category];
          if (!bucket) continue;
          for (const id of Object.keys(bucket)) {
            const value = bucket[id];
            const k = keyFor(category, id);
            if (value === null || value === undefined) {
              keyCache.delete(k);
              pendingWrites.set(k, null);
            } else {
              keyCache.set(k, { v: value });
              pendingWrites.set(k, JSON.stringify(value, BufferJSON.replacer));
            }
          }
        }
        scheduleFlush();
      },
    },
  };

  return {
    kind: 'postgres',
    sessionId,
    state,
    async saveCreds() {
      credsDirty = true;
      await flush();
    },
    flush,
    async clearSession() {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = undefined;
      }
      pendingWrites.clear();
      keyCache.clear();
      credsDirty = false;
      await pool.query(`DELETE FROM ${tableName} WHERE session_id = $1`, [sessionId]);
    },
    async close() {
      await flush();
      keyCache.clear();
    },
  };
}
