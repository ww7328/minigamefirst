/**
 * 九宫格（T-23）：四角不拉伸、四边单向拉伸、中心双向拉伸。
 * 几何计算在 UiMath（纯函数），本文件只负责 Pixi 装配。
 */
import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { nineSliceFrames, nineSliceRects, type NineRects } from './UiMath';

export { nineSliceFrames, nineSliceRects } from './UiMath';
export type { NineRects, SliceRect } from './UiMath';

/** 九宫格面板：M1 无正式切图，用纯色纹理占位；换图只改 texture */
export class NineSlice extends Container {
  private readonly sprites: Record<keyof NineRects, Sprite>;
  private w: number;
  private h: number;
  private inset: number;

  constructor(texture: Texture, w: number, h: number, inset = 16, tint?: number) {
    super();
    this.w = w;
    this.h = h;
    this.inset = inset;
    const frames = nineSliceFrames(texture.width, texture.height, inset);
    const make = (key: keyof NineRects) => {
      const f = frames[key];
      const sprite = new Sprite(new Texture(texture.baseTexture, new Rectangle(f.x, f.y, f.w, f.h)));
      if (tint !== undefined) sprite.tint = tint;
      this.addChild(sprite);
      return sprite;
    };
    this.sprites = {
      tl: make('tl'),
      t: make('t'),
      tr: make('tr'),
      l: make('l'),
      c: make('c'),
      r: make('r'),
      bl: make('bl'),
      b: make('b'),
      br: make('br'),
    };
    this.layout();
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.layout();
  }

  private layout(): void {
    const rects = nineSliceRects(this.w, this.h, this.inset);
    for (const key of Object.keys(rects) as Array<keyof NineRects>) {
      const s = this.sprites[key];
      const r = rects[key];
      s.position.set(r.x, r.y);
      s.width = Math.max(0.01, r.w);
      s.height = Math.max(0.01, r.h);
    }
  }
}
