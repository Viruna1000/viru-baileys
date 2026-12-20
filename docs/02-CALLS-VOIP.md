# 02 — Voice & Video Calls (VoIP Auto-Answer)

VIRU Baileys wraps the official `baileys-voip` package (`whatsapp-rust` WASM). The WASM engine loads **once as a process-wide singleton**, so all 50 bots share one calling engine in RAM — and it is **lazy-loaded** (0 MB cost if no bot enables calling).

---

## 1. Pre-Encode Audio & Video (Zero-FFmpeg Mode — Recommended for Heroku 512 MB)

Live FFmpeg `libx264` encoding uses **80–250+ MB RAM per call**. Pre-encoding once offline lets calls stream directly from disk with **16 KB read buffers** and **zero FFmpeg processes**.

```bash
# Convert MP4 -> ./media/welcome.pcm (s16le mono 16kHz) + ./media/welcome.h264 (Annex-B Baseline)
npm run preencode -- ./input.mp4 ./media/welcome --width 640 --height 360 --fps 15 --bitrate 450k

# Audio only (MP3/WAV/OGG -> .pcm)
npm run preencode -- ./voice.mp3 ./media/greeting --audio-only

# Video only (MP4 -> .h264)
npm run preencode -- ./clip.mp4 ./media/promo --video-only --width 640 --height 360 --fps 15
```

> `width` and `height` **must** be positive even integers (e.g. `640x360`, `480x270`, `320x240`).

---

## 2. Auto-Answer Config Reference

```ts
const bot = await createViruSocket({
  botId: 'bot-1',
  auth,
  autoAnswer: {
    enabled: true,

    // Voice calls (single item or array playlist)
    audio: [
      { source: './media/welcome.pcm', volume: 1.0 },
      { source: './media/info.pcm' },
    ],

    // Video calls (video + paired simultaneous audio)
    video: {
      source: './media/welcome.h264',
      width: 640,
      height: 360,
      fps: 15,
      audioSource: './media/welcome.pcm',
    },

    playlistMode: 'sequential',      // 'sequential' | 'random'
    groupPolicy: 'reject',           // 'reject' | 'ignore' | 'answer'
    maxConcurrentCalls: 1,           // per bot
    globalMaxConcurrentCalls: 2,     // shared across ALL 50 bots
    minDelayMs: 1_500,               // natural answer delay
    maxDelayMs: 3_000,
    callerCooldownMs: 10 * 60_000,   // 10 min cooldown per caller
    maxDurationMs: 60_000,           // force hang-up after 60s
    connectTimeoutMs: 30_000,        // hang-up if never reaches Active
    hangupOnEnd: true,               // hang-up when clip finishes
    allowLiveFfmpeg: false,          // enforce zero-FFmpeg .pcm/.h264 mode

    // Optional caller filters
    allowList: [],                   // when non-empty, only listed numbers are answered
    blockList: ['94770000000'],

    // Optional chat messages
    busyMessage: { text: 'Sorry, busy right now. Please message me!' },
    afterCallMessage: { text: 'Thanks for calling!' },
  },
});
```

### Runtime Control & Stats

```ts
// Turn auto-answer on/off dynamically
bot.calls?.setEnabled(false);

// Swap media or cooldown at runtime
bot.calls?.updateConfig({
  audio: { source: './media/night-mode.pcm' },
  callerCooldownMs: 5 * 60_000,
});

// Read counters
console.log(bot.calls?.stats());
// { botId, enabled, activeBotCalls, globalActiveCalls, answeredTotal, rejectedTotal, failedTotal }

// Listen to events
bot.calls?.on('incoming', (offer) => console.log('Ringing:', offer.id, offer.isVideo));
bot.calls?.on('answered', (info) => console.log('Answered:', info));
bot.calls?.on('rejected', (info) => console.log('Rejected:', info.reason));
bot.calls?.on('missed', (callId, reason) => console.log('Missed:', callId, reason));
bot.calls?.on('error', (err) => console.error('VoIP error:', err));
```

---

## 3. Lazy-Enable Calling & Outgoing Calls / Group Calls / Call Links

If a bot started without `autoAnswer.enabled: true`, attach calling on demand:

```ts
const calls = await bot.viru.enableCalls({ enabled: true });

// Outgoing 1:1 voice or video call
const outCall = await calls.place('94771234567@s.whatsapp.net', { video: true, fps: 15 });

// Group call (group JID or list of user JIDs)
await calls.placeGroupCall('120363000000000000@g.us', { video: false });

// Create / preview / join call links
const link = await calls.createCallLink('video');
const preview = await calls.previewCallLink(link.url, 'video');
await calls.joinCallLink(link.url);
```

## 4. Using Live FFmpeg (Local PC / Bigger VPS)

If you have enough RAM and FFmpeg installed on `PATH` (or `FFMPEG_PATH`), set `allowLiveFfmpeg: true` and pass `.mp3`, `.wav`, `.ogg`, `.mp4`, or direct HTTP URLs — `MediaLibrary` automatically switches to `StreamType.Arbitrary` / `VideoStreamType.Arbitrary`.

## 5. Custom Persistent Cooldown Store

Pass `cooldownStore` to persist caller cooldowns across Heroku restarts:

```ts
autoAnswer: {
  enabled: true,
  cooldownStore: {
    async has(key) { /* check Redis / MongoDB */ return false; },
    async set(key, ttlMs) { /* store with TTL */ },
  },
}
```
