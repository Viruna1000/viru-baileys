import { useSqliteAuthState, type SqliteAuthStateDriver } from 'baileys';
import type { ViruAuthAdapter } from './types.js';

export interface SqliteAuthOptions {
  /** Path to the SQLite database file (default: `./sessions/<sessionId>.db`). */
  filename?: string;
  /** Optional driver (`'node:sqlite'` uses Node 22.16+/24 built-in with zero native deps!). */
  driver?: SqliteAuthStateDriver;
}

/**
 * Single-file SQLite auth adapter powered by Baileys v7.2.4's built-in `useSqliteAuthState`.
 * Automatically falls back to built-in `node:sqlite` when `better-sqlite3` is absent.
 */
export async function createSqliteAuth(sessionId: string, options: SqliteAuthOptions = {}): Promise<ViruAuthAdapter> {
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
