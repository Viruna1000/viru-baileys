import fs from 'node:fs/promises';
import path from 'node:path';
import { useMultiFileAuthState } from 'baileys';
import type { ViruAuthAdapter } from './types.js';

/**
 * Local multi-file auth adapter for development.
 * Note: Do NOT rely on this on Heroku because dyno filesystems are ephemeral!
 * Use `createMongoAuth` or `createPostgresAuth` on Heroku.
 */
export async function createMultiFileAuth(folder: string, sessionId?: string): Promise<ViruAuthAdapter> {
  const abs = path.resolve(folder);
  const { state, saveCreds } = await useMultiFileAuthState(abs);
  return {
    kind: 'multi-file',
    sessionId: sessionId ?? path.basename(abs),
    state,
    saveCreds,
    async clearSession() {
      await fs.rm(abs, { recursive: true, force: true });
    },
    async close() {
      // Nothing persistent to close.
    },
  };
}
