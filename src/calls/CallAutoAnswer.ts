import { EventEmitter } from 'node:events';
import type { AnyMessageContent, WASocket } from 'baileys';
import { LRUCache } from 'lru-cache';
import { ConcurrencyLimiter } from '../pool/ConcurrencyLimiter.js';
import type { MemoryGuard } from '../pool/MemoryGuard.js';
import { randomBetween, sleep } from '../security/RateLimiter.js';
import {
  detectAudioMode,
  detectVideoMode,
  isUrl,
  openLowMemFileStream,
  PlaylistPicker,
  validateEvenDimensions,
  type ViruAudioMedia,
  type ViruVideoMedia,
} from './MediaLibrary.js';

type BaileysVoipModule = typeof import('baileys-voip');
type CallManagerInstance = import('baileys-voip').CallManager;
type IncomingCallInstance = import('baileys-voip').IncomingCall;
type ActiveCallInstance = import('baileys-voip').Call;

export interface CooldownStore {
  has(key: string): boolean | Promise<boolean>;
  set(key: string, ttlMs: number): void | Promise<void>;
}

export interface AutoAnswerConfig {
  /** Enable automatic call answering for this bot (default: false). */
  enabled?: boolean;
  /** Audio clip(s) played on voice calls (and fallback for video calls without videoMedia). */
  audio?: ViruAudioMedia | ViruAudioMedia[];
  /** Video clip(s) played on video calls. */
  video?: ViruVideoMedia | ViruVideoMedia[];
  /** Sequential or random playlist selection when multiple clips are configured. */
  playlistMode?: 'sequential' | 'random';
  /** Policy for group calls / invitations (default: 'reject'). */
  groupPolicy?: 'reject' | 'ignore' | 'answer';
  /** Max concurrent answered calls for THIS bot (default: 1). */
  maxConcurrentCalls?: number;
  /** Global max concurrent calls across ALL 50 bots sharing the dyno (default: 2). */
  globalMaxConcurrentCalls?: number;
  /** Delay before answering so it feels natural (ms). */
  minDelayMs?: number;
  maxDelayMs?: number;
  /** Per-caller cooldown in ms (default: 10 minutes). */
  callerCooldownMs?: number;
  /** Maximum active call duration before automatic hang-up (default: 60s). */
  maxDurationMs?: number;
  /** Timeout waiting for CallStatus.Active after accept (default: 30s). */
  connectTimeoutMs?: number;
  /** Auto hang-up once audio/video playback finishes (default: true). */
  hangupOnEnd?: boolean;
  /** Allow FFmpeg transcoding for non-raw files (default: true; set false on tight 512MB dynos to enforce pre-encoded .pcm/.h264). */
  allowLiveFfmpeg?: boolean;
  /** Optional allowlist of caller phone digits / JIDs (when non-empty, only listed callers are answered). */
  allowList?: string[];
  /** Optional blocklist of caller phone digits / JIDs. */
  blockList?: string[];
  /** Optional message sent to the caller when a call is rejected/throttled/cooldown-skipped. */
  busyMessage?: AnyMessageContent;
  /** Optional message sent after the auto-answered call completes. */
  afterCallMessage?: AnyMessageContent;
  /** Optional external/persistent cooldown store (falls back to shared bounded LRU). */
  cooldownStore?: CooldownStore;
}

export interface CallAttachmentOptions extends AutoAnswerConfig {
  botId: string;
  /** Shared global semaphore across all 50 bots. */
  globalCallLimiter?: ConcurrencyLimiter;
  /** Shared global cooldown LRU across all 50 bots. */
  sharedCooldowns?: LRUCache<string, { expiresAt: number }>;
  /** Optional memory guard: auto-rejects new calls while dyno RSS is in 'hard' pressure. */
  memoryGuard?: MemoryGuard;
}

export interface CallStatsSnapshot {
  botId: string;
  enabled: boolean;
  activeBotCalls: number;
  globalActiveCalls: number;
  answeredTotal: number;
  rejectedTotal: number;
  failedTotal: number;
}

