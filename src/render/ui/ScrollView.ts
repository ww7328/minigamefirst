/**
 * 滚动容器（T-23）：自研拖拽 + 边界夹取，不依赖 Pixi EventSystem。
 * 数学部分在 UiMath（纯函数）；命中区域按视口裁剪。
 */
import { Container, Graphics } from 'pixi.js';
import { clampOffset, dragOffset, inViewport, type Point } from './UiMath';

export { clampOffset, dragOffset, inViewport } from './UiMath';
export type { Point } from './UiMath';

export interface ScrollViewOptions {
  /** 拖动结束后的位置变化回调（用于埋点/懒加载） */
  onChange?: (offset: number) => void;
  /** 小于该位移视为点击，不进入滚动 */
  dragThreshold?: number;
}

export class ScrollView extends Container {
  readonly content = new Container();
  private readonly viewport: Graphics;
  private readonly w: number;
  private readonly h: number;
  private contentH = 0;
  private current = 0;
  private dragging = false;
  private startY = 0;
  private startOffset = 0;
  private moved = false;
  private readonly threshold: number;
  private readonly onChange?: (offset: number) => void;

  constructor(x: number, y: number, w: number, h: number, opts: ScrollViewOptions = {}) {
    super();
    this.position.set(x, y);
    this.w = w;
    this.h = h;
    this.threshold = opts.dragThreshold ?? 8;
    this.onChange = opts.onChange;
    this.viewport = new Graphics();
    this.viewport.beginFill(0x000000, 0);
    this.viewport.drawRect(0, 0, w, h);
    this.viewport.endFill();
    this.addChild(this.viewport);
    this.addChild(this.content);
    this.mask = this.viewport;
  }

  setContentHeight(h: number): void {
    this.contentH = Math.max(0, h);
    this.scrollTo(this.current);
  }

  get offset(): number {
    return this.current;
  }

  get contentHeight(): number {
    return this.contentH;
  }

  get isDragging(): boolean {
    return this.dragging;
  }

  scrollTo(offset: number): void {
    this.current = clampOffset(offset, this.contentH, this.h);
    this.content.position.y = -this.current;
  }

  onDown(p: Point): boolean {
    if (!inViewport(p, this.position.x, this.position.y, this.w, this.h)) return false;
    this.dragging = true;
    this.moved = false;
    this.startY = p.y;
    this.startOffset = this.current;
    return true;
  }

  /** 返回 true 表示已消费（屏幕据此屏蔽按钮点击） */
  onMove(p: Point): boolean {
    if (!this.dragging) return false;
    const dy = p.y - this.startY;
    if (Math.abs(dy) > this.threshold) this.moved = true;
    if (this.moved) this.scrollTo(dragOffset(this.startOffset, dy, this.contentH, this.h));
    return this.moved;
  }

  onUp(): { scrolled: boolean; offset: number } {
    const scrolled = this.moved;
    this.dragging = false;
    this.moved = false;
    if (scrolled) this.onChange?.(this.current);
    return { scrolled, offset: this.current };
  }

  /** 视口内命中（内容超出部分不可点） */
  contains(p: Point, childY: number): boolean {
    return (
      inViewport(p, this.position.x, this.position.y + childY - this.current, this.w, this.h) &&
      inViewport(p, this.position.x, this.position.y, this.w, this.h)
    );
  }
}
