/**
 * 转场（T-23）：淡入 + 轻微上移，Ticker 驱动；缓动函数在 UiMath（纯函数）。
 * 统一时长 180ms，只改 alpha/y，开销可忽略。
 */
import type { Container, Ticker } from 'pixi.js';
import { easeOutCubic, transitionProgress } from './UiMath';

export { easeOutCubic, fadeAlpha, transitionProgress } from './UiMath';

export interface TransitionOptions {
  durationMs?: number;
  offsetY?: number;
}

/** 对目标容器做一次入场转场；重复调用会取消上一次 */
export class Transition {
  private readonly ticker: Ticker;
  private readonly duration: number;
  private readonly offsetY: number;
  private cancel: (() => void) | null = null;

  constructor(ticker: Ticker, opts: TransitionOptions = {}) {
    this.ticker = ticker;
    this.duration = opts.durationMs ?? 180;
    this.offsetY = opts.offsetY ?? 18;
  }

  play(target: Container): Promise<void> {
    this.cancel?.();
    const baseY = target.y;
    target.alpha = 0;
    target.y = baseY + this.offsetY;
    const started = Date.now();
    return new Promise((resolve) => {
      const step = () => {
        const p = transitionProgress(Date.now() - started, this.duration);
        const eased = easeOutCubic(p);
        target.alpha = eased;
        target.y = baseY + this.offsetY * (1 - eased);
        if (p >= 1) {
          target.alpha = 1;
          target.y = baseY;
          this.ticker.remove(step);
          this.cancel = null;
          resolve();
        }
      };
      this.cancel = () => {
        this.ticker.remove(step);
        if (!(target as unknown as { destroyed?: boolean }).destroyed) {
          target.alpha = 1;
          target.y = baseY;
        }
        this.cancel = null;
        resolve();
      };
      this.ticker.add(step);
    });
  }

  cancelAll(): void {
    this.cancel?.();
  }
}
