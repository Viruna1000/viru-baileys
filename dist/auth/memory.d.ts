import type { ViruAuthAdapter } from './types.js';
export interface MemoryAuthOptions {
    /** Max Signal key entries kept per session (prevents unbounded heap growth). */
    maxKeys?: number;
}
/**
 * Ephemeral in-memory auth adapter (great for unit tests, benchmarks, and dry-runs).
 */
export declare function createMemoryAuth(sessionId: string, options?: MemoryAuthOptions): ViruAuthAdapter;
