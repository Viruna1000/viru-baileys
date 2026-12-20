import { LRUCache } from 'lru-cache';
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
  isGroupAdmin?: (ctx: { sock: WASocket; jid: string; sender: string }) => Promise<boolean>;
  /** Called when a user hits a command cooldown. */
  onCooldown?: (ctx: CommandContext, retryAfterMs: number) => Promise<void> | void;
  /** Called when a command throws an unhandled error. */
  onError?: (err: unknown, ctx: CommandContext) => Promise<void> | void;
}

export function extractMessageText(msg: WAMessage): string {
  const m = msg.message;
  if (!m) return '';
  return (
    m.conversation ??
    m.extendedTextMessage?.text ??
    m.imageMessage?.caption ??
    m.videoMessage?.caption ??
    m.documentMessage?.caption ??
    m.buttonsResponseMessage?.selectedDisplayText ??
    m.listResponseMessage?.title ??
    ''
  );
}

/**
 * O(1) Map-based micro command router designed to be shared across all 50 bots
 * (one single plugin registry in RAM instead of 50 duplicate copies!).
 */
export class CommandRouter {
  private readonly commands = new Map<string, CommandDefinition>();
  private readonly aliases = new Map<string, string>();
  private readonly prefixes: string[];
  private readonly owners: Set<string>;
  private readonly cooldowns: LRUCache<string, number>;
  private readonly disabledPerBot = new Map<string, Set<string>>();
  private readonly isGroupAdminHook?: CommandRouterOptions['isGroupAdmin'];
  private readonly onCooldown?: CommandRouterOptions['onCooldown'];
  private readonly onError?: CommandRouterOptions['onError'];

  constructor(options: CommandRouterOptions = {}) {
    this.prefixes = (options.prefixes ?? ['.', '!', '/']).slice().sort((a, b) => b.length - a.length);
    this.owners = new Set((options.owners ?? []).map((o) => o.replace(/\D/g, '')));
    this.cooldowns = new LRUCache<string, number>({ max: options.maxCooldownEntries ?? 5_000 });
    this.isGroupAdminHook = options.isGroupAdmin;
    this.onCooldown = options.onCooldown;
    this.onError = options.onError;
  }

  register(def: CommandDefinition): this {
    const key = def.name.trim().toLowerCase();
    this.commands.set(key, { ...def, name: key });
    for (const alias of def.aliases ?? []) {
      this.aliases.set(alias.trim().toLowerCase(), key);
    }
    return this;
  }

  unregister(name: string): boolean {
    const key = name.trim().toLowerCase();
    const def = this.commands.get(key);
    if (!def) return false;
    this.commands.delete(key);
    for (const alias of def.aliases ?? []) {
      if (this.aliases.get(alias.toLowerCase()) === key) {
        this.aliases.delete(alias.toLowerCase());
      }
    }
    return true;
  }

  setBotCommandEnabled(botId: string, commandName: string, enabled: boolean): void {
    const key = commandName.trim().toLowerCase();
    let set = this.disabledPerBot.get(botId);
    if (enabled) {
      set?.delete(key);
      if (set && set.size === 0) this.disabledPerBot.delete(botId);
      return;
    }
    if (!set) {
      set = new Set<string>();
      this.disabledPerBot.set(botId, set);
    }
    set.add(key);
  }

  isEnabledForBot(botId: string, commandName: string): boolean {
    return !this.disabledPerBot.get(botId)?.has(commandName.toLowerCase());
  }

  list(): CommandDefinition[] {
    return [...this.commands.values()];
  }

  resolve(nameOrAlias: string): CommandDefinition | undefined {
    const lower = nameOrAlias.toLowerCase();
    const direct = this.commands.get(lower);
    if (direct) return direct;
    const mapped = this.aliases.get(lower);
    return mapped ? this.commands.get(mapped) : undefined;
  }

  buildHelpText(prefix = this.prefixes[0] ?? '.', title = 'VIRU Baileys — Commands'): string {
    const byCategory = new Map<string, CommandDefinition[]>();
    for (const def of this.commands.values()) {
      if (def.hidden) continue;
      const cat = def.category ?? 'General';
      const arr = byCategory.get(cat) ?? [];
      arr.push(def);
      byCategory.set(cat, arr);
    }
    const lines: string[] = [`*${title}*`, ''];
    for (const [cat, defs] of byCategory.entries()) {
      lines.push(`▸ *${cat}*`);
      for (const d of defs) {
        const desc = d.description ? ` — ${d.description}` : '';
        lines.push(`  • \`${prefix}${d.name}\`${desc}`);
      }
      lines.push('');
    }
    return lines.join('\n').trim();
  }

  async dispatch(botId: string, sock: WASocket, msg: WAMessage): Promise<boolean> {
    const text = extractMessageText(msg).trim();
    if (!text) return false;

    const prefix = this.prefixes.find((p) => text.startsWith(p));
    if (!prefix) return false;

    const withoutPrefix = text.slice(prefix.length).trim();
    if (!withoutPrefix) return false;

    const firstSpace = withoutPrefix.search(/\s/);
    const commandToken = (firstSpace === -1 ? withoutPrefix : withoutPrefix.slice(0, firstSpace)).toLowerCase();
    const rawArgs = firstSpace === -1 ? '' : withoutPrefix.slice(firstSpace).trim();
    const args = rawArgs ? rawArgs.split(/\s+/) : [];

    const def = this.resolve(commandToken);
    if (!def || !this.isEnabledForBot(botId, def.name)) return false;

    const jid = msg.key.remoteJid ?? '';
    if (!jid) return false;
    const isGroup = jid.endsWith('@g.us');
    const isFromMe = Boolean(msg.key.fromMe);
    const sender = (isGroup ? msg.key.participant : jid) ?? '';
    const senderDigits = sender.split('@')[0].split(':')[0].replace(/\D/g, '');
    const isOwner = isFromMe || this.owners.has(senderDigits);

    const ctx: CommandContext = {
      botId,
      sock,
      msg,
      jid,
      sender,
      text,
      prefix,
      command: def.name,
      args,
      rawArgs,
      isGroup,
      isFromMe,
      isOwner,
      isAdmin: false,
      reply: (replyText: string) => sock.sendMessage(jid, { text: replyText }, { quoted: msg }),
    };

    if (def.ownerOnly && !isOwner) return true;
    if (def.groupOnly && !isGroup) return true;
    if (def.privateOnly && isGroup) return true;

    if (def.adminOnly && isGroup && !isOwner) {
      if (this.isGroupAdminHook) {
        ctx.isAdmin = await this.isGroupAdminHook({ sock, jid, sender });
      }
      if (!ctx.isAdmin) return true;
    }

    if (def.cooldownMs && def.cooldownMs > 0 && !isOwner) {
      const cdKey = `${botId}:${def.name}:${sender}`;
      const now = Date.now();
      const expiresAt = this.cooldowns.get(cdKey);
      if (expiresAt && expiresAt > now) {
        await this.onCooldown?.(ctx, expiresAt - now);
        return true;
      }
      this.cooldowns.set(cdKey, now + def.cooldownMs, { ttl: def.cooldownMs });
    }

    try {
      await def.execute(ctx);
    } catch (err) {
      if (this.onError) await this.onError(err, ctx);
    }
    return true;
  }

  trimCaches(): void {
    this.cooldowns.purgeStale();
  }
}
