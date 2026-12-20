# 04 — 50-Bot Pool, Command Engine, Security & Heroku Deploy

## 1. Running 50 Bots in One Process (`BotPool`)

`BotPool` shares across all 50 bots:
- One Node.js event loop & module graph
- One bounded `SharedCaches` LRU pool (`retry`, `groupMetadata`, `userDevices`, `cooldowns`)
- One staggered `ConcurrencyLimiter` connect queue (`maxConcurrentConnects: 5`)
- One global VoIP call semaphore (`globalMaxConcurrentCalls: 2`)
- One shared O(1) `CommandRouter`
- One `MemoryGuard` (soft cache trim at `380 MB`, hard call throttle & GC at `440 MB`)

```ts
import { BotPool, CommandRouter, createMongoAuth } from 'viru-baileys';

const router = new CommandRouter({
  prefixes: ['.', '!', '/'],
  owners: ['94771234567'],
});

router.register({
  name: 'ping',
  aliases: ['alive'],
  category: 'System',
  description: 'Reply with pool metrics',
  cooldownMs: 3_000,
  execute: async (ctx) => {
    const m = pool.metrics();
    await ctx.reply(`Pong! Bots: ${m.bots.total} | RSS: ${m.memory.rssMB} MB`);
  },
});

const pool = new BotPool({
  maxBots: 50,
  maxConcurrentConnects: 5,
  globalMaxConcurrentCalls: 2,
  memoryLimitMB: 512,
  softMemoryLimitMB: 380,
  hardMemoryLimitMB: 440,
  commandRouter: router,
});

// Add a bot (or use pool.addBotsBatch([...]) for all 50)
await pool.addBot({
  botId: 'bot-01',
  auth: await createMongoAuth({ collection, sessionId: 'bot-01' }),
  phoneNumber: '94771234567',
  autoAnswer: {
    enabled: true,
    allowLiveFfmpeg: false,
    audio: { source: './media/welcome.pcm' },
  },
});

// Lifecycle management
await pool.pauseBot('bot-01');
await pool.resumeBot('bot-01');
await pool.restartBot('bot-01');
await pool.removeBot('bot-01', false); // pass true to delete stored session
await pool.shutdown();
```

### Command Guards & Per-Bot Toggles

```ts
router.register({
  name: 'ban',
  ownerOnly: false,
  groupOnly: true,
  adminOnly: true,
  cooldownMs: 5_000,
  execute: async (ctx) => {
    await ctx.reply(`Args: ${ctx.args.join(' ')}`);
  },
});

// Disable a command for only one specific bot
router.setBotCommandEnabled('bot-07', 'ban', false);

// Auto-generated help text
console.log(router.buildHelpText('.', 'VIRU Baileys — Menu'));
```

---

## 2. Security Audit Scanner & Anti-Ban Limiter

```bash
# Scan any package or folder for hidden newsletterFollow, hardcoded 120363... JIDs, eval, lifecycle scripts, external URLs
node scripts/security-audit.mjs ./dist ./node_modules/baileys ./node_modules/baileys-voip

# Verbose output (includes info findings like fetch / child_process)
VERBOSE=1 node scripts/security-audit.mjs ./node_modules/baileys
```

Programmatic use:

```ts
import { RateLimiter, scanDirectory } from 'viru-baileys';

const report = scanDirectory('./some-package');
console.log(report.passed, report.summary);

const limiter = new RateLimiter({ maxPerWindow: 20, windowMs: 60_000, minJitterMs: 300, maxJitterMs: 900 });
if (limiter.check('user-jid').allowed) {
  await limiter.waitJitter();
}
```

---

## 3. Heroku Deploy (512 MB Eco / Basic Dyno)

Included files:
- `Procfile` → `web: node --max-old-space-size=384 --optimize-for-size --expose-gc dist/server.js`
- `app.json` → Heroku buildpacks (FFmpeg + Node.js) and env var manifest
- `Dockerfile` → Alternative Container Stack deploy (`node:22-bookworm-slim` + `ffmpeg`)
- `.env.example` → Full environment variable template

### Deploy Steps

```bash
git init
git add .
git commit -m "VIRU Baileys initial deploy"
heroku create my-viru-bots
heroku buildpacks:add --index 1 https://github.com/jonathanong/heroku-buildpack-ffmpeg-latest.git
heroku buildpacks:add --index 2 heroku/nodejs

heroku config:set \
  VIRU_API_KEY="YOUR_LONG_RANDOM_SECRET" \
  VIRU_AUTH_MODE="mongo" \
  MONGODB_URI="mongodb+srv://..." \
  VIRU_MAX_BOTS="50" \
  VIRU_MAX_GLOBAL_CALLS="2" \
  VIRU_ALLOW_LIVE_FFMPEG="false" \
  VIRU_CALL_AUDIO="./media/welcome.pcm" \
  VIRU_CALL_VIDEO="./media/welcome.h264"

git push heroku main
```

*(Ensure you run `npm run build` or add a `postbuild`/`build` hook so `dist/` is built on Heroku before `Procfile` starts.)*

---

## 4. Built-in Server REST API (`src/server.ts`)

All endpoints except `/health` require header: `x-api-key: <VIRU_API_KEY>`.

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /health` | None | Returns `200` (`503` under hard memory pressure) with RSS & bot count |
| `GET /stats` | API Key | Full JSON metrics (`bots`, `calls`, `caches`, `memory`, `perBotRssMB`, `uptimeSec`) |
| `GET /bots` | API Key | List all bots with status, QR, pairing code, call counters |
| `POST /bots` | API Key | Body: `{ "botId": "bot-01", "phoneNumber": "94771234567", "autoAnswer": true, "deviceName": "VIRU Baileys" }` |
| `POST /bots/:id/pause` | API Key | Pause bot & free socket memory |
| `POST /bots/:id/resume` | API Key | Resume paused bot |
| `POST /bots/:id/restart` | API Key | Clean restart of bot |
| `POST /bots/:id/delete?clear=true` | API Key | Remove bot (optional `clear=true` deletes stored auth) |

### Example `curl`

```bash
curl -X POST https://my-viru-bots.herokuapp.com/bots \
  -H "content-type: application/json" \
  -H "x-api-key: YOUR_SECRET" \
  -d '{"botId":"bot-01","phoneNumber":"94771234567","autoAnswer":true,"deviceName":"VIRU Baileys"}'

curl https://my-viru-bots.herokuapp.com/stats -H "x-api-key: YOUR_SECRET"
```

---

## 5. Run the 50-Bot Memory Benchmark

```bash
npm run bench:50
```

Reports baseline RSS, 50-bot + 500 command dispatches RSS, heap, external/ArrayBuffers, per-bot MB, and cache counts under Heroku's exact V8 flags (`--max-old-space-size=384 --optimize-for-size --expose-gc`).
