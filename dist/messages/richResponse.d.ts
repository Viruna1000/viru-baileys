export declare const RichSubMessageType: {
    readonly UNKNOWN: 0;
    readonly GRID_IMAGE: 1;
    readonly TEXT: 2;
    readonly INLINE_IMAGE: 3;
    readonly TABLE: 4;
    readonly CODE: 5;
    readonly DYNAMIC: 6;
    readonly MAP: 7;
    readonly LATEX: 8;
    readonly CONTENT_ITEMS: 9;
};
export interface RichTableRow {
    isHeading?: boolean;
    items: string[];
}
export type RichSectionInput = {
    kind: 'text';
    text: string;
    inlineEntities?: Array<Record<string, unknown>>;
} | {
    kind: 'code';
    code: string;
    language?: string;
} | {
    kind: 'table';
    title?: string;
    rows: RichTableRow[];
} | {
    kind: 'latex';
    text: string;
    expressions?: Array<Record<string, unknown>>;
};
export interface RichResponseOptions {
    /** Ordered list of sections (text, code, table, latex). */
    sections?: RichSectionInput[];
    /** Shorthand single text body. */
    text?: string;
    /** Shorthand single code block. */
    code?: string;
    language?: string;
    /** Shorthand single table. */
    table?: {
        title?: string;
        rows: RichTableRow[];
    };
    /** Optional footer or disclaimer string. */
    footerText?: string;
    /** Optional unique response ID. */
    responseId?: string;
    /** Wrap inside `botForwardedMessage` with AI bot metadata (default: true). */
    wrapAsBotForwarded?: boolean;
    /** Include synthetic metadata verification block for clients that inspect `botMetadata`. */
    includeBotMetadata?: boolean;
}
export declare function buildBotMetadataContext(): Record<string, unknown>;
/**
 * Builds an AI Rich Response message (markdown text, syntax-highlighted code blocks,
 * tables, and unifiedResponse JSON payload) compatible with Baileys v7 `relayMessage`.
 */
export declare function buildRichResponseMessage(options: RichResponseOptions): Record<string, unknown>;
/**
 * Adds an AI assistant icon flag (`messageContextInfo.supportAi` / `bizBot` style context)
 * onto any outgoing message payload without mutating the original object.
 */
export declare function attachAiFlag<T extends Record<string, unknown>>(message: T, ai?: boolean): T;
