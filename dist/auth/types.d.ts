import type { AuthenticationState } from 'baileys';
export interface ViruAuthAdapter {
    readonly kind: 'memory' | 'multi-file' | 'sqlite' | 'mongo' | 'postgres';
    readonly sessionId: string;
    readonly state: AuthenticationState;
    saveCreds(): Promise<void>;
    /** Flushes any debounced/pending key writes immediately. */
    flush?(): Promise<void>;
    /** Deletes stored credentials & signal keys for this session. */
    clearSession(): Promise<void>;
    /** Closes adapter resources without necessarily closing shared DB pools. */
    close(): Promise<void>;
}
