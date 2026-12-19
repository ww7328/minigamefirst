import type { AudioService } from '../interfaces';
import { createInnerAudio, type InnerAudioHandle } from './innerAudio';
import {
  AUDIO_BASE,
  BGM_FILES,
  SFX_FILES,
  WHITE_FILES,
  AudioPool,
  type WhiteNoiseKind,
} from './audioAssets';
import { getTT } from './tt';

type Wave = 'sine' | 'triangle' | 'square' | 'sawtooth';

/**
 * 合成器兜底：仅在宿主不支持 createInnerAudioContext 或音频文件加载失败时使用。
 * M0/M1 的占位音色保留在这里，正式音源见 assets/audio（scripts/gen-audio.mjs 生成）。
 */
class Synth {
  private ctx: AudioContext | null = null;

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor =
      (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext ??
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }

  tone(freq: number, durMs: number, wave: Wave, gain: number, delayMs = 0, endFreq?: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + durMs / 1000);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + durMs / 1000 + 0.02);
  }

  noise(durMs: number, gain: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const frames = Math.floor((ctx.sampleRate * durMs) / 1000);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * 0.25;
    const src = ctx.createBufferSource();
    const amp = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    src.buffer = buffer;
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start();
  }
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** 音频播放：4 并发池 + BGM 单轨 + 白噪音单轨；失败回退合成器并记账 */
export class TtAudioService implements AudioService {
  private vibration = true;
  private readonly synth = new Synth();
  private readonly pool = new AudioPool<InnerAudioHandle>(4);
  private bgm: InnerAudioHandle | null = null;
  private bgmKey: string | null = null;
  private white: InnerAudioHandle | null = null;
  private whiteKind: WhiteNoiseKind | null = null;
  /** 每条音频独立的淡入淡出定时器：停止与新建可以并发，不会互相取消 */
  private readonly fades = new Map<InnerAudioHandle, ReturnType<typeof setInterval>>();
  /** 资源路径整体不可用（例如未随包发布）时，直接走合成器，避免重复报错 */
  private assetBroken = false;
  readonly stats = { sfx: 0, sfxFallback: 0, bgm: 0, white: 0, errors: 0 };

  constructor(private readonly vibrateFn: () => void) {}

