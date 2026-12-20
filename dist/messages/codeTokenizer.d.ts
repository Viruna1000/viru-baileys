export declare const CodeHighlightType: {
    readonly DEFAULT: 0;
    readonly KEYWORD: 1;
    readonly METHOD: 2;
    readonly STRING: 3;
    readonly NUMBER: 4;
    readonly COMMENT: 5;
};
export type CodeHighlightName = keyof typeof CodeHighlightType;
export interface CodeBlockToken {
    highlightType: number;
    highlightName: CodeHighlightName;
    codeContent: string;
}
export declare function tokenizeCode(code: string, language?: string): CodeBlockToken[];
