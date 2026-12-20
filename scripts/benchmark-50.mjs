#!/usr/bin/env node
/**
 * Measures real single-process RSS / Heap overhead for 50 concurrent VIRU Baileys bots
 * inside the 512MB Heroku RAM budget (using lightweight mock sockets to avoid WA network calls).
 */
import { createMemoryAuth } from '../dist/auth/index.js';
import { CommandRouter } from '../dist/commands/index.js';
import { BotPool } from '../dist/pool/index.js';

const BOT_COUNT = Number(process.argv[2] ?? 50);

const router = new CommandRouter({ prefixes: ['.', '!'], owners: ['94770000000'] });
router.register({
  name: 'ping',
  aliases: ['alive'],
  cooldownMs: 2_000,
  execute: async () => {},
});

const pool = new BotPool({
  maxBots: BOT_COUNT,
  maxConcurrentConnects: 5,
  globalMaxConcurrentCalls: 2,
  memoryLimitMB: 512,
  softMemoryLimitMB: 380,
  hardMemoryLimitMB: 440,
  commandRouter: router,
  socketFactory: async (spec, ctx) => {
    const botCaches = ctx.caches.forBot(spec.botId);
    // Simulate realistic per-bot runtime metadata + bounded retry cache footprint.
    botCaches.msgRetryCounterCache.set('msg-1', 1);
    botCaches.userDevicesCache.set('user-1@s.whatsapp.net', [{ device: 0 }]);
    ctx.onStatus('open');
    return {
      botId: spec.botId,
      sock: {
        sendMessage: async () => undefined,
        end: () => {},
      },
      rateLimiter: { clear() {} },
      viru: {},
      destroy: async () => {
        ctx.onStatus('stopped');
      },
    };
  },
});

const before = pool.memoryGuard.sample();
const specs = [];
for (let i = 1; i <= BOT_COUNT; i += 1) {
  const id = `bot-${String(i).padStart(2, '0')}`;
  specs.push({ botId: id, auth: createMemoryAuth(id) });
}

const t0 = performance.now();
const res = await pool.addBotsBatch(specs);
const bootMs = Math.round(performance.now() - t0);

// Simulate 500 command dispatches across all 50 bots.
const fakeSock = { sendMessage: async () => undefined };
for (let i = 0; i < 500; i += 1) {
  const botId = `bot-${String((i % BOT_COUNT) + 1).padStart(2, '0')}`;
  await router.dispatch(botId, fakeSock, {
    key: { remoteJid: `9477000${String(i).padStart(4, '0')}@s.whatsapp.net`, id: `m-${i}`, fromMe: false },
    message: { conversation: '.ping' },
  });
}

pool.memoryGuard.forceGC(true);
const m = pool.metrics();

console.log('\n=== VIRU BAILEYS 50-BOT MEMORY BENCHMARK ===');
console.log(`Started: ${res.started.length}/${BOT_COUNT} bots in ${bootMs}ms (failed: ${res.failed.length})`);
console.log(`Baseline RSS: ${before.rssMB} MB | Heap: ${before.heapUsedMB} MB`);
console.log(`After ${BOT_COUNT} bots + 500 cmd dispatches:`);
console.log(`  RSS:        ${m.memory.rssMB} MB / ${m.memory.limitMB} MB (${m.memory.utilizationPct}%)`);
console.log(`  Heap Used:  ${m.memory.heapUsedMB} MB | Heap Total: ${m.memory.heapTotalMB} MB`);
console.log(`  External:   ${m.memory.externalMB} MB | ArrayBuffers: ${m.memory.arrayBuffersMB} MB`);
console.log(`  Per-bot RSS (incl. runtime): ${m.memory.perBotRssMB} MB`);
console.log(`  Added RSS over baseline:     ${+(m.memory.rssMB - before.rssMB).toFixed(2)} MB total (${+((m.memory.rssMB - before.rssMB) / BOT_COUNT).toFixed(3)} MB/bot pool overhead)`);
console.log(`  Shared cache entries: retry=${m.caches.retry}, groups=${m.caches.groups}, devices=${m.caches.devices}`);
console.log(`  MemoryGuard level: ${m.memory.level.toUpperCase()}`);
console.log('\nNote: Real WhatsApp WebSocket + Signal crypto buffers add ~2.5-5 MB per idle bot (~150-300 MB total for 50 bots).');
console.log('Keep VIRU_MAX_GLOBAL_CALLS=2 and VIRU_ALLOW_LIVE_FFMPEG=false with pre-encoded .pcm/.h264 on 512MB dynos.');

await pool.shutdown();
