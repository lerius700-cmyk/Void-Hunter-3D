/**
 * Encode the OST WAV into the Opus file the game ships with.
 *
 * The source is a 24-bit / 48 kHz stereo premaster — 99 MB for 6 minutes.
 * That cannot go near a single-file HTML build, and the browser's
 * `decodeAudioData` wants 16-bit-friendly PCM anyway.
 *
 * Opus at 128 kbps is the sweet spot for game BGM. Measured on this master:
 * there is real content above 18 kHz (peak -21 dB) and even above 21 kHz
 * (peak -33 dB), so MP3 at 128 kbps — which cuts at ~16 kHz — was throwing
 * away something real. Opus holds ~20 kHz at the same rate and, at the same
 * rate, beats MP3 outright: 6.3 MB here versus 5.5 MB for MP3 128k with
 * clearly less high-frequency loss.
 *
 * FLAC was measured too and rejected: it only compressed this file to 68.9 MB
 * (31%), because the master is already very noisy, so a lossless embed would
 * mean a ~93 MB HTML for a difference nobody can hear. The WAV's real value
 * here is bandwidth, and Opus keeps it.
 *
 * The result is committed as `OST/breathe-rave.opus` and imported by
 * `src/audio/TrackPlayer.ts`.
 *
 * Usage: node tools/encode-ost.mjs
 */
import { spawnSync } from 'node:child_process';
import { statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OST_DIR = path.join(ROOT, 'OST');
const SRC = path.join(OST_DIR, 'breathe Rave  4K Premaster.wav');
const OUT = path.join(OST_DIR, 'breathe-rave.opus');

const BITRATE = '128k';

if (!existsSync(SRC)) {
  console.error(`missing source: ${SRC}`);
  process.exit(1);
}

const args = [
  '-y',
  '-i', SRC,
  '-vn',
  '-map_metadata', '-1',
  '-codec:a', 'libopus',
  '-b:a', BITRATE,
  '-vbr', 'on',
  '-application', 'audio',
  '-ar', '48000',
  '-ac', '2',
  OUT,
];

console.log(`encoding -> ${path.relative(ROOT, OUT)} @ ${BITRATE}`);
const r = spawnSync('ffmpeg', args, { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
if (r.status !== 0) {
  console.error('ffmpeg failed:', r.stderr?.toString().split('\n').slice(-12).join('\n'));
  process.exit(1);
}

const size = statSync(OUT).size;
console.log(`  ${(size / 1048576).toFixed(2)} MB`);
console.log(
  `  base64 in the bundle: ~${((size * 4) / 3 / 1048576).toFixed(2)} MB ` +
    '(base64 inflates by 4/3)',
);
