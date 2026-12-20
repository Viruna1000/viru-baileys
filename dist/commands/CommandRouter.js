import { LRUCache } from 'lru-cache';
export function extractMessageText(msg) {
    const m = msg.message;
    if (!m)
        return '';
    return (m.conversation ??
        m.extendedTextMessage?.text ??
        m.imageMessage?.caption ??
        m.videoMessage?.caption ??
        m.documentMessage?.caption ??
        m.buttonsResponseMessage?.selectedDisplayText ??
        m.listResponseMessage?.title ??
        '');
}
/**
 * O(1) Map-based micro command router designed to be shared across all 50 bots
 * (one single plugin registry in RAM instead of 50 duplicate copies!).
 */
export class CommandRouter {
    commands = new Map();
    aliases = new Map();
    prefixes;
    owners;
    cooldowns;
    disabledPerBot = new Map();
    isGroupAdminHook;
    onCooldown;
    onError;
    constructor(options = {}) {
        this.prefixes = (options.prefixes ?? ['.', '!', '/']).slice().sort((a, b) => b.length - a.length);
        this.owners = new Set((options.owners ?? []).map((o) => o.replace(/\D/g, '')));
        this.cooldowns = new LRUCache({ max: options.maxCooldownEntries ?? 5_000 });
        this.isGroupAdminHook = options.isGroupAdmin;
        this.onCooldown = options.onCooldown;
        this.onError = options.onError;
    }
    register(def) {
        const key = def.name.trim().toLowerCase();
        this.commands.set(key, { ...def, name: key });
        for (const alias of def.aliases ?? []) {
            this.aliases.set(alias.trim().toLowerCase(), key);
        }
        return this;
    }
    unregister(name) {
        const key = name.trim().toLowerCase();
        const def = this.commands.get(key);
        if (!def)
            return false;
        this.commands.delete(key);
        for (const alias of def.aliases ?? []) {
            if (this.aliases.get(alias.toLowerCase()) === key) {
                this.aliases.delete(alias.toLowerCase());
            }
        }
        return true;
    }
    setBotCommandEnabled(botId, commandName, enabled) {
        const key = commandName.trim().toLowerCase();
        let set = this.disabledPerBot.get(botId);
        if (enabled) {
            set?.delete(key);
            if (set && set.size === 0)
                this.disabledPerBot.delete(botId);
            return;
        }
        if (!set) {
            set = new Set();
            this.disabledPerBot.set(botId, set);
        }
        set.add(key);
    }
    isEnabledForBot(botId, commandName) {
        return !this.disabledPerBot.get(botId)?.has(commandName.toLowerCase());
    }
    list() {
        return [...this.commands.values()];
    }
    resolve(nameOrAlias) {
        const lower = nameOrAlias.toLowerCase();
        const direct = this.commands.get(lower);
        if (direct)
            return direct;
        const mapped = this.aliases.get(lower);
        return mapped ? this.commands.get(mapped) : undefined;
    }
    buildHelpText(prefix = this.prefixes[0] ?? '.', title = 'VIRU Baileys — Commands') {
        const byCategory = new Map();
        for (const def of this.commands.values()) {
            if (def.hidden)
                continue;
            const cat = def.category ?? 'General';
            const arr = byCategory.get(cat) ?? [];
            arr.push(def);
            byCategory.set(cat, arr);
        }
        const lines = [`*${title}*`, ''];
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
    async dispatch(botId, sock, msg) {
        const text = extractMessageText(msg).trim();
        if (!text)
            return false;
        const prefix = this.prefixes.find((p) => text.startsWith(p));
        if (!prefix)
            return false;
        const withoutPrefix = text.slice(prefix.length).trim();
        if (!withoutPrefix)
            return false;
        const firstSpace = withoutPrefix.search(/\s/);
        const commandToken = (firstSpace === -1 ? withoutPrefix : withoutPrefix.slice(0, firstSpace)).toLowerCase();
        const rawArgs = firstSpace === -1 ? '' : withoutPrefix.slice(firstSpace).trim();
        const args = rawArgs ? rawArgs.split(/\s+/) : [];
        const def = this.resolve(commandToken);
        if (!def || !this.isEnabledForBot(botId, def.name))
            return false;
        const jid = msg.key.remoteJid ?? '';
        if (!jid)
            return false;
        const isGroup = jid.endsWith('@g.us');
        const isFromMe = Boolean(msg.key.fromMe);
        const sender = (isGroup ? msg.key.participant : jid) ?? '';
        const senderDigits = sender.split('@')[0].split(':')[0].replace(/\D/g, '');
        const isOwner = isFromMe || this.owners.has(senderDigits);
        const ctx = {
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
            reply: (replyText) => sock.sendMessage(jid, { text: replyText }, { quoted: msg }),
        };
        if (def.ownerOnly && !isOwner)
            return true;
        if (def.groupOnly && !isGroup)
            return true;
        if (def.privateOnly && isGroup)
            return true;
        if (def.adminOnly && isGroup && !isOwner) {
            if (this.isGroupAdminHook) {
                ctx.isAdmin = await this.isGroupAdminHook({ sock, jid, sender });
            }
            if (!ctx.isAdmin)
                return true;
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
        }
        catch (err) {
            if (this.onError)
                await this.onError(err, ctx);
        }
        return true;
    }
    trimCaches() {
        this.cooldowns.purgeStale();
    }
}
