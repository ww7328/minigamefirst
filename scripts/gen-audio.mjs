#!/usr/bin/env node
/**
 * 程序化音频资产生成器（M2 素材批次）：
 * Node 合成 PCM → ffmpeg 转 mp3 单声道 → assets/audio/**。
 * 定位：可直接打包播放的**占位音源**（L0/L1），不是作曲成品；
 * 真人编曲/混音补位清单见 docs/art-audio-assets.md。
 *
 * 用法：node scripts/gen-audio.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'audio');
const TMP = path.join(ROOT, 'assets', 'audio', '.tmp');
const SR = 44100;

/* ---------------------------------------------------------------- 基础 */

const rng = { s: 0x2f6e2b1 };
function rand() {
  rng.s = (rng.s * 1664525 + 1013904223) >>> 0;
  return rng.s / 4294967296;
}
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const buffer = (sec) => new Float32Array(Math.ceil(sec * SR));

/** 循环写入：超出的尾音折回开头，保证 8s 循环无缝 */
function addAt(out, i, v, loop) {
  const n = out.length;
  if (loop) out[((i % n) + n) % n] += v;
  else if (i >= 0 && i < n) out[i] += v;
}

/** 八音盒音色：基频 + 二/三次谐波，指数衰减 */
function musicBox(out, t0, midiNote, gain = 0.2, decay = 3.0, loop = true) {
  const f = midi(midiNote);
  const start = Math.floor(t0 * SR);
  const len = Math.floor(Math.min(3.2, decay > 0 ? 3.2 : 1) * SR);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.exp(-decay * t) * (1 - Math.exp(-260 * t));
    const v =
      Math.sin(2 * Math.PI * f * t) +
      0.24 * Math.sin(4 * Math.PI * f * t) * Math.exp(-2 * t) +
      0.08 * Math.sin(6 * Math.PI * f * t) * Math.exp(-4 * t);
    addAt(out, start + i, v * env * gain, loop);
  }
}

/** 柔和铺底（三角波近似） */
function pad(out, t0, midiNote, dur, gain = 0.06, loop = true) {
  const f = midi(midiNote);
  const start = Math.floor(t0 * SR);
  const n = Math.floor(dur * SR);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.12) * Math.min(1, (dur - t) / 0.25);
    const tri = (2 / Math.PI) * Math.asin(Math.sin(2 * Math.PI * f * t));
    addAt(out, start + i, tri * env * gain, loop);
  }
}

/** 衰减正弦 */
function tone(out, t0, dur, freq, gain = 0.2, loop = false, endFreq) {
  const start = Math.floor(t0 * SR);
  const n = Math.floor(dur * SR);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = endFreq ? freq + (endFreq - freq) * (t / dur) : freq;
    phase += (2 * Math.PI * f) / SR;
    const env = Math.min(1, t / 0.006) * Math.exp(-3.2 * t);
    addAt(out, start + i, Math.sin(phase) * env * gain, loop);
  }
}

function noiseBurst(out, t0, dur, gain = 0.1, loop = false, lowpass = 0) {
  const start = Math.floor(t0 * SR);
  const n = Math.floor(dur * SR);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const raw = rand() * 2 - 1;
    prev = lowpass ? prev + (raw - prev) * lowpass : raw;
    addAt(out, start + i, prev * Math.exp(-9 * t) * Math.min(1, t / 0.002) * gain, loop);
  }
}

/** 简易梳状混响（循环内折回，不破坏无缝） */
function reverb(out, delaySec = 0.11, feedback = 0.26) {
  const d = Math.floor(delaySec * SR);
  for (let i = 0; i < out.length; i++) {
    const a = i - d;
    const b = i - d * 2;
    out[i] += (out[(a + out.length) % out.length] ?? 0) * feedback * 0.7 + (out[(b + out.length) % out.length] ?? 0) * feedback * 0.3;
  }
}

function normalize(out, peak = 0.82) {
  let max = 0;
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i]));
  if (max === 0) return;
  const k = peak / max;
  for (let i = 0; i < out.length; i++) out[i] *= k;
}

function fadeEdges(out, sec = 0.008) {
  const n = Math.floor(sec * SR);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    out[i] *= k;
    out[out.length - 1 - i] *= k;
  }
}

/** Float32 → 16bit PCM WAV */
function wav(samples, file) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const str = (off, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, SR, true);
  v.setUint32(28, SR * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return writeFile(file, bytes);
}

const tracks = [];

