import { BufferJSON, initAuthCreds, proto } from 'baileys';
import { LRUCache } from 'lru-cache';
/**
 * Production Heroku-ready MongoDB auth adapter designed for 50 concurrent bots on 1 shared MongoClient.
 * Uses `BufferJSON`, bounded LRU caching, and debounced `bulkWrite` batching.
 */
export async function createMongoAuth(options) {
    const { collection, sessionId } = options;
    const debounceMs = options.flushDebounceMs ?? 250;
    const credsId = `${sessionId}::creds`;
    const readJson = async (docId) => {
        const doc = await collection.findOne({ _id: docId });
        if (!doc?.data)
            return null;
        return JSON.parse(doc.data, BufferJSON.reviver);
    };
    const creds = (await readJson(credsId)) ?? initAuthCreds();
    const keyCache = new LRUCache({ max: options.maxKeyCache ?? 256 });
    const pendingWrites = new Map();
    let flushTimer;
    let flushPromise = null;
    let credsDirty = false;
    const docIdFor = (type, id) => `${sessionId}::${type}::${id}`;
    const flush = async () => {
        if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = undefined;
        }
        if (flushPromise) {
            await flushPromise;
            if (pendingWrites.size === 0 && !credsDirty)
                return;
        }
        const ops = [];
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
                }
                else {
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
        if (ops.length === 0)
            return;
        flushPromise = collection.bulkWrite(ops, { ordered: false }).then(() => undefined);
        try {
            await flushPromise;
        }
        finally {
            flushPromise = null;
        }
    };
    const scheduleFlush = () => {
        if (flushTimer)
            return;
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
            async get(type, ids) {
                const result = {};
                const misses = [];
                for (const id of ids) {
                    const docId = docIdFor(type, id);
                    if (pendingWrites.has(docId)) {
                        const pending = pendingWrites.get(docId);
                        if (pending) {
                            let v = JSON.parse(pending, BufferJSON.reviver);
                            if (type === 'app-state-sync-key' && v) {
                                v = proto.Message.AppStateSyncKeyData.fromObject(v);
                            }
                            result[id] = v;
                        }
                        continue;
                    }
                    const cached = keyCache.get(docId);
                    if (cached) {
                        result[id] = cached.v;
                    }
                    else {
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
                        if (!raw)
                            continue;
                        let value = JSON.parse(raw, BufferJSON.reviver);
                        if (type === 'app-state-sync-key' && value) {
                            value = proto.Message.AppStateSyncKeyData.fromObject(value);
                        }
                        keyCache.set(docId, { v: value });
                        result[id] = value;
                    }
                }
                return result;
            },
            async set(data) {
                for (const category of Object.keys(data)) {
                    const bucket = data[category];
                    if (!bucket)
                        continue;
                    for (const id of Object.keys(bucket)) {
                        const value = bucket[id];
                        const docId = docIdFor(category, id);
                        if (value === null || value === undefined) {
                            keyCache.delete(docId);
                            pendingWrites.set(docId, null);
                        }
                        else {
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
