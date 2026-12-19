import { describe, expect, it } from 'vitest';
import {
  breathScale,
  dreamExpired,
  particleBudget,
  spawnPatParticles,
  stepParticles,
} from '../src/domain/sleep/sleepFx';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

describe('哄睡表现层纯函数（T-05 验收 10）', () => {
  it('粒子预算：低端机按配置缩放且至少 1 颗，判定不受影响', () => {
    expect(particleBudget('high', 10, 0.5)).toBe(10);
    expect(particleBudget('mid', 10, 0.5)).toBe(8);
    expect(particleBudget('low', 10, 0.5)).toBe(5);
    expect(particleBudget('low', 10, 0.01)).toBe(1);
  });

  it('粒子生成：数量正确、确定性、落在扩散范围内', () => {
    const a = spawnPatParticles(12, { x: 375, y: 620 }, { x: 100, y: 80 }, seeded(7));
    const b = spawnPatParticles(12, { x: 375, y: 620 }, { x: 100, y: 80 }, seeded(7));
    expect(a).toHaveLength(12);
    expect(a).toEqual(b);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(375 - 50);
      expect(p.x).toBeLessThanOrEqual(375 + 50);
      expect(p.y).toBeGreaterThanOrEqual(620 - 40);
      expect(p.y).toBeLessThanOrEqual(620 + 40);
      expect(p.maxLife).toBeGreaterThan(0);
    }
  });

  it('粒子推进：生命周期递减，到期被移除，位置随速度移动', () => {
    const list = spawnPatParticles(6, { x: 0, y: 0 }, { x: 0, y: 0 }, seeded(3));
    const first = list[0]!;
    const moved = stepParticles(list, 16);
    expect(moved).toHaveLength(6);
    expect(moved[0]!.life).toBe(first.life - 16);
    expect(moved[0]!.x).not.toBe(first.x);
    const gone = stepParticles(list, 10_000);
    expect(gone).toHaveLength(0);
  });

  it('呼吸幅度：低端机减半，保证 30fps 下不抖', () => {
    const peak = Math.PI / 2 * 620;
    expect(breathScale(peak, false)).toBeCloseTo(1.012, 4);
    expect(breathScale(peak, true)).toBeCloseTo(1.006, 4);
    expect(breathScale(0, false)).toBeCloseTo(1, 6);
  });

  it('梦话只做过期判断，不影响进度', () => {
    expect(dreamExpired(1000, 2400, 1500)).toBe(false);
    expect(dreamExpired(1000, 2500, 1500)).toBe(true);
  });
});
