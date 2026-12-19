/**
 * UI 基础层的纯数学（T-23）：九宫格切分、滚动夹取、转场缓动。
 * 与 Pixi 解耦，单测可直接 import，不需要 WebGL/DOM。
 */
export interface SliceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NineRects {
  tl: SliceRect;
  t: SliceRect;
  tr: SliceRect;
  l: SliceRect;
  c: SliceRect;
  r: SliceRect;
  bl: SliceRect;
  b: SliceRect;
  br: SliceRect;
}

/** 目标矩形按 inset 切成 9 块；inset 过大时自动收敛到宽高的一半 */
export function nineSliceRects(w: number, h: number, inset: number): NineRects {
  const ix = Math.max(0, Math.min(inset, w / 2));
  const iy = Math.max(0, Math.min(inset, h / 2));
  const mw = w - ix * 2;
  const mh = h - iy * 2;
  return {
    tl: { x: 0, y: 0, w: ix, h: iy },
    t: { x: ix, y: 0, w: mw, h: iy },
    tr: { x: ix + mw, y: 0, w: ix, h: iy },
    l: { x: 0, y: iy, w: ix, h: mh },
    c: { x: ix, y: iy, w: mw, h: mh },
    r: { x: ix + mw, y: iy, w: ix, h: mh },
    bl: { x: 0, y: iy + mh, w: ix, h: iy },
    b: { x: ix, y: iy + mh, w: mw, h: iy },
    br: { x: ix + mw, y: iy + mh, w: ix, h: iy },
  };
}

/** 源纹理按九宫格切开时的裁剪框（按纹理实际像素收敛，避免越界采样） */
export function nineSliceFrames(texW: number, texH: number, inset: number): NineRects {
  if (texW < 4 || texH < 4) {
    const full = { x: 0, y: 0, w: texW, h: texH };
    return { tl: full, t: full, tr: full, l: full, c: full, r: full, bl: full, b: full, br: full };
  }
  // 保证 2*ix < texW 且 2*iy < texH，裁剪框绝不越界
  const ix = Math.max(1, Math.min(inset, Math.floor((texW - 1) / 2)));
  const iy = Math.max(1, Math.min(inset, Math.floor((texH - 1) / 2)));
  const mw = texW - ix * 2;
  const mh = texH - iy * 2;
  return {
    tl: { x: 0, y: 0, w: ix, h: iy },
    t: { x: ix, y: 0, w: mw, h: iy },
    tr: { x: ix + mw, y: 0, w: ix, h: iy },
    l: { x: 0, y: iy, w: ix, h: mh },
    c: { x: ix, y: iy, w: mw, h: mh },
    r: { x: ix + mw, y: iy, w: ix, h: mh },
    bl: { x: 0, y: iy + mh, w: ix, h: iy },
    b: { x: ix, y: iy + mh, w: mw, h: iy },
    br: { x: ix + mw, y: iy + mh, w: ix, h: iy },
  };
}

/** 把偏移限制在 [0, contentH - viewH]；内容不足一屏时恒为 0 */
export function clampOffset(offset: number, contentH: number, viewH: number): number {
  const max = Math.max(0, contentH - viewH);
  if (max === 0) return 0;
  return Math.min(max, Math.max(0, offset));
}

/** 拖拽：手指上移（dy<0）内容上移，偏移增大 */
export function dragOffset(startOffset: number, dy: number, contentH: number, viewH: number): number {
  return clampOffset(startOffset - dy, contentH, viewH);
}

export interface Point {
  x: number;
  y: number;
}

export function inViewport(p: Point, x: number, y: number, w: number, h: number): boolean {
  return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
}

export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

/** 0→1 的进度换算 */
export function transitionProgress(elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return 1;
  return Math.min(1, Math.max(0, elapsedMs / durationMs));
}

export function fadeAlpha(elapsedMs: number, durationMs: number): number {
  return easeOutCubic(transitionProgress(elapsedMs, durationMs));
}
