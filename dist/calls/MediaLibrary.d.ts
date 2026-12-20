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
export declare function detectAudioMode(source: string, explicit?: 'raw' | 'arbitrary'): 'raw' | 'arbitrary';
export declare function detectVideoMode(source: string, explicit?: 'h264' | 'arbitrary'): 'h264' | 'arbitrary';
export declare function validateEvenDimensions(width: number, height: number): void;
export declare function isUrl(source: string): boolean;
/**
 * Creates a low-memory read stream (16KB chunks) for pre-encoded files so 50 bots
 * never buffer entire audio/video clips into Heroku's 512MB RAM.
 */
export declare function openLowMemFileStream(filePath: string, highWaterMark?: number): Readable;
export declare class PlaylistPicker<T> {
    private readonly items;
    private readonly mode;
    private index;
    constructor(items: readonly T[], mode?: 'sequential' | 'random');
    get length(): number;
    next(): T | undefined;
}