let cachedVoipModule: Promise<BaileysVoipModule> | null = null;

/** Lazy-loads `baileys-voip` once across the entire process (0MB overhead when calling is unused). */
export function loadBaileysVoip(): Promise<BaileysVoipModule> {
  if (!cachedVoipModule) {
    cachedVoipModule = import('baileys-voip').catch((err) => {
      cachedVoipModule = null;
      throw err;
    });
  }
  return cachedVoipModule;
}

function normalizeCallerId(jid: string): string {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '') || jid.toLowerCase();
}

function isListed(list: string[] | undefined, offer: IncomingCallInstance): boolean {
  if (!list || list.length === 0) return false;
  const candidates = new Set([
    offer.caller.toLowerCase(),
    offer.from.toLowerCase(),
    normalizeCallerId(offer.caller),
    ...(offer.callerPn ? [offer.callerPn.toLowerCase(), normalizeCallerId(offer.callerPn)] : []),
  ]);
  return list.some((entry) => {
    const clean = entry.trim().toLowerCase();
    const digits = normalizeCallerId(clean);
    return candidates.has(clean) || (digits.length > 0 && candidates.has(digits));
  });
}

/**
 * Full VoIP Auto-Answer Controller for one bot socket.
 *
 * Uses official `baileys-voip` (singleton `whatsapp-rust` WASM shared across all 50 bots).
 * Supports zero-FFmpeg streaming via pre-encoded `.pcm` (s16le mono 16kHz) and
 * `.h264` (Constrained Baseline Annex-B) files, keeping Heroku 512MB RSS safe.
 */
export class ViruCallController extends EventEmitter {
  public readonly botId: string;
  private readonly sock: WASocket;
  private readonly globalLimiter: ConcurrencyLimiter;
  private readonly botLimiter: ConcurrencyLimiter;
  private readonly memoryGuard?: MemoryGuard;
  private readonly sharedCooldowns: LRUCache<string, { expiresAt: number }>;

  private config: AutoAnswerConfig;
  private audioPicker: PlaylistPicker<ViruAudioMedia>;
  private videoPicker: PlaylistPicker<ViruVideoMedia>;
  private voip?: BaileysVoipModule;
  private manager?: CallManagerInstance;
  private destroyed = false;
  private answeredTotal = 0;
  private rejectedTotal = 0;
  private failedTotal = 0;

  constructor(sock: WASocket, options: CallAttachmentOptions) {
    super();
    this.sock = sock;
    this.botId = options.botId;
    this.config = {
      enabled: false,
      groupPolicy: 'reject',
      playlistMode: 'sequential',
      maxConcurrentCalls: 1,
      globalMaxConcurrentCalls: 2,
      minDelayMs: 1_500,
      maxDelayMs: 3_000,
      callerCooldownMs: 10 * 60_000,
      maxDurationMs: 60_000,
      connectTimeoutMs: 30_000,
      hangupOnEnd: true,
      allowLiveFfmpeg: true,
      ...options,
    };
    this.globalLimiter =
      options.globalCallLimiter ?? new ConcurrencyLimiter(this.config.globalMaxConcurrentCalls ?? 2, 0);
    this.botLimiter = new ConcurrencyLimiter(this.config.maxConcurrentCalls ?? 1, 0);
    this.memoryGuard = options.memoryGuard;
    this.sharedCooldowns =
      options.sharedCooldowns ?? new LRUCache<string, { expiresAt: number }>({ max: 5_000, ttl: 60 * 60_000 });

    this.audioPicker = new PlaylistPicker(
      Array.isArray(this.config.audio) ? this.config.audio : this.config.audio ? [this.config.audio] : [],
      this.config.playlistMode
    );
    this.videoPicker = new PlaylistPicker(
      Array.isArray(this.config.video) ? this.config.video : this.config.video ? [this.config.video] : [],
      this.config.playlistMode
    );
  }

