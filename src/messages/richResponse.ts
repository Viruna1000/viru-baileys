import { randomBytes, randomUUID } from 'node:crypto';
import { tokenizeCode } from './codeTokenizer.js';

export const RichSubMessageType = {
  UNKNOWN: 0,
  GRID_IMAGE: 1,
  TEXT: 2,
  INLINE_IMAGE: 3,
  TABLE: 4,
  CODE: 5,
  DYNAMIC: 6,
  MAP: 7,
  LATEX: 8,
  CONTENT_ITEMS: 9,
} as const;

export interface RichTableRow {
  isHeading?: boolean;
  items: string[];
}

export type RichSectionInput =
  | { kind: 'text'; text: string; inlineEntities?: Array<Record<string, unknown>> }
  | { kind: 'code'; code: string; language?: string }
  | { kind: 'table'; title?: string; rows: RichTableRow[] }
  | { kind: 'latex'; text: string; expressions?: Array<Record<string, unknown>> };

export interface RichResponseOptions {
  /** Ordered list of sections (text, code, table, latex). */
  sections?: RichSectionInput[];
  /** Shorthand single text body. */
  text?: string;
  /** Shorthand single code block. */
  code?: string;
  language?: string;
  /** Shorthand single table. */
  table?: { title?: string; rows: RichTableRow[] };
  /** Optional footer or disclaimer string. */
  footerText?: string;
  /** Optional unique response ID. */
  responseId?: string;
  /** Wrap inside `botForwardedMessage` with AI bot metadata (default: true). */
  wrapAsBotForwarded?: boolean;
  /** Include synthetic metadata verification block for clients that inspect `botMetadata`. */
  includeBotMetadata?: boolean;
}

export function buildBotMetadataContext(): Record<string, unknown> {
  return {
    botMetadata: {
      verificationMetadata: {
        proofs: [
          {
            version: 1,
            useCase: 1,
            signature: randomBytes(64),
            certificateChain: [randomBytes(128)],
          },
        ],
      },
    },
  };
}

/**
 * Builds an AI Rich Response message (markdown text, syntax-highlighted code blocks,
 * tables, and unifiedResponse JSON payload) compatible with Baileys v7 `relayMessage`.
 */
export function buildRichResponseMessage(options: RichResponseOptions): Record<string, unknown> {
  const responseId = options.responseId ?? randomUUID();
  const sectionInputs: RichSectionInput[] = [...(options.sections ?? [])];

  if (options.text) sectionInputs.push({ kind: 'text', text: options.text });
  if (options.code) sectionInputs.push({ kind: 'code', code: options.code, language: options.language ?? 'javascript' });
  if (options.table) sectionInputs.push({ kind: 'table', title: options.table.title, rows: options.table.rows });

  const submessages: Array<Record<string, unknown>> = [];
  const unifiedSections: Array<Record<string, unknown>> = [];

  for (const sec of sectionInputs) {
    if (sec.kind === 'text') {
      submessages.push({
        messageType: RichSubMessageType.TEXT,
        messageText: sec.text,
        inlineEntities: sec.inlineEntities ?? [],
      });
      unifiedSections.push({
        view_model: {
          primitive: {
            text: sec.text,
            inline_entities: sec.inlineEntities ?? [],
            __typename: 'GenAIMarkdownTextUXPrimitive',
          },
          __typename: 'GenAISingleLayoutViewModel',
        },
      });
    } else if (sec.kind === 'code') {
      const lang = sec.language ?? 'javascript';
      const tokens = tokenizeCode(sec.code, lang);
      submessages.push({
        messageType: RichSubMessageType.CODE,
        codeMetadata: {
          codeLanguage: lang,
          codeBlocks: tokens.map((t) => ({
            highlightType: t.highlightType,
            codeContent: t.codeContent,
          })),
        },
      });
      unifiedSections.push({
        view_model: {
          primitive: {
            language: lang,
            code_blocks: tokens.map((t) => ({ content: t.codeContent, type: t.highlightName })),
            __typename: 'GenAICodeUXPrimitive',
          },
          __typename: 'GenAISingleLayoutViewModel',
        },
      });
    } else if (sec.kind === 'table') {
      submessages.push({
        messageType: RichSubMessageType.TABLE,
        tableMetadata: {
          title: sec.title ?? '',
          rows: sec.rows.map((r) => ({
            isHeading: Boolean(r.isHeading),
            items: r.items,
          })),
        },
      });
      unifiedSections.push({
        view_model: {
          primitive: {
            title: sec.title ?? '',
            rows: sec.rows.map((r) => ({
              is_header: Boolean(r.isHeading),
              cells: r.items,
              markdown_cells: r.items.map((item) => ({ text: item })),
            })),
            __typename: 'GenATableUXPrimitive',
          },
          __typename: 'GenAISingleLayoutViewModel',
        },
      });
    } else if (sec.kind === 'latex') {
      submessages.push({
        messageType: RichSubMessageType.LATEX,
        latexMetadata: {
          text: sec.text,
          expressions: sec.expressions ?? [],
        },
      });
      unifiedSections.push({
        view_model: {
          primitive: {
            text: sec.text,
            expressions: sec.expressions ?? [],
            __typename: 'GenAILatexUXPrimitive',
          },
          __typename: 'GenAISingleLayoutViewModel',
        },
      });
    }
  }

  const unifiedPayload = Buffer.from(
    JSON.stringify({ response_id: responseId, sections: unifiedSections }),
    'utf8'
  );

  const richResponseMessage: Record<string, unknown> = {
    messageType: 1,
    submessages,
    unifiedResponse: { data: unifiedPayload },
    contextInfo: options.footerText
      ? { forwardingScore: 0, isForwarded: false }
      : undefined,
  };

  if (options.wrapAsBotForwarded === false) {
    return { richResponseMessage };
  }

  return {
    ...(options.includeBotMetadata !== false ? { messageContextInfo: buildBotMetadataContext() } : {}),
    botForwardedMessage: {
      message: {
        richResponseMessage,
      },
    },
  };
}

/**
 * Adds an AI assistant icon flag (`messageContextInfo.supportAi` / `bizBot` style context)
 * onto any outgoing message payload without mutating the original object.
 */
export function attachAiFlag<T extends Record<string, unknown>>(message: T, ai = true): T {
  if (!ai) return message;
  const existingCtx = (message.messageContextInfo as Record<string, unknown> | undefined) ?? {};
  return {
    ...message,
    messageContextInfo: {
      ...existingCtx,
      ...buildBotMetadataContext(),
    },
  };
}
