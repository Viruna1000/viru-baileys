import { useSqliteAuthState } from 'baileys';
/**
 * Single-file SQLite auth adapter powered by Baileys v7.2.4's built-in `useSqliteAuthState`.
 * Automatically falls back to built-in `node:sqlite` when `better-sqlite3` is absent.
 */
export async function createSqliteAuth(sessionId, options = {}) {
    const dbPath = options.filename ?? `./sessions/${sessionId}.db`;
    const result = await useSqliteAuthState({ dbPath, driver: options.driver });
    return {
        kind: 'sqlite',
        sessionId,
        state: result.state,
        saveCreds: result.saveCreds,
        async clearSession() {
            // Closing the handle is safe; callers wanting file removal can unlink `dbPath`.
            result.close();
        },
        async close() {
            result.close();
        },
    };
}
