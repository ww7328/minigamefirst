/**
 * 哄睡表现层纯函数（T-05 / 验收 10）：粒子预算、生成、推进、呼吸幅度。
 * 纯计算，不碰 Pixi；低端机只降粒子数量，判定内核完全不受影响。
 */
export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

export type Benchmark = 'low' | 'mid' | 'high';

/** 每下有效抚摸的粒子数：低端机 × particleScale，至少保留 1 颗 */
export function particleBudget(benchmark: Benchmark, base = 10, lowScale = 0.5): number {
  if (benchmark === 'low') return Math.max(1, Math.round(base * lowScale));
  if (benchmark === 'mid') return Math.max(1, Math.round(base * 0.8));
  return base;
}

export function spawnPatParticles(
  count: number,
  origin: { x: number; y: number },
  spread = { x: 90, y: 60 },
  rand: () => number = Math.random,
): Particle[] {
  const out: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const life = 500 + rand() * 400;
    out.push({
      x: origin.x + (rand() - 0.5) * spread.x,
      y: origin.y + (rand() - 0.5) * spread.y,
      vx: (rand() - 0.5) * 0.06,
      vy: -(0.05 + rand() * 0.08),
      life,
      maxLife: life,
      size: 4 + rand() * 5,
    });
  }
  return out;
}

/** 推进一帧，丢弃生命周期结束的粒子 */
export function stepParticles(list: Particle[], dtMs: number): Particle[] {
  const next: Particle[] = [];
  for (const p of list) {
    const life = p.life - dtMs;
    if (life <= 0) continue;
    next.push({ ...p, life, x: p.x + p.vx * dtMs, y: p.y + p.vy * dtMs });
  }
  return next;
}

/** 呼吸：低端机幅度减半，保证 30fps 下仍稳定 */
export function breathScale(nowMs: number, lowPerf: boolean, periodMs = 620): number {
  const amp = lowPerf ? 0.006 : 0.012;
  return 1 + Math.sin(nowMs / periodMs) * amp;
}

/** 梦话是否过期（纯展示，不影响判定） */
export function dreamExpired(at: number, now: number, durationMs: number): boolean {
  return now - at >= durationMs;
}
