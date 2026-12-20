import { initAuthCreds, proto, type SignalDataSet, type SignalDataTypeMap } from 'baileys';
import { LRUCache } from 'lru-cache';
import type { ViruAuthAdapter } from './types.js';

export interface MemoryAuthOptions {
  /** Max Signal key entries kept per session (prevents unbounded heap growth). */
  maxKeys?: number;
}

/**
 * Ephemeral in-memory auth adapter (great for unit tests, benchmarks, and dry-runs).
 */
export function createMemoryAuth(sessionId: string, options: MemoryAuthOptions = {}): ViruAuthAdapter {
  let creds = initAuthCreds();
  const keyCache = new LRUCache<string, object>({
    max: options.maxKeys ?? 512,
  });

  const makeKey = (type: string, id: string) => `${type}:${id}`;

  const state = {
    get creds() {
      return creds;
    },
    set creds(value) {
      creds = value;
    },
    keys: {
      async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
        const out: { [id: string]: SignalDataTypeMap[T] } = {};
        for (const id of ids) {
          const entry = keyCache.get(makeKey(type, id)) as { v: SignalDataTypeMap[T] } | undefined;
          if (!entry) continue;
          let value = entry.v;
          if (type === 'app-state-sync-key' && value) {
            value = proto.Message.AppStateSyncKeyData.fromObject(value as Record<string, unknown>) as unknown as SignalDataTypeMap[T];
          }
          out[id] = value;
        }
        return out;
      },
      async set(data: SignalDataSet) {
        for (const category of Object.keys(data) as Array<keyof SignalDataSet>) {
          const bucket = data[category];
          if (!bucket) continue;
          for (const id of Object.keys(bucket)) {
            const val = bucket[id];
            const k = makeKey(category, id);
            if (val === null || val === undefined) keyCache.delete(k);
            else keyCache.set(k, { v: val });
          }
        }
      },
    },
  };

  return {
    kind: 'memory',
    sessionId,
    state,
    async saveCreds() {
      // Already in memory.
    },
    async clearSession() {
      keyCache.clear();
      creds = initAuthCreds();
    },
    async close() {
      keyCache.clear();
    },
  };
}
