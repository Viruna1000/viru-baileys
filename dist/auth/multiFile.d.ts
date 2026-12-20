import type { ViruAuthAdapter } from './types.js';
/**
 * Local multi-file auth adapter for development.
 * Note: Do NOT rely on this on Heroku because dyno filesystems are ephemeral!
 * Use `createMongoAuth` or `createPostgresAuth` on Heroku.
 */
export declare function createMultiFileAuth(folder: string, sessionId?: string): Promise<ViruAuthAdapter>;
