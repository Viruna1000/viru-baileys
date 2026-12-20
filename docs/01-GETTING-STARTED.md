# 01 — Getting Started & Auth Adapters

## 1. Install

```bash
npm install
npm run build
```

For live VoIP calls, make sure `npm install` runs normally (without `--ignore-scripts`) or deploy with the included `Dockerfile` so the optional native dependency `node-datachannel` is available.

### Optional Database Peer Dependencies

Install **only** the backend you use:

```bash
npm install mongodb          # for MongoDB Atlas (recommended for Heroku)
npm install pg               # for Heroku Postgres
npm install better-sqlite3   # optional; Node 22.16+/24 has built-in node:sqlite
```

---

## 2. Linked Device Name (`ViruBrowsers`)

The label shown under **WhatsApp → Linked Devices** is just the `browser` tuple `[deviceName, platform, version]`:

```ts
import { ViruBrowsers } from 'viru-baileys';

ViruBrowsers.android('VIRU Baileys');         // ['VIRU Baileys', 'Android', '1.0.0']
ViruBrowsers.ubuntu('VIRU-MD', '2.0.0');      // ['VIRU-MD', 'Ubuntu', '2.0.0']
ViruBrowsers.macOS('VIRU Baileys');           // ['VIRU Baileys', 'Mac OS', '1.0.0']
ViruBrowsers.windows('VIRU Baileys');         // ['VIRU Baileys', 'Windows', '1.0.0']
ViruBrowsers.custom('DILA', 'Android', '12'); // custom tuple
```

> This does **not** install or emulate Android OS — it only sets the client platform label.

---

## 3. Auth Adapters (All 5 Backends)

Never rely on `createMultiFileAuth` on Heroku because dyno filesystems reset on every restart. Use **MongoDB** or **Postgres** in production, sharing **one** database client/pool across all 50 bots.

### Memory (tests / benchmarks only)

```ts
import { createMemoryAuth } from 'viru-baileys';

const auth = createMemoryAuth('bot-1', { maxKeys: 512 });
```

### Multi-File (local development)

```ts
import { createMultiFileAuth } from 'viru-baileys';

const auth = await createMultiFileAuth('./sessions/bot-1', 'bot-1');
```

### SQLite (single `.db` file; supports built-in `node:sqlite`)

```ts
import { createSqliteAuth } from 'viru-baileys';

const auth = await createSqliteAuth('bot-1', {
  filename: './sessions/bot-1.db',
  driver: 'node:sqlite', // omit to auto-pick better-sqlite3 then node:sqlite
});
```

### MongoDB (Heroku production — 1 shared `MongoClient` for 50 bots)

```ts
import { MongoClient } from 'mongodb';
import { createMongoAuth } from 'viru-baileys';

const client = new MongoClient(process.env.MONGODB_URI!, { maxPoolSize: 5 });
await client.connect();
const collection = client.db('viru_bots').collection('viru_wa_auth');

const auth = await createMongoAuth({
  collection,
  sessionId: 'bot-1',
  flushDebounceMs: 250, // batches rapid key updates into one bulkWrite
  maxKeyCache: 256,     // bounded per-bot LRU cache
});
```

### Postgres (Heroku Postgres — 1 shared `Pool` for 50 bots)

```ts
import pg from 'pg';
import { createPostgresAuth } from 'viru-baileys';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  ssl: { rejectUnauthorized: false },
});

const auth = await createPostgresAuth({
  pool,
  sessionId: 'bot-1',
  tableName: 'viru_wa_auth', // auto-created by default
  flushDebounceMs: 250,
  maxKeyCache: 256,
});
```

---

## 4. `createViruSocket` Options Reference

| Option | Default | Description |
| --- | --- | --- |
| `botId` | *(required)* | Unique ID for this bot session |
| `auth` | *(required)* | Any `ViruAuthAdapter` above |
| `browser` | `ViruBrowsers.android()` | Linked-device label |
| `phoneNumber` | `undefined` | Digits (e.g. `'94771234567'`) to request a pairing code |
| `version` | auto-fetch | Pin WA Web tuple `[2, 3000, ...]` or `false` to skip remote fetch |
| `autoReconnect` | `true` | Exponential backoff + jitter reconnect (stops on `loggedOut`) |
| `maxReconnectDelayMs` | `60000` | Max backoff delay |
| `enableCalling` | `false` | Lazy-load VoIP immediately even before enabling `autoAnswer` |
| `autoAnswer` | `undefined` | Auto-answer voice/video config (see [02-CALLS-VOIP.md](02-CALLS-VOIP.md)) |
| `commandRouter` | `undefined` | Shared `CommandRouter` instance |
| `ignoreBroadcasts` | `false` | Skip `status@broadcast` to save RAM/CPU |
| `ignoreNewsletters` | `false` | Skip `@newsletter` traffic to save RAM/CPU |
| `rateLimit` | `25 / 60s` | Per-JID anti-ban rate limiter used by `bot.viru.sendSafe()` |
| `baileysConfig` | `{}` | Raw overrides passed directly to `makeWASocket()` |

Always call `await bot.destroy()` when shutting down a socket cleanly.
