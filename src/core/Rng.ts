/** 确定性随机：同一 seed 的事件序列可重放（结算 / 梦话 / 选项顺序） */

export interface RngStep {
  value: number;
  state: number;
}

/** mulberry32；value ∈ [0, 1) */
export function nextRandom(state: number): RngStep {
  let t = (state + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
  const value = ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  return { value, state: t };
}

/** 由任意字符串生成 32 位种子（FNV-1a） */
export function seedFrom(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function pickIndex(state: number, length: number): RngStep & { index: number } {
  const step = nextRandom(state);
  const index = length <= 0 ? 0 : Math.min(length - 1, Math.floor(step.value * length));
  return { ...step, index };
}

/** 确定性洗牌（Fisher-Yates） */
export function shuffle<T>(items: readonly T[], state: number): { items: T[]; state: number } {
  const out = items.slice();
  let s = state;
  for (let i = out.length - 1; i > 0; i--) {
    const step = nextRandom(s);
    s = step.state;
    const j = Math.floor(step.value * (i + 1));
    const a = out[i] as T;
    const b = out[j] as T;
    out[i] = b;
    out[j] = a;
  }
  return { items: out, state: s };
}
