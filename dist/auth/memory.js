import { initAuthCreds, proto } from 'baileys';
import { LRUCache } from 'lru-cache';
/**
 * Ephemeral in-memory auth adapter (great for unit tests, benchmarks, and dry-runs).
 */
export function createMemoryAuth(sessionId, options = {}) {
    let creds = initAuthCreds();
    const keyCache = new LRUCache({
        max: options.maxKeys ?? 512,
    });
    const makeKey = (type, id) => `${type}:${id}`;
    const state = {
        get creds() {
            return creds;
        },
        set creds(value) {
            creds = value;
        },
        keys: {
            async get(type, ids) {
                const out = {};
                for (const id of ids) {
                    const entry = keyCache.get(makeKey(type, id));
                    if (!entry)
                        continue;
                    let value = entry.v;
                    if (type === 'app-state-sync-key' && value) {
                        value = proto.Message.AppStateSyncKeyData.fromObject(value);
                    }
                    out[id] = value;
                }
                return out;
            },
            async set(data) {
                for (const category of Object.keys(data)) {
                    const bucket = data[category];
                    if (!bucket)
                        continue;
                    for (const id of Object.keys(bucket)) {
                        const val = bucket[id];
                        const k = makeKey(category, id);
                        if (val === null || val === undefined)
                            keyCache.delete(k);
                        else
                            keyCache.set(k, { v: val });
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