async function emit(rel, samples, { loop = false, volume = 0.8, bitrate = '64k', usage = '' } = {}) {
  const name = path.basename(rel, '.mp3');
  const wavFile = path.join(TMP, `${name}.wav`);
  const mp3File = path.join(OUT, rel);
  await mkdir(path.dirname(mp3File), { recursive: true });
  await wav(samples, wavFile);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wavFile, '-ac', '1', '-ar', String(SR), '-b:a', bitrate, mp3File]);
  const bytes = (await stat(mp3File)).size;
  tracks.push({ path: `assets/audio/${rel}`, loop, volume, durationSec: Number((samples.length / SR).toFixed(2)), usage });
  console.log(`[audio] ${rel.padEnd(28)} ${(bytes / 1024).toFixed(1)}KB  ${(samples.length / SR).toFixed(1)}s`);
  return bytes;
}

/* ---------------------------------------------------------------- BGM */

/** 8 秒八音盒循环（4 小节 × 4 拍，120BPM） */
function bgmHome() {
  const out = buffer(8);
  const eighth = 0.25;
  const melody = [
    [72, 0], [76, 1], [79, 2], [76, 3], [69, 4], [72, 5], [76, 6], [72, 7],
    [65, 8], [69, 9], [72, 10], [69, 11], [67, 12], [71, 13], [74, 14], [71, 15],
    [72, 16], [76, 17], [79, 18], [76, 19], [69, 20], [72, 21], [76, 22], [72, 23],
    [65, 24], [69, 25], [72, 26], [69, 27], [67, 28], [71, 29], [74, 30], [72, 31],
  ];
  for (const [note, step] of melody) musicBox(out, step * eighth, note, 0.16);
  const bass = [
    [48, 0], [45, 2], [41, 4], [43, 6],
  ];
  for (const [note, beat] of bass) pad(out, beat * 0.5, note, 1.0, 0.09);
  musicBox(out, 7.75, 84, 0.07, 4.5);
  reverb(out, 0.115, 0.22);
  normalize(out, 0.7);
  fadeEdges(out, 0.01);
  return out;
}

/* ---------------------------------------------------------------- 音效 */

function sfxPat(deep = false) {
  const out = buffer(deep ? 0.3 : 0.22);
  tone(out, 0, deep ? 0.26 : 0.18, deep ? 220 : 330, 0.5, false, deep ? 120 : 180);
  noiseBurst(out, 0, 0.05, 0.12, false, 0.25);
  normalize(out, 0.75);
  fadeEdges(out, 0.005);
  return out;
}

function sfxInterrupt() {
  const out = buffer(0.62);
  tone(out, 0.0, 0.14, 680, 0.34, false, 660);
  tone(out, 0.16, 0.16, 880, 0.3, false, 860);
  tone(out, 0.34, 0.22, 680, 0.22, false, 640);
  normalize(out, 0.72);
  fadeEdges(out, 0.006);
  return out;
}

function sfxCorrect() {
  const out = buffer(0.72);
  [72, 76, 79].forEach((n, i) => musicBox(out, i * 0.08, n, 0.24, 3.4, false));
  normalize(out, 0.75);
  fadeEdges(out, 0.01);
  return out;
}

function sfxWrong() {
  const out = buffer(0.42);
  tone(out, 0, 0.34, 240, 0.28, false, 130);
  noiseBurst(out, 0.02, 0.18, 0.05, false, 0.1);
  normalize(out, 0.72);
  fadeEdges(out, 0.006);
  return out;
}

function sfxChime() {
  const out = buffer(1.4);
  musicBox(out, 0.0, 84, 0.26, 2.6, false);
  musicBox(out, 0.06, 91, 0.16, 3.2, false);
  musicBox(out, 0.16, 96, 0.07, 4.0, false);
  normalize(out, 0.78);
  fadeEdges(out, 0.012);
  return out;
}

function sfxDone() {
  const out = buffer(2.0);
  [72, 76, 79, 84].forEach((n, i) => musicBox(out, i * 0.14, n, 0.2, 2.6, false));
  pad(out, 0.0, 48, 1.6, 0.06);
  pad(out, 0.0, 55, 1.6, 0.05);
  noiseBurst(out, 0.5, 0.5, 0.02, false, 0.02);
  normalize(out, 0.8);
  fadeEdges(out, 0.02);
  return out;
}

function sfxDream() {
  const out = buffer(1.6);
  const f0 = midi(88);
  const f1 = midi(91);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.35) * Math.exp(-1.4 * t);
    const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * t);
    out[i] = (Math.sin(2 * Math.PI * f0 * t * vib) * 0.12 + Math.sin(2 * Math.PI * f1 * t) * 0.07) * env;
  }
  normalize(out, 0.55);
  fadeEdges(out, 0.05);
  return out;
}

function sfxTap() {
  const out = buffer(0.15);
  tone(out, 0, 0.1, 920, 0.32, false, 780);
  noiseBurst(out, 0, 0.02, 0.1, false, 0.5);
  normalize(out, 0.7);
  fadeEdges(out, 0.004);
  return out;
}

/* ---------------------------------------------------------------- 白噪音 */

