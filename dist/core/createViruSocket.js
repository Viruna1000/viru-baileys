import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, } from 'baileys';
import { ViruCallController } from '../calls/CallAutoAnswer.js';
import { sendAlbum } from '../messages/media.js';
import { makeCarouselContent, makeListContent, makeNativeFlowContent, makeReplyButtonsContent, } from '../messages/interactive.js';
import { buildRichResponseMessage } from '../messages/richResponse.js';
import { RateLimiter } from '../security/RateLimiter.js';
import { ViruBrowsers } from './branding.js';
/** Minimal pino-compatible silent logger (avoids allocating log objects across 50 bots). */
export const silentLogger = {
    level: 'silent',
    child() {
        return this;
    },
    trace() { },
    debug() { },
    info() { },
    warn() { },
    error() { },
    fatal() { },
};
/**
 * Creates a memory-slimmed, full-featured VIRU Baileys socket tuned so 50 concurrent
 * instances can share one Heroku 512MB dyno.
 */
export async function createViruSocket(options) {
    const { botId, auth } = options;
    const rateLimiter = new RateLimiter(options.rateLimit ?? { maxPerWindow: 25, windowMs: 60_000 });
    const maxReconnectDelayMs = options.maxReconnectDelayMs ?? 60_000;
    let resolvedVersion;
    if (Array.isArray(options.version)) {
        resolvedVersion = options.version;
    }
    else if (options.version !== false) {
        try {
            const latest = await fetchLatestBaileysVersion();
            resolvedVersion = latest.version;
        }
        catch {
            resolvedVersion = undefined;
        }
    }
    let destroyed = false;
    let reconnectTimer;
    let reconnectAttempt = 0;
    let pairingRequested = false;
    const ignoreBroadcasts = options.ignoreBroadcasts ?? false;
    const ignoreNewsletters = options.ignoreNewsletters ?? false;
    let currentCalls;
    const shouldIgnoreJid = (jid) => {
        if (ignoreBroadcasts && jid === 'status@broadcast')
            return true;
        if (ignoreNewsletters && jid.endsWith('@newsletter'))
            return true;
        return false;
    };
    const buildSocket = async () => {
        const config = {
            auth: auth.state,
            browser: options.browser ?? ViruBrowsers.android(),
            logger: silentLogger,
            ...(resolvedVersion ? { version: resolvedVersion } : {}),
            // --- 512MB RAM multi-tenant slimming defaults ---
            syncFullHistory: false,
            markOnlineOnConnect: false,
            generateHighQualityLinkPreview: false,
            shouldIgnoreJid,
            msgRetryCounterCache: options.msgRetryCounterCache,
            userDevicesCache: options.userDevicesCache,
            cachedGroupMetadata: options.cachedGroupMetadata,
            keepAliveIntervalMs: 30_000,
            connectTimeoutMs: 45_000,
            defaultQueryTimeoutMs: 45_000,
            maxMsgRetryCount: 3,
            ...options.baileysConfig,
        };
        const sock = makeWASocket(config);
        sock.ev.on('creds.update', () => {
            void auth.saveCreds().catch(() => { });
        });
        if (options.onGroupMetadataUpdate) {
            const cb = options.onGroupMetadataUpdate;
            sock.ev.on('groups.update', (updates) => {
                for (const u of updates) {
                    if (u.id)
                        void sock.groupMetadata(u.id).then((m) => cb(u.id, m)).catch(() => { });
                }
            });
        }
        sock.ev.on('messages.upsert', (event) => {
            if (destroyed)
                return;
            for (const msg of event.messages) {
                if (!msg.message)
                    continue;
                if (options.commandRouter && (event.type === 'notify' || event.type === 'append')) {
                    void options.commandRouter.dispatch(botId, sock, msg).catch(() => { });
                }
                if (options.onMessage) {
                    void Promise.resolve(options.onMessage({ botId, sock, msg, type: event.type })).catch(() => { });
                }
            }
        });
        // Attach VoIP ONLY when calling is requested (lazy WASM loading!).
        if (options.enableCalling || options.autoAnswer?.enabled) {
            const controller = new ViruCallController(sock, {
                ...options.autoAnswer,
                botId,
                globalCallLimiter: options.globalCallLimiter,
                sharedCooldowns: options.sharedCooldowns,
                memoryGuard: options.memoryGuard,
            });
            await controller.attach();
            currentCalls = controller;
            handle.calls = controller;
        }
        sock.ev.on('connection.update', async (update) => {
            if (destroyed)
                return;
            const { connection, lastDisconnect, qr } = update;
            if (qr) {
                options.onStatus?.('qr', { qr });
                if (options.phoneNumber && !auth.state.creds.registered && !pairingRequested) {
                    pairingRequested = true;
                    try {
                        const code = await sock.requestPairingCode(options.phoneNumber.replace(/\D/g, ''));
                        options.onStatus?.('qr', { pairingCode: code });
                    }
                    catch (err) {
                        options.onStatus?.('error', { error: err instanceof Error ? err.message : String(err) });
                    }
                }
            }
            if (connection === 'open') {
                reconnectAttempt = 0;
                options.onStatus?.('open');
            }
            else if (connection === 'close') {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                const isLoggedOut = statusCode === DisconnectReason.loggedOut;
                if (currentCalls) {
                    const old = currentCalls;
                    currentCalls = undefined;
                    handle.calls = undefined;
                    await old.destroy().catch(() => { });
                }
                if (isLoggedOut) {
                    options.onStatus?.('logged_out', { error: 'Session logged out' });
                    return;
                }
                if (options.autoReconnect === false) {
                    options.onStatus?.('stopped');
                    return;
                }
                reconnectAttempt += 1;
                const base = Math.min(maxReconnectDelayMs, 2_000 * 2 ** Math.min(reconnectAttempt, 5));
                const jitter = Math.floor(Math.random() * 1_500);
                const pressurePenalty = options.memoryGuard?.isThrottled ? 15_000 : 0;
                const delay = base + jitter + pressurePenalty;
                options.onStatus?.('reconnecting', {
                    error: lastDisconnect?.error instanceof Error ? lastDisconnect.error.message : undefined,
                });
                if (reconnectTimer)
                    clearTimeout(reconnectTimer);
                reconnectTimer = setTimeout(() => {
                    if (destroyed)
                        return;
                    void buildSocket()
                        .then((nextSock) => {
                        handle.sock = nextSock;
                    })
                        .catch((err) => {
                        options.onStatus?.('error', { error: err instanceof Error ? err.message : String(err) });
                    });
                }, delay);
                reconnectTimer.unref?.();
            }
        });
        return sock;
    };
    const handle = {
        botId,
        sock: undefined,
        calls: undefined,
        rateLimiter,
        viru: {
            botId,
            sendAlbum: (jid, items, opts) => sendAlbum(handle.sock, jid, items, opts),
            sendRichResponse: async (jid, richOpts, quoted) => {
                const payload = buildRichResponseMessage(richOpts);
                await handle.sock.relayMessage(jid, payload, {
                    messageId: undefined,
                    additionalAttributes: quoted ? undefined : undefined,
                });
                return undefined;
            },
            sendReplyButtons: (jid, opts, quoted) => handle.sock.sendMessage(jid, makeReplyButtonsContent(opts), quoted ? { quoted } : undefined),
            sendList: (jid, opts, quoted) => handle.sock.sendMessage(jid, makeListContent(opts), quoted ? { quoted } : undefined),
            sendNativeFlow: (jid, opts, quoted) => handle.sock.sendMessage(jid, makeNativeFlowContent(opts), quoted ? { quoted } : undefined),
            sendCarousel: (jid, opts, quoted) => handle.sock.sendMessage(jid, makeCarouselContent(opts), quoted ? { quoted } : undefined),
            sendRawProto: async (jid, message, messageId) => handle.sock.relayMessage(jid, message, { messageId }),
            sendSafe: async (jid, content, opts) => {
                const check = rateLimiter.check(`${botId}:${jid}`);
                if (!check.allowed) {
                    throw new Error(`Rate limited for ${jid}. Retry after ${check.retryAfterMs}ms`);
                }
                await rateLimiter.waitJitter();
                return handle.sock.sendMessage(jid, content, opts);
            },
            requestPairingCode: (phone, customCode) => handle.sock.requestPairingCode(phone.replace(/\D/g, ''), customCode),
            enableCalls: async (patch) => {
                if (currentCalls) {
                    if (patch)
                        currentCalls.updateConfig(patch);
                    return currentCalls;
                }
                const controller = new ViruCallController(handle.sock, {
                    ...options.autoAnswer,
                    ...patch,
                    botId,
                    enabled: patch?.enabled ?? options.autoAnswer?.enabled ?? true,
                    globalCallLimiter: options.globalCallLimiter,
                    sharedCooldowns: options.sharedCooldowns,
                    memoryGuard: options.memoryGuard,
                });
                await controller.attach();
                currentCalls = controller;
                handle.calls = controller;
                return controller;
            },
        },
        async destroy() {
            if (destroyed)
                return;
            destroyed = true;
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = undefined;
            }
            if (currentCalls) {
                const c = currentCalls;
                currentCalls = undefined;
                handle.calls = undefined;
                await c.destroy().catch(() => { });
            }
            try {
                handle.sock?.end(undefined);
            }
            catch {
                // Ignore close race.
            }
            await auth.flush?.().catch(() => { });
            rateLimiter.clear();
        },
    };
    handle.sock = await buildSocket();
    return handle;
}
