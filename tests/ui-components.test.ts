import { describe, expect, it } from 'vitest';
import {
  clampOffset,
  dragOffset,
  easeOutCubic,
  fadeAlpha,
  inViewport,
  nineSliceFrames,
  nineSliceRects,
  transitionProgress,
} from '../src/render/ui/UiMath';

describe('UI 基础层纯数学（T-23）', () => {
  it('九宫格：9 块拼回原尺寸，四角固定，边单向拉伸', () => {
    const r = nineSliceRects(300, 200, 20);
    expect(r.tl).toEqual({ x: 0, y: 0, w: 20, h: 20 });
    expect(r.tr).toEqual({ x: 280, y: 0, w: 20, h: 20 });
    expect(r.c).toEqual({ x: 20, y: 20, w: 260, h: 160 });
    expect(r.b.w + r.bl.w + r.br.w).toBe(300);
    expect(r.t.h + r.c.h + r.b.h).toBe(200);
    expect(r.l.h).toBe(160);
    expect(r.b.h).toBe(20);
    // 相邻块无缝：左列右边界 = 中列左边界
    expect(r.l.x + r.l.w).toBe(r.c.x);
    expect(r.t.y + r.t.h).toBe(r.c.y);
  });

  it('九宫格：inset 超半宽时收敛，不产生负宽', () => {
    const r = nineSliceRects(100, 60, 80);
    expect(r.tl.w).toBe(50);
    expect(r.c.w).toBe(0);
    expect(r.tl.h).toBe(30);
  });

  it('九宫格源纹理裁剪不越界（8×8 纹理配 24 inset）', () => {
    const f = nineSliceFrames(8, 8, 24);
    for (const rect of Object.values(f)) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeLessThanOrEqual(8);
      expect(rect.y + rect.h).toBeLessThanOrEqual(8);
      expect(rect.w).toBeGreaterThan(0);
      expect(rect.h).toBeGreaterThan(0);
    }
  });

  it('滚动夹取：内容不足一屏恒为 0，超出按上下界夹取', () => {
    expect(clampOffset(120, 900, 300)).toBe(120);
    expect(clampOffset(-30, 900, 300)).toBe(0);
    expect(clampOffset(999, 900, 300)).toBe(600);
    expect(clampOffset(50, 200, 300)).toBe(0);
    expect(clampOffset(50, 300, 300)).toBe(0);
  });

  it('拖拽方向：手指上移内容上移（offset 增大）', () => {
    expect(dragOffset(100, -50, 900, 300)).toBe(150);
    expect(dragOffset(100, 50, 900, 300)).toBe(50);
    expect(dragOffset(0, 400, 900, 300)).toBe(0);
    expect(dragOffset(600, -400, 900, 300)).toBe(600);
  });

  it('视口命中：边界含端点，视口外不命中', () => {
    expect(inViewport({ x: 0, y: 0 }, 0, 0, 100, 100)).toBe(true);
    expect(inViewport({ x: 100, y: 100 }, 0, 0, 100, 100)).toBe(true);
    expect(inViewport({ x: 101, y: 50 }, 0, 0, 100, 100)).toBe(false);
    expect(inViewport({ x: 50, y: -1 }, 0, 0, 100, 100)).toBe(false);
  });

  it('转场缓动：0→1 单调，端点精确，duration=0 直接完成', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 6);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(2)).toBe(1);
    expect(easeOutCubic(-1)).toBe(0);
    expect(transitionProgress(90, 180)).toBe(0.5);
    expect(transitionProgress(500, 180)).toBe(1);
    expect(transitionProgress(10, 0)).toBe(1);
    expect(fadeAlpha(0, 180)).toBe(0);
    expect(fadeAlpha(180, 180)).toBe(1);
    const mid = fadeAlpha(90, 180);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});