  playSfx(key: string, opts?: { volume?: number }): void {
    const volume = clamp01(opts?.volume ?? 1);
    const file = SFX_FILES[key];
    if (!file || this.assetBroken) {
      this.synthSfx(key, volume);
      this.vibrate();
      return;
    }
    const handle = this.pool.acquire(key, () => createInnerAudio(`${AUDIO_BASE}${file}`, { volume }));
    if (!handle) {
      this.synthSfx(key, volume);
      this.vibrate();
      return;
    }
    this.stats.sfx += 1;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      this.pool.release(handle);
      handle.destroy();
    };
    handle.onEnded(finish);
    handle.onError(() => {
      this.stats.errors += 1;
      finish();
      // 单条失败只影响这一下；连续失败由调用方从体积/清单侧排查
      this.synthSfx(key, volume);
    });
    handle.play();
    this.vibrate();
  }

  private synthSfx(key: string, v = 1): void {
    this.stats.sfxFallback += 1;
    switch (key) {
      case 'pat':
        this.synth.tone(392, 110, 'sine', 0.05 * v, 0, 330);
        break;
      case 'pat_deep':
        this.synth.tone(294, 160, 'sine', 0.05 * v, 0, 240);
        break;
      case 'interrupt':
        this.synth.tone(660, 140, 'triangle', 0.07 * v, 0, 470);
        this.synth.tone(880, 90, 'triangle', 0.04 * v, 90, 640);
        break;
      case 'correct':
        this.synth.tone(523, 120, 'sine', 0.06 * v);
        this.synth.tone(784, 160, 'sine', 0.05 * v, 90);
        break;
      case 'wrong':
        this.synth.tone(196, 220, 'sawtooth', 0.045 * v, 0, 130);
        break;
      case 'chime':
        this.synth.tone(1047, 320, 'sine', 0.04 * v);
        this.synth.tone(1568, 380, 'sine', 0.025 * v, 40);
        break;
      case 'done':
        [523, 659, 784, 1047].forEach((f, i) => this.synth.tone(f, 420, 'sine', 0.05 * v, i * 150));
        this.synth.noise(500, 0.02);
        break;
      case 'dream':
        this.synth.tone(1319, 260, 'sine', 0.025 * v, 0, 1568);
        break;
      case 'tap':
        this.synth.tone(880, 45, 'triangle', 0.03 * v, 0, 760);
        break;
      default:
        this.synth.tone(440, 80, 'sine', 0.03 * v);
    }
  }

  playBgm(key: string, opts?: { fadeMs?: number }): void {
    const file = BGM_FILES[key];
    if (!file) return;
    if (this.bgmKey === key && this.bgm) return;
    this.stopBgm(0);
    const handle = createInnerAudio(`${AUDIO_BASE}${file}`, { loop: true, volume: 0 });
    if (!handle) return;
    handle.onError(() => {
      this.stats.errors += 1;
      this.cancelFade(handle);
      handle.destroy();
      if (this.bgm === handle) this.bgm = null;
    });
    handle.play();
    this.bgm = handle;
    this.bgmKey = key;
    this.stats.bgm += 1;
    this.setVolume(handle, 0);
    this.fadeTo(handle, 0.45, opts?.fadeMs ?? 300);
  }

  stopBgm(fadeMs = 300): void {
    const handle = this.bgm;
    if (!handle) return;
    this.bgm = null;
    this.bgmKey = null;
    if (fadeMs <= 0) {
      this.cancelFade(handle);
      handle.stop();
      handle.destroy();
      return;
    }
    this.fadeTo(handle, 0, fadeMs, () => {
      handle.stop();
      handle.destroy();
    });
  }

  playWhiteNoise(kind: WhiteNoiseKind, opts?: { fadeMs?: number; volume?: number }): void {
    const file = WHITE_FILES[kind];
    if (!file) return;
    if (this.whiteKind === kind && this.white) return;
    this.stopWhiteNoise(0);
    const handle = createInnerAudio(`${AUDIO_BASE}${file}`, { loop: true, volume: 0 });
    if (!handle) return;
    handle.onError(() => {
      this.stats.errors += 1;
      this.cancelFade(handle);
      handle.destroy();
      if (this.white === handle) this.white = null;
    });
    handle.play();
    this.white = handle;
    this.whiteKind = kind;
    this.stats.white += 1;
    this.setVolume(handle, 0);
    this.fadeTo(handle, clamp01(opts?.volume ?? 0.5), opts?.fadeMs ?? 260);
  }

  stopWhiteNoise(fadeMs = 200): void {
    const handle = this.white;
    if (!handle) return;
    this.white = null;
    this.whiteKind = null;
    if (fadeMs <= 0) {
      this.cancelFade(handle);
      handle.stop();
      handle.destroy();
      return;
    }
    this.fadeTo(handle, 0, fadeMs, () => {
      handle.stop();
      handle.destroy();
    });
  }

  /** 手动线性淡入淡出：InnerAudioContext 没有统一的 volume ramp */
  private fadeTo(handle: InnerAudioHandle, target: number, ms: number, done?: () => void): void {
    this.cancelFade(handle);
    if (ms <= 0) {
      this.setVolume(handle, target);
      done?.();
      return;
    }
    const steps = Math.max(1, Math.round(ms / 40));
    let i = 0;
    const from = this.readVolume(handle);
    const timer = setInterval(() => {
      i += 1;
      const k = Math.min(1, i / steps);
      this.setVolume(handle, from + (target - from) * k);
      if (k >= 1) {
        clearInterval(timer);
        this.fades.delete(handle);
        done?.();
      }
    }, 40);
    this.fades.set(handle, timer);
  }

  private cancelFade(handle: InnerAudioHandle): void {
    const timer = this.fades.get(handle);
    if (timer) {
      clearInterval(timer);
      this.fades.delete(handle);
    }
  }

  private volumes = new WeakMap<object, number>();
  private readVolume(handle: InnerAudioHandle): number {
    return this.volumes.get(handle as unknown as object) ?? 1;
  }
  private setVolume(handle: InnerAudioHandle, v: number): void {
    this.volumes.set(handle as unknown as object, clamp01(v));
    try {
      handle.setVolume?.(clamp01(v));
    } catch {
      /* 部分基础库对 setVolume 抛错，忽略不影响玩法 */
    }
  }

  /** 停止池内全部短音效（切场景用） */
  stopAll(): void {
    this.pool.clear();
  }

  setVibration(on: boolean): void {
    this.vibration = on;
  }

  vibrate(): void {
    if (this.vibration) this.vibrateFn();
  }
}

export function hasAudioHost(): boolean {
  return Boolean(getTT()?.createInnerAudioContext);
}
