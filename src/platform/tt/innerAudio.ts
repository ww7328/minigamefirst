import type { PlatformBundle } from '../interfaces';
import { getTT } from './tt';

export interface InnerAudioHandle {
  readonly src: string;
  state(): 'idle' | 'playing' | 'paused' | 'stopped' | 'destroyed';
  play(): void;
  pause(): void;
  stop(): void;
  destroy(): void;
  onEnded(cb: () => void): void;
  onError(cb: (err: unknown) => void): void;
  setVolume(v: number): void;
  /** 门禁 4 取证：宿主实际播放状态（tt 与 HTMLAudio 都有这两个字段） */
  info(): { state: string; paused: boolean | null; currentTime: number | null; duration: number | null };
}

/**
 * 抖音 InnerAudioContext 薄封装（T-16）：
 * 同时兼容浏览器 HTMLAudioElement（H5 预览用同一套宿主 shim）。
 * 只做「创建 / 播放 / 音量 / 释放」，池化与淡入淡出在 TtAudioService。
 */
export function createInnerAudio(src: string, opts: { loop?: boolean; volume?: number } = {}): InnerAudioHandle | null {
  const host = getTT();
  if (!host?.createInnerAudioContext) return null;
  const ctx = host.createInnerAudioContext();
  let state: 'idle' | 'playing' | 'paused' | 'stopped' | 'destroyed' = 'idle';
  let volume = opts.volume ?? 1;
  try {
    ctx.src = src;
    if (opts.loop !== undefined) ctx.loop = opts.loop;
    if (opts.volume !== undefined) ctx.volume = opts.volume;
  } catch {
    /* 部分基础库对未初始化 src 赋值会抛错，交给 play 再报 */
  }
  return {
    src,
    state: () => state,
    play() {
      if (state === 'destroyed') return;
      state = 'playing';
      try {
        // HTMLAudioElement.play() 返回 Promise，自动播放被拒时不能产生未处理拒绝
        const ret = ctx.play?.() as Promise<void> | undefined;
        if (ret && typeof ret.catch === 'function') ret.catch(() => undefined);
      } catch {
        /* 宿主同步抛错：由 onError/调用方兜底 */
      }
    },
    pause() {
      if (state === 'destroyed') return;
      state = 'paused';
      ctx.pause?.();
    },
    stop() {
      if (state === 'destroyed') return;
      state = 'stopped';
      ctx.stop?.();
    },
    destroy() {
      if (state === 'destroyed') return;
      state = 'destroyed';
      ctx.destroy?.();
    },
    onEnded(cb) {
      if (typeof ctx.onEnded === 'function') ctx.onEnded(cb);
      else if ('onended' in ctx) ctx.onended = cb;
    },
    onError(cb) {
      if (typeof ctx.onError === 'function') ctx.onError(cb);
      else if ('onerror' in ctx) ctx.onerror = cb;
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
      try {
        ctx.volume = volume;
      } catch {
        /* 忽略：部分宿主只读 */
      }
    },
    info() {
      return {
        state,
        paused: typeof ctx.paused === 'boolean' ? ctx.paused : null,
        currentTime: typeof ctx.currentTime === 'number' ? ctx.currentTime : null,
        duration: typeof ctx.duration === 'number' ? ctx.duration : null,
      };
    },
  };
}

/** 依赖平台能力的音频端口（门禁 4 逐项检查） */
export interface AudioCapability {
  innerAudio: boolean;
  vibration: boolean;
  bgm: boolean;
}

export function audioCapability(bundle: PlatformBundle): AudioCapability {
  const host = getTT();
  return {
    innerAudio: Boolean(host?.createInnerAudioContext),
    vibration: Boolean(host?.vibrateShort),
    bgm: Boolean(bundle.audio),
  };
}