  async attach(): Promise<CallManagerInstance> {
    if (this.destroyed) throw new Error('ViruCallController is destroyed');
    if (this.manager) return this.manager;

    const voip = await loadBaileysVoip();
    this.voip = voip;
    const manager = voip.createCallManager(this.sock);
    this.manager = manager;

    manager.on('incoming', (offer) => {
      void this.handleIncoming(offer).catch((err) => {
        this.failedTotal += 1;
        this.emit('error', err);
      });
    });
    manager.on('missed', (callId, reason, info) => this.emit('missed', callId, reason, info));
    manager.on('endedElsewhere', (callId, outcome, info) => this.emit('endedElsewhere', callId, outcome, info));
    manager.on('groupCallNotice', (notice) => this.emit('groupCallNotice', notice));
    manager.on('error', (err) => this.emit('error', err));

    return manager;
  }

  updateConfig(patch: Partial<AutoAnswerConfig>): void {
    this.config = { ...this.config, ...patch };
    if ('audio' in patch || 'playlistMode' in patch) {
      this.audioPicker = new PlaylistPicker(
        Array.isArray(this.config.audio) ? this.config.audio : this.config.audio ? [this.config.audio] : [],
        this.config.playlistMode
      );
    }
    if ('video' in patch || 'playlistMode' in patch) {
      this.videoPicker = new PlaylistPicker(
        Array.isArray(this.config.video) ? this.config.video : this.config.video ? [this.config.video] : [],
        this.config.playlistMode
      );
    }
  }

  setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
  }

  stats(): CallStatsSnapshot {
    return {
      botId: this.botId,
      enabled: Boolean(this.config.enabled),
      activeBotCalls: this.botLimiter.active,
      globalActiveCalls: this.globalLimiter.active,
      answeredTotal: this.answeredTotal,
      rejectedTotal: this.rejectedTotal,
      failedTotal: this.failedTotal,
    };
  }

  async place(jid: string, options?: { video?: boolean; fps?: number }): Promise<ActiveCallInstance> {
    const manager = await this.attach();
    return manager.place(jid, options);
  }

  async placeGroupCall(
    targets: string[] | string,
    options?: import('baileys-voip').GroupCallOptions
  ): Promise<ActiveCallInstance> {
    const manager = await this.attach();
    return manager.placeGroupCall(targets, options);
  }

  async joinCallLink(
    link: string,
    options?: import('baileys-voip').JoinCallLinkOptions
  ): Promise<ActiveCallInstance> {
    const manager = await this.attach();
    return manager.joinCallLink(link, options);
  }

  async createCallLink(media?: 'audio' | 'video') {
    const manager = await this.attach();
    return manager.createCallLink(media);
  }

  async previewCallLink(link: string, media?: 'audio' | 'video') {
    const manager = await this.attach();
    return manager.previewCallLink(link, media);
  }

  private async isOnCooldown(callerKey: string): Promise<boolean> {
    if (this.config.cooldownStore) {
      return Boolean(await this.config.cooldownStore.has(callerKey));
    }
    const entry = this.sharedCooldowns.get(callerKey);
    return Boolean(entry && entry.expiresAt > Date.now());
  }

  private async markCooldown(callerKey: string): Promise<void> {
    const ttlMs = this.config.callerCooldownMs ?? 0;
    if (ttlMs <= 0) return;
    if (this.config.cooldownStore) {
      await this.config.cooldownStore.set(callerKey, ttlMs);
      return;
    }
    this.sharedCooldowns.set(callerKey, { expiresAt: Date.now() + ttlMs }, { ttl: ttlMs });
  }

  private async rejectWithOptionalMessage(
    offer: IncomingCallInstance,
    reason: string
  ): Promise<void> {
    this.rejectedTotal += 1;
    this.emit('rejected', { callId: offer.id, caller: offer.caller, reason });
    await offer.reject().catch(() => {});
    if (this.config.busyMessage && !offer.isGroup) {
      const target = offer.callerPn ?? offer.caller;
      await this.sock.sendMessage(target, this.config.busyMessage).catch(() => {});
    }
  }

  private async handleIncoming(offer: IncomingCallInstance): Promise<void> {
    this.emit('incoming', offer);

    if (!this.config.enabled) return;

    if (offer.isGroup) {
      if (this.config.groupPolicy === 'ignore') return;
      if (this.config.groupPolicy === 'reject') {
        await this.rejectWithOptionalMessage(offer, 'group_policy');
        return;
      }
    }

    if (isListed(this.config.blockList, offer)) {
      await this.rejectWithOptionalMessage(offer, 'blocked');
      return;
    }

    if (this.config.allowList && this.config.allowList.length > 0 && !isListed(this.config.allowList, offer)) {
      await this.rejectWithOptionalMessage(offer, 'not_allowlisted');
      return;
    }

    if (this.memoryGuard?.isThrottled) {
      await this.rejectWithOptionalMessage(offer, 'memory_pressure');
      return;
    }

    const callerKey = `${this.botId}:${normalizeCallerId(offer.callerPn ?? offer.caller)}`;
    if (await this.isOnCooldown(callerKey)) {
      await this.rejectWithOptionalMessage(offer, 'cooldown');
      return;
    }

    const releaseGlobal = this.globalLimiter.tryAcquire();
    if (!releaseGlobal) {
      await this.rejectWithOptionalMessage(offer, 'global_capacity');
      return;
    }

    const releaseBot = this.botLimiter.tryAcquire();
    if (!releaseBot) {
      releaseGlobal();
      await this.rejectWithOptionalMessage(offer, 'bot_capacity');
      return;
    }

    try {
      const delayMs = randomBetween(this.config.minDelayMs ?? 1_500, this.config.maxDelayMs ?? 3_000);
      if (delayMs > 0) await sleep(delayMs);

      if (this.destroyed || !this.voip) return;

      const videoMedia = offer.isVideo ? this.videoPicker.next() : undefined;
      const sendVideo = Boolean(offer.isVideo && videoMedia);
      const call = await offer.accept({ video: sendVideo, fps: videoMedia?.fps ?? 15 });

      await this.markCooldown(callerKey);

      try {
        await this.voip.entersState(call, this.voip.CallStatus.Active, this.config.connectTimeoutMs ?? 30_000);
      } catch {
        await call.hangup().catch(() => {});
        this.failedTotal += 1;
        this.emit('failed', { callId: offer.id, reason: 'connect_timeout' });
        return;
      }

      this.answeredTotal += 1;
      this.emit('answered', { callId: call.id, caller: offer.caller, isVideo: sendVideo });

      await this.playMediaOnCall(call, offer, videoMedia);
    } finally {
      releaseBot();
      releaseGlobal();
    }
  }

  private async playMediaOnCall(
    call: ActiveCallInstance,
    offer: IncomingCallInstance,
    videoMedia?: ViruVideoMedia
  ): Promise<void> {
    const voip = this.voip!;
    const audioMedia = this.audioPicker.next();

    let audioDone = true;
    let videoDone = true;
    let finished = false;
    let maxTimer: NodeJS.Timeout | undefined;
    let audioPlayer: import('baileys-voip').AudioPlayer | undefined;
    let videoPlayer: import('baileys-voip').VideoPlayer | undefined;

    await new Promise<void>((resolve) => {
      const finish = async (doHangup: boolean) => {
        if (finished) return;
        finished = true;
        if (maxTimer) clearTimeout(maxTimer);
        audioPlayer?.stop();
        videoPlayer?.stop();
        if (doHangup && call.status !== voip.CallStatus.Ended) {
          await call.hangup().catch(() => {});
        }
        if (this.config.afterCallMessage && !offer.isGroup) {
          const target = offer.callerPn ?? offer.caller;
          await this.sock.sendMessage(target, this.config.afterCallMessage).catch(() => {});
        }
        resolve();
      };

      const checkAllDone = () => {
        if (audioDone && videoDone && this.config.hangupOnEnd !== false) {
          void finish(true);
        }
      };

      call.on('stateChange', (_prev, next) => {
        if (next.status === voip.CallStatus.Ended) void finish(false);
      });

      const maxDuration = this.config.maxDurationMs ?? 60_000;
      if (maxDuration > 0) {
        maxTimer = setTimeout(() => void finish(true), maxDuration);
        maxTimer.unref?.();
      }

      // Attach audio player (voice calls, or video calls with paired audioSource / fallback audio)
      const audioSource = videoMedia?.audioSource ?? audioMedia?.source;
      if (audioSource) {
        const audioMode = detectAudioMode(audioSource, videoMedia?.audioMode ?? audioMedia?.mode);
        if (audioMode === 'arbitrary' && !this.config.allowLiveFfmpeg) {
          this.emit('error', new Error(`Refusing live FFmpeg for ${audioSource}; pre-encode to .pcm first.`));
        } else {
          audioDone = false;
          audioPlayer = voip.createAudioPlayer({ behaviors: { noSubscriber: 'stop' } });
          call.subscribe(audioPlayer);

          const input =
            audioMode === 'raw' && !isUrl(audioSource) ? openLowMemFileStream(audioSource) : audioSource;
          const resource = voip.createAudioResource(input, {
            inputType: audioMode === 'raw' ? voip.StreamType.Raw : voip.StreamType.Arbitrary,
            inlineVolume: audioMedia?.volume !== undefined && audioMedia.volume !== 1,
          });
          if (resource.volume && audioMedia?.volume !== undefined) {
            resource.volume.setVolume(audioMedia.volume);
          }

          audioPlayer.on('stateChange', (_old, next) => {
            if (next.status === voip.AudioPlayerStatus.Idle) {
              audioDone = true;
              checkAllDone();
            }
          });
          audioPlayer.on('error', (err) => {
            this.emit('error', err);
            audioDone = true;
            checkAllDone();
          });
          audioPlayer.play(resource);
        }
      }

      // Attach video player for video calls
      if (videoMedia) {
        validateEvenDimensions(videoMedia.width, videoMedia.height);
        const videoMode = detectVideoMode(videoMedia.source, videoMedia.mode);
        if (videoMode === 'arbitrary' && !this.config.allowLiveFfmpeg) {
          this.emit('error', new Error(`Refusing live FFmpeg for ${videoMedia.source}; pre-encode to .h264 first.`));
        } else {
          videoDone = false;
          videoPlayer = voip.createVideoPlayer({ behaviors: { noSubscriber: 'stop' } });
          call.subscribe(videoPlayer);

          const input =
            videoMode === 'h264' && !isUrl(videoMedia.source)
              ? openLowMemFileStream(videoMedia.source)
              : videoMedia.source;
          const resource = voip.createVideoResource(input, {
            width: videoMedia.width,
            height: videoMedia.height,
            fps: videoMedia.fps ?? 15,
            bitrate: videoMedia.bitrate,
            inputType: videoMode === 'h264' ? voip.VideoStreamType.H264 : voip.VideoStreamType.Arbitrary,
          });

          videoPlayer.on('stateChange', (_old, next) => {
            if (next.status === voip.VideoPlayerStatus.Idle) {
              videoDone = true;
              checkAllDone();
            }
          });
          videoPlayer.on('error', (err) => {
            this.emit('error', err);
            videoDone = true;
            checkAllDone();
          });
          videoPlayer.play(resource);
        }
      }

      if (audioDone && videoDone) {
        void finish(false);
      }
    });
  }

  async destroy(): Promise<void> {
    this.destroyed = true;
    if (this.manager) {
      const m = this.manager;
      this.manager = undefined;
      await m.destroy().catch(() => {});
    }
    this.removeAllListeners();
  }
}
