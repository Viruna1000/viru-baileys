import http from 'node:http';
import crypto from 'node:crypto';
import { createMemoryAuth, createMongoAuth, createPostgresAuth, createSqliteAuth, type ViruAuthAdapter } from './auth/index.js';
import { CommandRouter } from './commands/CommandRouter.js';
import { VIRU_AUTHOR, VIRU_NAME, VIRU_VERSION, ViruBrowsers } from './core/branding.js';
import { BotPool } from './pool/BotPool.js';

const PORT = Number(process.env.PORT ?? 3000);
const API_KEY = process.env.VIRU_API_KEY ?? '';
const MAX_BOTS = Number(process.env.VIRU_MAX_BOTS ?? 50);
const MAX_CALLS = Number(process.env.VIRU_MAX_GLOBAL_CALLS ?? 2);
const MAX_CONNECTS = Number(process.env.VIRU_MAX_CONCURRENT_CONNECTS ?? 5);
const MEMORY_LIMIT_MB = Number(process.env.VIRU_MEMORY_LIMIT_MB ?? 512);
const SOFT_LIMIT_MB = Number(process.env.VIRU_SOFT_MEMORY_MB ?? 380);
const HARD_LIMIT_MB = Number(process.env.VIRU_HARD_MEMORY_MB ?? 440);
const DEFAULT_AUDIO = process.env.VIRU_CALL_AUDIO ?? '';
const DEFAULT_VIDEO = process.env.VIRU_CALL_VIDEO ?? '';
const VIDEO_WIDTH = Number(process.env.VIRU_CALL_VIDEO_WIDTH ?? 640);
const VIDEO_HEIGHT = Number(process.env.VIRU_CALL_VIDEO_HEIGHT ?? 360);
const VIDEO_FPS = Number(process.env.VIRU_CALL_VIDEO_FPS ?? 15);
const ALLOW_LIVE_FFMPEG = process.env.VIRU_ALLOW_LIVE_FFMPEG === 'true';

const router = new CommandRouter({
  prefixes: (process.env.VIRU_PREFIXES ?? '.,!,/').split(','),
  owners: (process.env.VIRU_OWNERS ?? '').split(',').filter(Boolean),
});

router.register({
  name: 'ping',
  aliases: ['alive', 'speed'],
  category: 'System',
  description: 'Check bot status & memory usage',
  cooldownMs: 3_000,
  execute: async (ctx) => {
    const m = pool.metrics();
    await ctx.reply(
      `*${VIRU_NAME} v${VIRU_VERSION}* (${VIRU_AUTHOR})\n` +
        `Bots: ${m.bots.total}/${m.bots.max} | Calls: ${m.calls.globalActive}/${m.calls.globalMax}\n` +
        `RAM: ${m.memory.rssMB} MB / ${m.memory.limitMB} MB (${m.memory.perBotRssMB} MB/bot)`
    );
  },
});

router.register({
  name: 'menu',
  aliases: ['help'],
  category: 'System',
  description: 'Show available commands',
  cooldownMs: 5_000,
  execute: async (ctx) => {
    await ctx.reply(router.buildHelpText(ctx.prefix, `${VIRU_NAME} — Menu`));
  },
});

const pool = new BotPool({
  maxBots: MAX_BOTS,
  maxConcurrentConnects: MAX_CONNECTS,
  globalMaxConcurrentCalls: MAX_CALLS,
  memoryLimitMB: MEMORY_LIMIT_MB,
  softMemoryLimitMB: SOFT_LIMIT_MB,
  hardMemoryLimitMB: HARD_LIMIT_MB,
  commandRouter: router,
});

// Shared DB client handle (ONE connection pool for all 50 bots!).
let closeSharedDb: (() => Promise<void>) | undefined;
let createAuthForSession: (sessionId: string) => Promise<ViruAuthAdapter>;

