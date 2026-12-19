import { clamp, compactNumber, roundTo } from '../../core/Format';
import type { BalanceConfig } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';

export interface HudVM {
  day: number;
  stageKey: string;
  coin: number;
  energy: { v: number; max: number };
  stats: {
    knowledge: number;
    bond: number;
    character: number;
    vitality: number;
    mood: number;
  };
}

export interface HudFormat {
  knowledge: string;
  bond: string;
  character: string;
  vitality: string;
  mood: string;
  coin: string;
  energy: string;
}

/** HUD 只读派生（UI 不计算、不写存档） */
export function toHudVM(save: SaveV1, balance: BalanceConfig): HudVM {
  const max = balance.energy.max;
  return {
    day: Math.max(1, Math.floor(save.node)),
    stageKey: save.stage,
    coin: Math.max(0, Math.floor(save.wallet?.coin ?? 0)),
    energy: { v: Math.round(clamp(save.energy?.value ?? 0, 0, max)), max },
    stats: {
      knowledge: Math.max(0, Math.floor(save.stats?.knowledge ?? 0)),
      bond: Math.max(0, Math.floor(save.stats?.bond ?? 0)),
      character: Math.max(0, Math.floor(save.stats?.character ?? 0)),
      vitality: Math.round(clamp(save.stats?.vitality ?? balance.vitality.min, balance.vitality.min, balance.vitality.cap)),
      mood: roundTo(clamp(save.stats?.mood ?? 0, 0, 100), 1),
    },
  };
}

export function formatHud(vm: HudVM): HudFormat {
  return {
    knowledge: compactNumber(vm.stats.knowledge),
    bond: compactNumber(vm.stats.bond),
    character: compactNumber(vm.stats.character),
    vitality: String(vm.stats.vitality),
    mood: String(vm.stats.mood),
    coin: compactNumber(vm.coin),
    energy: `${vm.energy.v}/${vm.energy.max}`,
  };
}

export type HudStatKey = 'knowledge' | 'bond' | 'character' | 'vitality' | 'mood';

export interface HudDelta {
  key: HudStatKey;
  delta: number;
}

const STAT_KEYS: HudStatKey[] = ['knowledge', 'bond', 'character', 'vitality', 'mood'];

/**
 * 脏值刷新：只返回发生变化且非 0 的维度，供 HUD 飘字。
 * 不修改入参；prev 为 null 时视为首次渲染，不飘字。
 */
export function diffHud(prev: HudVM | null, next: HudVM): HudDelta[] {
  if (!prev) return [];
  const out: HudDelta[] = [];
  for (const key of STAT_KEYS) {
    const delta = Number((next.stats[key] - prev.stats[key]).toFixed(1));
    if (Math.abs(delta) >= 0.05) out.push({ key, delta });
  }
  return out;
}

