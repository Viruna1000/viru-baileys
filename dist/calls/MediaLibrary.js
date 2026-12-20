import fs from 'node:fs';
import path from 'node:path';
const RAW_AUDIO_EXTS = new Set(['.pcm', '.s16le', '.raw']);
const RAW_VIDEO_EXTS = new Set(['.h264', '.264', '.annexb']);
export function detectAudioMode(source, explicit) {
    if (explicit)
        return explicit;
    return RAW_AUDIO_EXTS.has(path.extname(source).toLowerCase()) ? 'raw' : 'arbitrary';
}
export function detectVideoMode(source, explicit) {
    if (explicit)
        return explicit;
    return RAW_VIDEO_EXTS.has(path.extname(source).toLowerCase()) ? 'h264' : 'arbitrary';
}
export function validateEvenDimensions(width, height) {
    if (!Number.isInteger(width) || width <= 0 || width % 2 !== 0) {
        throw new RangeError(`Video width must be a positive even integer, got ${width}`);
    }
    if (!Number.isInteger(height) || height <= 0 || height % 2 !== 0) {
        throw new RangeError(`Video height must be a positive even integer, got ${height}`);
    }
}
export function isUrl(source) {
    return /^https?:\/\//i.test(source);
}
/**
 * Creates a low-memory read stream (16KB chunks) for pre-encoded files so 50 bots
 * never buffer entire audio/video clips into Heroku's 512MB RAM.
 */
export function openLowMemFileStream(filePath, highWaterMark = 16 * 1024) {
    return fs.createReadStream(filePath, { highWaterMark });
}
export class PlaylistPicker {
    items;
    mode;
    index = 0;
    constructor(items, mode = 'sequential') {
        this.items = items;
        this.mode = mode;
    }
    get length() {
        return this.items.length;
    }
    next() {
        if (this.items.length === 0)
            return undefined;
        if (this.items.length === 1)
            return this.items[0];
        if (this.mode === 'random') {
            return this.items[Math.floor(Math.random() * this.items.length)];
        }
        const item = this.items[this.index % this.items.length];
        this.index = (this.index + 1) % this.items.length;
        return item;
    }
}