async function initStorage(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  const pgUrl = process.env.DATABASE_URL;
  const authMode = (process.env.VIRU_AUTH_MODE ?? (mongoUri ? 'mongo' : pgUrl ? 'postgres' : 'memory')).toLowerCase();

  if (authMode === 'mongo' && mongoUri) {
    const modName = 'mongodb';
    const { MongoClient } = (await import(modName)) as {
      MongoClient: new (uri: string, opts?: Record<string, unknown>) => {
        connect(): Promise<void>;
        db(name?: string): { collection(name: string): import('./auth/mongo.js').MongoCollectionLike };
        close(): Promise<void>;
      };
    };
    const client = new MongoClient(mongoUri, { maxPoolSize: 5 });
    await client.connect();
    const db = client.db(process.env.MONGODB_DB || undefined);
    const col = db.collection(process.env.MONGODB_COLLECTION || 'viru_wa_auth');
    closeSharedDb = () => client.close();
    createAuthForSession = (sessionId) => createMongoAuth({ collection: col, sessionId });
    return;
  }

  if (authMode === 'postgres' && pgUrl) {
    const modName = 'pg';
    const pgMod = (await import(modName)) as {
      Pool?: new (opts: Record<string, unknown>) => import('./auth/postgres.js').PgPoolLike & { end(): Promise<void> };
      default?: {
        Pool: new (opts: Record<string, unknown>) => import('./auth/postgres.js').PgPoolLike & { end(): Promise<void> };
      };
    };
    const PoolCtor = pgMod.Pool ?? pgMod.default?.Pool;
    if (!PoolCtor) throw new Error('Failed to load pg.Pool');
    const pgPool = new PoolCtor({
      connectionString: pgUrl,
      max: 5,
      ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false },
    });
    closeSharedDb = () => pgPool.end();
    createAuthForSession = (sessionId) => createPostgresAuth({ pool: pgPool, sessionId });
    return;
  }

  if (authMode === 'sqlite') {
    createAuthForSession = (sessionId) => createSqliteAuth(sessionId);
    return;
  }

  createAuthForSession = async (sessionId) => createMemoryAuth(sessionId);
}

function isAuthorized(req: http.IncomingMessage): boolean {
  if (!API_KEY) return false;
  const provided = req.headers['x-api-key'];
  if (typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(API_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 64 * 1024) throw new Error('Payload too large');
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(data),
  });
  res.end(data);
}

function buildDefaultAutoAnswer(enabled: boolean) {
  if (!enabled && !DEFAULT_AUDIO && !DEFAULT_VIDEO) return undefined;
  return {
    enabled,
    allowLiveFfmpeg: ALLOW_LIVE_FFMPEG,
    globalMaxConcurrentCalls: MAX_CALLS,
    audio: DEFAULT_AUDIO ? { source: DEFAULT_AUDIO } : undefined,
    video: DEFAULT_VIDEO
      ? {
          source: DEFAULT_VIDEO,
          width: VIDEO_WIDTH,
          height: VIDEO_HEIGHT,
          fps: VIDEO_FPS,
          audioSource: DEFAULT_AUDIO || undefined,
        }
      : undefined,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      const m = pool.metrics();
      const healthy = m.memory.level !== 'hard';
      sendJson(res, healthy ? 200 : 503, {
        ok: healthy,
        name: VIRU_NAME,
        version: VIRU_VERSION,
        bots: m.bots.total,
        maxBots: m.bots.max,
        rssMB: m.memory.rssMB,
        level: m.memory.level,
      });
      return;
    }

    if (!isAuthorized(req)) {
      sendJson(res, 401, { error: 'Unauthorized (set VIRU_API_KEY and send x-api-key header)' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/stats') {
      sendJson(res, 200, pool.metrics());
      return;
    }

    if (req.method === 'GET' && url.pathname === '/bots') {
      sendJson(res, 200, { bots: pool.listBots() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/bots') {
      const body = await readJsonBody(req);
      const botId = String(body.botId ?? '').trim();
      if (!botId) {
        sendJson(res, 400, { error: 'botId is required' });
        return;
      }
      const auth = await createAuthForSession(botId);
      const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : undefined;
      const autoAnswerEnabled = Boolean(body.autoAnswer);
      const browserLabel = typeof body.deviceName === 'string' ? body.deviceName : VIRU_NAME;
      await pool.addBot({
        botId,
        auth,
        phoneNumber,
        browser: ViruBrowsers.android(browserLabel),
        autoAnswer: buildDefaultAutoAnswer(autoAnswerEnabled),
      });
      sendJson(res, 201, { ok: true, botId });
      return;
    }

    const botActionMatch = /^\/bots\/([^/]+)\/(pause|resume|restart|delete)$/.exec(url.pathname);
    if (req.method === 'POST' && botActionMatch) {
      const botId = decodeURIComponent(botActionMatch[1]);
      const action = botActionMatch[2];
      if (action === 'pause') {
        sendJson(res, 200, { ok: await pool.pauseBot(botId) });
      } else if (action === 'resume') {
        sendJson(res, 200, { ok: Boolean(await pool.resumeBot(botId)) });
      } else if (action === 'restart') {
        sendJson(res, 200, { ok: Boolean(await pool.restartBot(botId)) });
      } else {
        const clear = url.searchParams.get('clear') === 'true';
        sendJson(res, 200, { ok: await pool.removeBot(botId, clear) });
      }
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

async function main(): Promise<void> {
  await initStorage();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`${VIRU_NAME} v${VIRU_VERSION} by ${VIRU_AUTHOR} listening on :${PORT} (max ${MAX_BOTS} bots, ${MEMORY_LIMIT_MB}MB limit)`);
  });
}

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close();
  await pool.shutdown();
  await closeSharedDb?.().catch(() => {});
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

void main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
