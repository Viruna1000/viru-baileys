import type { WAMessage, WASocket } from 'baileys';
export interface CommandContext {
    botId: string;
    sock: WASocket;
    msg: WAMessage;
    jid: string;
    sender: string;
    text: string;
    prefix: string;
    command: string;
    args: string[];
    rawArgs: string;
    isGroup: boolean;
    isFromMe: boolean;
    isOwner: boolean;
    isAdmin: boolean;
    reply: (text: string) => Promise<unknown>;
}
export interface CommandDefinition {
    name: string;
    aliases?: string[];
    description?: string;
    category?: string;
    cooldownMs?: number;
    ownerOnly?: boolean;
    groupOnly?: boolean;
    privateOnly?: boolean;
    adminOnly?: boolean;
    hidden?: boolean;
    execute: (ctx: CommandContext) => Promise<void> | void;
}
export interface CommandRouterOptions {
    /** Command prefixes (default: `['.', '!', '/']`). */
    prefixes?: string[];
    /** Owner JIDs or phone numbers (digits only). */
    owners?: string[];
    /** Max cooldown entries tracked in memory (bounded for 512MB RAM). */
    maxCooldownEntries?: number;
    /** Optional hook to check if sender is group admin (avoids forced metadata fetches). */
    isGroupAdmin?: (ctx: {
        sock: WASocket;
        jid: string;
        sender: string;
    }) => Promise<boolean>;
    /** Called when a user hits a command cooldown. */
    onCooldown?: (ctx: CommandContext, retryAfterMs: number) => Promise<void> | void;
    /** Called when a command throws an unhandled error. */
    onError?: (err: unknown, ctx: CommandContext) => Promise<void> | void;
}
export declare function extractMessageText(msg: WAMessage): string;
/**
 * O(1) Map-based micro command router designed to be shared across all 50 bots
 * (one single plugin registry in RAM instead of 50 duplicate copies!).
 */
export declare class CommandRouter {
    private readonly commands;
    private readonly aliases;
    private readonly prefixes;
    private readonly owners;
    private readonly cooldowns;
    private readonly disabledPerBot;
    private readonly isGroupAdminHook?;
    private readonly onCooldown?;
    private readonly onError?;
    constructor(options?: CommandRouterOptions);
    register(def: CommandDefinition): this;
    unregister(name: string): boolean;
    setBotCommandEnabled(botId: string, commandName: string, enabled: boolean): void;
    isEnabledForBot(botId: string, commandName: string): boolean;
    list(): CommandDefinition[];
    resolve(nameOrAlias: string): CommandDefinition | undefined;
    buildHelpText(prefix?: string, title?: string): string;
    dispatch(botId: string, sock: WASocket, msg: WAMessage): Promise<boolean>;
    trimCaches(): void;
}