function whiteRain() {
  const seconds = 10;
  const out = buffer(seconds);
  let lp = 0;
  let hp = 0;
  for (let i = 0; i < out.length; i++) {
    const raw = rand() * 2 - 1;
    lp += (raw - lp) * 0.35;
    hp += (lp - hp) * 0.02;
    out[i] = (lp - hp) * 0.16;
  }
  // 雨滴
  let t = 0;
  while (t < seconds) {
    t += 0.06 + rand() * 0.22;
    const g = 0.05 + rand() * 0.07;
    const start = Math.floor(t * SR);
    const len = Math.floor(0.06 * SR);
    for (let i = 0; i < len; i++) {
      const x = i / SR;
      const v = Math.sin(2 * Math.PI * (900 + rand() * 700) * x) * Math.exp(-40 * x) * g;
      const idx = (start + i) % out.length;
      out[idx] += v;
    }
  }
  normalize(out, 0.55);
  return out;
}

function whiteFan() {
  const seconds = 10;
  const out = buffer(seconds);
  let brown = 0;
  let lp = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    brown = brown * 0.996 + (rand() * 2 - 1) * 0.02;
    lp += (brown - lp) * 0.12;
    const hum = Math.sin(2 * Math.PI * 58 * t) * 0.1 + Math.sin(2 * Math.PI * 174 * t) * 0.03;
    const wobble = 0.9 + 0.1 * Math.sin(2 * Math.PI * 0.13 * t);
    out[i] = (lp * 3.2 + hum) * wobble;
  }
  normalize(out, 0.5);
  return out;
}

function whiteHeartbeat() {
  const seconds = 10;
  const out = buffer(seconds);
  const beat = (t0, gain) => {
    const start = Math.floor(t0 * SR);
    const len = Math.floor(0.26 * SR);
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const f = 58 - 18 * (t / 0.26);
      const env = Math.min(1, t / 0.008) * Math.exp(-16 * t);
      out[(start + i) % out.length] += Math.sin(2 * Math.PI * f * t) * env * gain;
    }
    noiseBurst(out, t0, 0.03, 0.012, true, 0.08);
  };
  for (let b = 0; b < seconds; b++) {
    beat(b + 0.0, 0.55);
    beat(b + 0.31, 0.3);
  }
  normalize(out, 0.62);
  return out;
}

/* ---------------------------------------------------------------- 主流程 */

await rm(TMP, { recursive: true, force: true });
await mkdir(TMP, { recursive: true });

let total = 0;
total += await emit('bgm/home-loop.mp3', bgmHome(), { loop: true, volume: 0.45, bitrate: '64k', usage: '主界面/日常 BGM，8 秒无缝循环' });
total += await emit('sfx/pat.mp3', sfxPat(false), { volume: 0.9, usage: '哄睡轻拍成功' });
total += await emit('sfx/pat-deep.mp3', sfxPat(true), { volume: 0.9, usage: '哄睡重拍/深睡阶段' });
total += await emit('sfx/interrupt.mp3', sfxInterrupt(), { volume: 0.85, usage: '哄睡打断提示' });
total += await emit('sfx/correct.mp3', sfxCorrect(), { volume: 0.8, usage: '打断选择正确' });
total += await emit('sfx/wrong.mp3', sfxWrong(), { volume: 0.7, usage: '操作失败/选择错误' });
total += await emit('sfx/chime.mp3', sfxChime(), { volume: 0.75, usage: '奖励/户外结算轻提示' });
total += await emit('sfx/done.mp3', sfxDone(), { volume: 0.85, usage: '哄睡/一天结算' });
total += await emit('sfx/dream.mp3', sfxDream(), { volume: 0.5, usage: '梦话气泡' });
total += await emit('sfx/tap.mp3', sfxTap(), { volume: 0.6, usage: '按钮点击' });
total += await emit('white/rain.mp3', whiteRain(), { loop: true, volume: 0.5, usage: '白噪音·雨' });
total += await emit('white/fan.mp3', whiteFan(), { loop: true, volume: 0.45, usage: '白噪音·风扇' });
total += await emit('white/heartbeat.mp3', whiteHeartbeat(), { loop: true, volume: 0.5, usage: '白噪音·心跳' });

const meta = {
  version: '1',
  generatedAt: new Date().toISOString(),
  sampleRate: SR,
  encoding: 'mp3 mono 64kbps',
  tracks,
};
await writeFile(path.join(OUT, 'audio.json'), JSON.stringify(meta, null, 2), 'utf8');
await rm(TMP, { recursive: true, force: true });

const files = await Promise.all(tracks.map((t) => stat(path.join(ROOT, t.path)).then((s) => s.size)));
console.log(`[audio] 完成 ${tracks.length} 条，合计 ${(files.reduce((a, b) => a + b, 0) / 1024).toFixed(1)}KB → ${path.relative(ROOT, OUT)}`);
