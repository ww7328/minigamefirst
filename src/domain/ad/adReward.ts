import type { BalanceConfig, AdPlacement } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';

export interface AdRewardInput {
  save: SaveV1;
  placement: AdPlacement;
  now: number;
  balance: BalanceConfig;
  globalDailyCap: number;
}

export type AdRewardOutput =
  | { ok: true; save: SaveV1; energyAdded: number }
  | { ok: false; reason: 'cap' | 'unsupported' };

/**
 * 发奖幂等（架构 §9.3）：先计数、再发奖、立即由调用方写档。
 * 最坏情况崩溃是“少发一次”，绝不会“多刷一次”。
 */
export function grantAdReward(input: AdRewardInput): AdRewardOutput {
  const { save, placement, balance, globalDailyCap } = input;
  if (placement.reward.type !== 'energy') return { ok: false, reason: 'unsupported' };
  const used = save.counters.adById[placement.id] ?? 0;
  if (used >= placement.dailyCap) return { ok: false, reason: 'cap' };
  if (save.counters.adTotal >= globalDailyCap) return { ok: false, reason: 'cap' };

  const out = structuredClone(save);
  // 先计数
  out.counters.adTotal += 1;
  out.counters.adById[placement.id] = (out.counters.adById[placement.id] ?? 0) + 1;

  // 再发奖（clamp 到上限，溢出丢弃）
  const before = out.energy.value;
  out.energy.value = Math.min(balance.energy.max, out.energy.value + placement.reward.value);
  out.updatedAt = input.now;
  out.lastActiveAt = input.now;
  return { ok: true, save: out, energyAdded: out.energy.value - before };
}
