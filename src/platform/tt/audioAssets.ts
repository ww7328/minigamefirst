/**
 * 音频资源索引 + 播放池（纯逻辑，不依赖 tt / DOM，便于单测）。
 * 目录与 scripts/gen-audio.mjs 产出一一对应。
 */
import type { WhiteNoiseKind } from '../interfaces';

export type { WhiteNoiseKind };
export const AUDIO_BASE = 'assets/audio/';

export const SFX_FILES: Record<string, string> = {
  pat: 'sfx/pat.mp3',
  pat_deep: 'sfx/pat-deep.mp3',
  interrupt: 'sfx/interrupt.mp3',
  correct: 'sfx/correct.mp3',
  wrong: 'sfx/wrong.mp3',
  chime: 'sfx/chime.mp3',
  done: 'sfx/done.mp3',
  dream: 'sfx/dream.mp3',
  tap: 'sfx/tap.mp3',
};

export const BGM_FILES: Record<string, string> = {
  home: 'bgm/home-loop.mp3',
};

export const WHITE_FILES: Record<WhiteNoiseKind, string> = {
  rain: 'white/rain.mp3',
  fan: 'white/fan.mp3',
  heartbeat: 'white/heartbeat.mp3',
};

export interface PooledAudio {
  destroy(): void;
}

/**
 * 4 并发音频池（架构 §3.2）：超出上限丢最旧，避免 iOS 并发上限导致整段静音。
 */
export class AudioPool<T extends PooledAudio> {
  private slots: Array<{ key: string; handle: T }> = [];
  evictions = 0;

  constructor(readonly limit = 4) {}

  get size(): number {
    return this.slots.length;
  }

  keys(): string[] {
    return this.slots.map((s) => s.key);
  }

  acquire(key: string, create: () => T | null): T | null {
    if (this.slots.length >= this.limit) {
      const oldest = this.slots.shift();
      oldest?.handle.destroy();
      this.evictions += 1;
    }
    const handle = create();
    if (!handle) return null;
    this.slots.push({ key, handle });
    return handle;
  }

  /** 播放结束/失败后释放；只移除登记，不重复 destroy */
  release(handle: T | null): void {
    if (!handle) return;
    const i = this.slots.findIndex((s) => s.handle === handle);
    if (i >= 0) this.slots.splice(i, 1);
  }

  clear(): void {
    for (const slot of this.slots) slot.handle.destroy();
    this.slots = [];
  }
}
