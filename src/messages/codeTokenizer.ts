export const CodeHighlightType = {
  DEFAULT: 0,
  KEYWORD: 1,
  METHOD: 2,
  STRING: 3,
  NUMBER: 4,
  COMMENT: 5,
} as const;

export type CodeHighlightName = keyof typeof CodeHighlightType;

export interface CodeBlockToken {
  highlightType: number;
  highlightName: CodeHighlightName;
  codeContent: string;
}

const LANGUAGE_KEYWORDS: Record<string, ReadonlySet<string>> = {
  javascript: new Set(['async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while', 'yield']),
  typescript: new Set(['abstract', 'as', 'async', 'await', 'boolean', 'break', 'case', 'catch', 'class', 'const', 'continue', 'declare', 'default', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'interface', 'let', 'namespace', 'new', 'null', 'number', 'of', 'private', 'protected', 'public', 'readonly', 'return', 'static', 'string', 'switch', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'unknown', 'void', 'while']),
  python: new Set(['and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'True', 'try', 'while', 'with', 'yield']),
  bash: new Set(['case', 'do', 'done', 'elif', 'else', 'esac', 'export', 'fi', 'for', 'function', 'if', 'in', 'local', 'return', 'then', 'unset', 'while']),
  sql: new Set(['SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'IF', 'NOT', 'EXISTS', 'PRIMARY', 'KEY', 'INDEX', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ON', 'ORDER', 'BY', 'GROUP', 'LIMIT', 'AS', 'AND', 'OR', 'NULL', 'TEXT', 'INT', 'BOOLEAN', 'TIMESTAMPTZ', 'NOW', 'DEFAULT', 'CONFLICT', 'DO', 'EXCLUDED']),
  json: new Set(['true', 'false', 'null']),
};

LANGUAGE_KEYWORDS.js = LANGUAGE_KEYWORDS.javascript;
LANGUAGE_KEYWORDS.ts = LANGUAGE_KEYWORDS.typescript;
LANGUAGE_KEYWORDS.py = LANGUAGE_KEYWORDS.python;
LANGUAGE_KEYWORDS.sh = LANGUAGE_KEYWORDS.bash;

const TOKEN_REGEX =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|([a-zA-Z_$][\w$]*)(?=\s*\()|([a-zA-Z_$][\w$]*)|(\b\d+(?:\.\d+)?\b)|([\s\S])/g;

const HIGHLIGHT_NAMES: Record<number, CodeHighlightName> = {
  0: 'DEFAULT',
  1: 'KEYWORD',
  2: 'METHOD',
  3: 'STRING',
  4: 'NUMBER',
  5: 'COMMENT',
};

export function tokenizeCode(code: string, language = 'javascript'): CodeBlockToken[] {
  const lang = language.toLowerCase();
  const keywords = LANGUAGE_KEYWORDS[lang];
  const isSql = lang === 'sql';
  const tokens: CodeBlockToken[] = [];

  TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_REGEX.exec(code)) !== null) {
    if (match[1]) {
      tokens.push({ highlightType: CodeHighlightType.COMMENT, highlightName: 'COMMENT', codeContent: match[1] });
    } else if (match[2]) {
      tokens.push({ highlightType: CodeHighlightType.STRING, highlightName: 'STRING', codeContent: match[2] });
    } else if (match[3]) {
      const word = match[3];
      const hit = keywords && (isSql ? keywords.has(word.toUpperCase()) : keywords.has(word));
      const t = hit ? CodeHighlightType.KEYWORD : CodeHighlightType.METHOD;
      tokens.push({ highlightType: t, highlightName: HIGHLIGHT_NAMES[t], codeContent: word });
    } else if (match[4]) {
      const word = match[4];
      const hit = keywords && (isSql ? keywords.has(word.toUpperCase()) : keywords.has(word));
      const t = hit ? CodeHighlightType.KEYWORD : CodeHighlightType.DEFAULT;
      tokens.push({ highlightType: t, highlightName: HIGHLIGHT_NAMES[t], codeContent: word });
    } else if (match[5]) {
      tokens.push({ highlightType: CodeHighlightType.NUMBER, highlightName: 'NUMBER', codeContent: match[5] });
    } else if (match[6]) {
      tokens.push({ highlightType: CodeHighlightType.DEFAULT, highlightName: 'DEFAULT', codeContent: match[6] });
    }
  }
  return tokens;
}
