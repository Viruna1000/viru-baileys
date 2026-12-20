#!/usr/bin/env node
/**
 * VIRU Baileys — Offline Pre-Encoder for Zero-FFmpeg Live VoIP Calls.
 *
 * Converts any MP3/WAV/OGG/MP4 into:
 *   - <outPrefix>.pcm  (s16le, mono, 16 kHz raw PCM -> baileys-voip StreamType.Raw)
 *   - <outPrefix>.h264 (H.264 Constrained Baseline Annex-B -> baileys-voip VideoStreamType.H264)
 *
 * Run this ONCE before deploying to Heroku so live calls spawn ZERO FFmpeg processes!
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const input = args[0];
const outPrefix = args[1] ?? './media/welcome';
const videoOnlyFlag = args.includes('--video-only');
const audioOnlyFlag = args.includes('--audio-only');
const width = Number(getFlag('--width') ?? 640);
const height = Number(getFlag('--height') ?? 360);
const fps = Number(getFlag('--fps') ?? 15);
const bitrate = getFlag('--bitrate') ?? '450k';
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';

function getFlag(name) {
  const idx = args.indexOf(name);
  return idx !== -1 ? args[idx + 1] : undefined;
}

if (!input) {
  console.log(
    'Usage: node scripts/pre-encode.mjs <input.mp3|input.mp4> <outPrefix> [--width 640] [--height 360] [--fps 15] [--bitrate 450k] [--audio-only|--video-only]'
  );
  process.exit(1);
}

if (width % 2 !== 0 || height % 2 !== 0 || width <= 0 || height <= 0) {
  console.error('width and height must be positive even integers');
  process.exit(1);
}

fs.mkdirSync(path.dirname(path.resolve(outPrefix)), { recursive: true });

function runFfmpeg(ffArgs, label) {
  return new Promise((resolve, reject) => {
    console.log(`[${label}] ${ffmpeg} ${ffArgs.join(' ')}`);
    const proc = spawn(ffmpeg, ffArgs, { stdio: 'inherit' });
    proc.on('error', (err) => reject(new Error(`Failed to launch ${ffmpeg}: ${err.message}`)));
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${label} exited with code ${code}`))));
  });
}

if (!videoOnlyFlag) {
  await runFfmpeg(
    ['-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', `${outPrefix}.pcm`],
    'audio-pcm'
  );
  console.log(`Saved raw audio: ${outPrefix}.pcm`);
}

if (!audioOnlyFlag) {
  await runFfmpeg(
    [
      '-y',
      '-i',
      input,
      '-an',
      '-vf',
      `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${fps}`,
      '-c:v',
      'libx264',
      '-profile:v',
      'baseline',
      '-level',
      '3.1',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'veryfast',
      '-tune',
      'zerolatency',
      '-b:v',
      bitrate,
      '-maxrate',
      bitrate,
      '-bufsize',
      bitrate,
      '-g',
      String(fps * 2),
      '-keyint_min',
      String(fps * 2),
      '-sc_threshold',
      '0',
      '-f',
      'h264',
      `${outPrefix}.h264`,
    ],
    'video-h264'
  );
  console.log(`Saved Annex-B H.264 video: ${outPrefix}.h264 (${width}x${height} @ ${fps}fps)`);
}
