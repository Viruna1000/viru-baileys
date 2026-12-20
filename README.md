# VIRU Baileys (`VIRU DEV`)

Complete multi-tenant WhatsApp SDK & Heroku 512 MB runner built on `baileys@^7.2.4` and `baileys-voip@^0.1.2`.

> Built to run up to **50 bots in one Heroku 512 MB RAM dyno** with native **Voice & Video Call Auto-Answer**, interactive menus, carousels, AI rich responses, albums, payments, MongoDB/Postgres/SQLite auth, O(1) command routing, and built-in security auditing.

## Documentation Index

| Guide | What it covers |
| --- | --- |
| [01 — Getting Started & Auth](docs/01-GETTING-STARTED.md) | Requirements, install, QR & pairing code, linked-device labels, MongoDB / Postgres / SQLite / Multi-File / Memory auth |
| [02 — Voice & Video Calls (VoIP)](docs/02-CALLS-VOIP.md) | Incoming auto-answer (voice + video), zero-FFmpeg `.pcm`/`.h264` pre-encoding, playlists, cooldowns, allow/block lists, outgoing calls, group calls, call links |
| [03 — Messages, UI, AI Rich & Payments](docs/03-MESSAGES-AND-UI.md) | Reply buttons, lists, native flow CTAs, carousels, templates, reply reader, AI rich responses (code/table/LaTeX), albums, sticker packs, Lottie, PTT/PTV, payments, events, scheduled calls, status & newsletter helpers |
| [04 — 50-Bot Pool, Commands, Security & Heroku](docs/04-POOL-HEROKU-50BOTS.md) | `BotPool`, `SharedCaches`, `MemoryGuard`, O(1) `CommandRouter`, `RateLimiter`, `security-audit.mjs`, Heroku Eco/Basic 512 MB deploy, and full HTTP REST API |

---

## Requirements

- **Node.js** `>= 20` (Node `22.16+` or `24` also enables zero-dependency built-in `node:sqlite`)
- **FFmpeg** (with `libx264`) — needed offline for `npm run preencode` (recommended) or live video transcoding
- **`node-datachannel`** (optional dependency, auto-installed when running normal `npm install` — required for live VoIP calls)

## Quick Start

```bash
npm install
npm run build
npm test
npm run bench:50
npm run audit:deps
```

### Minimal Single Bot (Pairing Code + Voice & Video Auto-Answer)

```ts
import {
  createMemoryAuth,
  createViruSocket,
  ViruBrowsers,
} from 'viru-baileys';

const auth = createMemoryAuth('my-bot-1');

const bot = await createViruSocket({
  botId: 'my-bot-1',
  auth,
  browser: ViruBrowsers.android('VIRU Baileys'),
  phoneNumber: '94771234567', // optional: triggers pairing code instead of scanning QR
  autoAnswer: {
    enabled: true,
    allowLiveFfmpeg: false, // zero-FFmpeg mode (recommended on Heroku 512 MB)
    audio: { source: './media/welcome.pcm' },
    video: {
      source: './media/welcome.h264',
      width: 640,
      height: 360,
      fps: 15,
      audioSource: './media/welcome.pcm',
    },
    callerCooldownMs: 10 * 60_000,
    maxDurationMs: 60_000,
    groupPolicy: 'reject',
  },
  onStatus: (status, extra) => {
    if (extra?.qr) console.log('Scan QR:', extra.qr);
    if (extra?.pairingCode) console.log('Pairing Code:', extra.pairingCode);
    console.log(`[${status}]`, extra?.error ?? '');
  },
  onMessage: async ({ sock, msg }) => {
    const jid = msg.key.remoteJid;
    const text = msg.message?.conversation;
    if (jid && text === 'hi') {
      await sock.sendMessage(jid, { text: 'Hello from VIRU Baileys!' }, { quoted: msg });
    }
  },
});
```

## CLI Scripts

| Command | Purpose |
| --- | --- |
| `npm run build` | Compiles TypeScript (`src/` excluding tests) to `dist/` |
| `npm start` | Starts Heroku multi-bot server with 512 MB RAM V8 flags |
| `npm test` | Runs unit test suite (`node --test`) |
| `npm run bench:50` | Benchmarks 50 mock bots + 500 command dispatches RSS/heap |
| `npm run preencode -- input.mp4 ./media/welcome` | Converts audio/video to zero-FFmpeg `.pcm` + `.h264` |
| `npm run audit:deps` | Static security scan on `baileys` & `baileys-voip` |

## Feature Matrix

- **Connection & Sessions:** QR login, pairing code login, custom linked-device label (`ViruBrowsers`), auto-reconnect with exponential backoff & jitter, Memory / Multi-File / SQLite (`node:sqlite` or `better-sqlite3`) / MongoDB / Postgres auth stores.
- **Calls (VoIP):** Incoming 1:1 voice & video auto-answer, simultaneous audio + video streaming, playlists, caller cooldown, allow/block lists, group call policy, busy & after-call messages, outgoing 1:1 calls, group calls, call links.
- **Rich Messaging:** Reply buttons, lists, native flow CTAs, carousels, hydrated templates, `getInteractiveResponse`, AI rich responses (markdown, syntax-highlighted code blocks, tables, LaTeX, AI flag), grouped photo/video albums, sticker packs (up to 60), Lottie stickers, PTT voice notes, PTV video notes, view-once, `externalAdReply`.
- **Commerce & Modern Types:** Payment invites (`FBPAY`, `NOVI`, `UPI`, `PIX`), orders, payment requests, invoices, polls, events, scheduled calls create/edit, group status, status helpers, opt-in newsletter invites, comments, vCard contacts, pin/keep messages.
- **Scale & Security:** Single-process `BotPool` (up to 50 bots), shared bounded `SharedCaches` LRU, `MemoryGuard`, `ConcurrencyLimiter`, O(1) `CommandRouter`, sliding-window `RateLimiter`, static `scanDirectory` security scanner.

## Heroku 512 MB Reality Check

- **50 idle / messaging bots in one 512 MB dyno:** Supported by design (one Node.js process, shared LRU caches, silent logger, `syncFullHistory: false`, DB-backed auth, `--max-old-space-size=384 --optimize-for-size --expose-gc`).
- **Simultaneous VoIP calls:** Keep `VIRU_MAX_GLOBAL_CALLS=2` (or `3`) with pre-encoded `.pcm`/`.h264` and `VIRU_ALLOW_LIVE_FFMPEG=false`. Running 50 simultaneous active video calls on a single 512 MB dyno is not physically possible due to WebRTC/SRTP memory and CPU limits.

## Author & Credits

- **VIRU Baileys** — Created & maintained by **VIRU DEV**
- Upstream open-source dependencies & references are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) (MIT / ISC licenses).

## Disclaimer

Uses unofficial WhatsApp Web libraries (`baileys` & `baileys-voip`). Always test on a secondary number to reduce account-ban risk.
