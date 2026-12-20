import { BufferJSON, initAuthCreds, proto, type AuthenticationCreds, type SignalDataSet, type SignalDataTypeMap } from 'baileys';
import { LRUCache } from 'lru-cache';
import type { ViruAuthAdapter } from './types.js';

/** Minimal structural subset of a MongoDB Collection so `mongodb` stays an optional peer dep. */
export interface MongoCollectionLike {
  findOne(filter: Record<string, unknown>): Promise<{ _id: string; sessionId: string; data: string } | null>;
  find(filter: Record<string, unknown>): {
    toArray(): Promise<Array<{ _id: string; sessionId: string; data: string }>>;
  };
  bulkWrite(ops: Array<Record<string, unknown>>, options?: { ordered?: boolean }): Promise<unknown>;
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
export async function createMongoAuth(options: MongoAuthOptions): Promise<ViruAuthAdapter> {
  const { collection, sessionId } = options;
  const debounceMs = options.flushDebounceMs ?? 250;
  const credsId = `${sessionId}::creds`;

  const readJson = async <T>(docId: string): Promise<T | null> => {
    const doc = await collection.findOne({ _id: docId });
    if (!doc?.data) return null;
    return JSON.parse(doc.data, BufferJSON.reviver) as T;
  };

  const creds: AuthenticationCreds = (await readJson<AuthenticationCreds>(credsId)) ?? initAuthCreds();
  const keyCache = new LRUCache<string, object>({ max: options.maxKeyCache ?? 256 });
  const pendingWrites = new Map<string, string | null>();
  let flushTimer: NodeJS.Timeout | undefined;
  let flushPromise: Promise<void> | null = null;
  let credsDirty = false;

  const docIdFor = (type: string, id: string) => `${sessionId}::${type}::${id}`;

  const flush = async (): Promise<void> => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = undefined;
    }
    if (flushPromise) {
      await flushPromise;
      if (pendingWrites.size === 0 && !credsDirty) return;
    }

    const ops: Array<Record<string, unknown>> = [];
    if (credsDirty) {
      credsDirty = false;
      ops.push({
        updateOne: {
          filter: { _id: credsId },
          update: {
            $set: {
              sessionId,
              data: JSON.stringify(creds, BufferJSON.replacer),
              updatedAt: new Date(),
            },
          },
          upsert: true,
        },
      });
    }

    if (pendingWrites.size > 0) {
      const entries = [...pendingWrites.entries()];
      pendingWrites.clear();
      for (const [docId, payload] of entries) {
        if (payload === null) {
          ops.push({ deleteOne: { filter: { _id: docId } } });
        } else {
          ops.push({
            updateOne: {
              filter: { _id: docId },
              update: { $set: { sessionId, data: payload, updatedAt: new Date() } },
              upsert: true,
            },
          });
        }
      }
    }

    if (ops.length === 0) return;

    flushPromise = collection.bulkWrite(ops, { ordered: false }).then(() => undefined);
    try {
      await flushPromise;
    } finally {
      flushPromise = null;
    }
  };

  const scheduleFlush = () => {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      void flush().catch(() => {
        // Retry automatically on next write or explicit flush.
      });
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
          const docId = docIdFor(type, id);
          if (pendingWrites.has(docId)) {
            const pending = pendingWrites.get(docId);
            if (pending) {
              let v = JSON.parse(pending, BufferJSON.reviver) as SignalDataTypeMap[T];
              if (type === 'app-state-sync-key' && v) {
                v = proto.Message.AppStateSyncKeyData.fromObject(v as Record<string, unknown>) as unknown as SignalDataTypeMap[T];
              }
              result[id] = v;
            }
            continue;
          }
          const cached = keyCache.get(docId) as { v: SignalDataTypeMap[T] } | undefined;
          if (cached) {
            result[id] = cached.v;
          } else {
            misses.push(id);
          }
        }

        if (misses.length > 0) {
          const missDocIds = misses.map((id) => docIdFor(type, id));
          const docs = await collection.find({ _id: { $in: missDocIds } }).toArray();
          const byId = new Map(docs.map((d) => [d._id, d.data]));
          for (const id of misses) {
            const docId = docIdFor(type, id);
            const raw = byId.get(docId);
            if (!raw) continue;
            let value = JSON.parse(raw, BufferJSON.reviver) as SignalDataTypeMap[T];
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value as Record<string, unknown>) as unknown as SignalDataTypeMap[T];
            }
            keyCache.set(docId, { v: value });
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
            const docId = docIdFor(category, id);
            if (value === null || value === undefined) {
              keyCache.delete(docId);
              pendingWrites.set(docId, null);
            } else {
              keyCache.set(docId, { v: value });
              pendingWrites.set(docId, JSON.stringify(value, BufferJSON.replacer));
            }
          }
        }
        scheduleFlush();
      },
    },
  };

  return {
    kind: 'mongo',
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
      await collection.deleteMany({ sessionId });
    },
    async close() {
      await flush();
      keyCache.clear();
    },
  };
}
