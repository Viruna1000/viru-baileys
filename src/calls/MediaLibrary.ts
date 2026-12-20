import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';

export interface ViruAudioMedia {
  /** Path to `.pcm` (pre-encoded s16le mono 16kHz = zero FFmpeg!), `.mp3`, `.wav`, `.ogg`, or URL. */
  source: string;
  /** Force mode; if omitted, `.pcm` / `.s16le` auto-selects `raw` (zero FFmpeg). */
  mode?: 'raw' | 'arbitrary';
  /** Optional linear volume gain (1.0 = original). */
  volume?: number;
}

export interface ViruVideoMedia {
  /** Path to `.h264` / `.264` (pre-encoded Constrained Baseline Annex-B = zero FFmpeg!) or `.mp4`. */
  source: string;
  /** Even positive integer width (e.g. 640). */
  width: number;
  /** Even positive integer height (e.g. 360). */
  height: number;
  /** Frames per second (default: 15). */
  fps?: number;
  /** Force mode; if omitted, `.h264` / `.264` / `.annexb` auto-selects `h264` (zero FFmpeg). */
  mode?: 'h264' | 'arbitrary';
  /** Optional paired audio source (`.pcm` or `.mp4`/`.mp3`) played simultaneously on video calls. */
  audioSource?: string;
  audioMode?: 'raw' | 'arbitrary';
  /** Optional target bitrate in bps when transcoding with FFmpeg. */
  bitrate?: number;
}

const RAW_AUDIO_EXTS = new Set(['.pcm', '.s16le', '.raw']);
const RAW_VIDEO_EXTS = new Set(['.h264', '.264', '.annexb']);

export function detectAudioMode(source: string, explicit?: 'raw' | 'arbitrary'): 'raw' | 'arbitrary' {
  if (explicit) return explicit;
  return RAW_AUDIO_EXTS.has(path.extname(source).toLowerCase()) ? 'raw' : 'arbitrary';
}

export function detectVideoMode(source: string, explicit?: 'h264' | 'arbitrary'): 'h264' | 'arbitrary' {
  if (explicit) return explicit;
  return RAW_VIDEO_EXTS.has(path.extname(source).toLowerCase()) ? 'h264' : 'arbitrary';
}

export function validateEvenDimensions(width: number, height: number): void {
  if (!Number.isInteger(width) || width <= 0 || width % 2 !== 0) {
    throw new RangeError(`Video width must be a positive even integer, got ${width}`);
  }
  if (!Number.isInteger(height) || height <= 0 || height % 2 !== 0) {
    throw new RangeError(`Video height must be a positive even integer, got ${height}`);
  }
}

export function isUrl(source: string): boolean {
  return /^https?:\/\//i.test(source);
}

/**
 * Creates a low-memory read stream (16KB chunks) for pre-encoded files so 50 bots
 * never buffer entire audio/video clips into Heroku's 512MB RAM.
 */
export function openLowMemFileStream(filePath: string, highWaterMark = 16 * 1024): Readable {
  return fs.createReadStream(filePath, { highWaterMark });
}

export class PlaylistPicker<T> {
  private index = 0;

  constructor(
    private readonly items: readonly T[],
    private readonly mode: 'sequential' | 'random' = 'sequential'
  ) {}

  get length(): number {
    return this.items.length;
  }

  next(): T | undefined {
    if (this.items.length === 0) return undefined;
    if (this.items.length === 1) return this.items[0];
    if (this.mode === 'random') {
      return this.items[Math.floor(Math.random() * this.items.length)];
    }
    const item = this.items[this.index % this.items.length];
    this.index = (this.index + 1) % this.items.length;
    return item;
  }
}
