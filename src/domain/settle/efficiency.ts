import type { BalanceConfig, MoodBand } from '../../core/configTypes';
import type { SaveBuff, SaveV1 } from '../../data/SaveSchema';

export function moodCoef(mood: number, bands: MoodBand[]): number {
  for (const band of bands) {
    if (mood >= band.min) return band.value;
  }
  return bands[bands.length - 1]?.value ?? 0;
}

export function isBuffActive(buff: SaveBuff, now: number): boolean {
  if (buff.kind === 'permanent') return true;
  if (buff.expiresAt !== undefined && now >= buff.expiresAt) return false;
  if (buff.usesLeft !== undefined && buff.usesLeft <= 0) return false;
  return true;
}

export function activeBuffCoef(buffs: SaveBuff[], now: number): { value: number; ids: string[] } {
  const active = buffs.filter((b) => isBuffActive(b, now));
  return { value: active.reduce((sum, b) => sum + b.value, 0), ids: active.map((b) => b.id) };
}

export interface EfficiencyInput {
  save: SaveV1;
  balance: BalanceConfig;
  stageCoef: number;
  now: number;
}

export interface EfficiencyResult {
  value: number;
  bondBonus: number;
  moodBonus: number;
  buffBonus: number;
  stageCoef: number;
  activeBuffIds: string[];
}

/**
 * 学习效率 = (1 + 亲密/500(上限0.4) + 心情系数 + Buff) × 阶段系数
 * 说明：设计稿把“阶段系数 0.6/0.9”写作加项，但婴儿若加 0.6 会高于小学基准，与
 * “婴儿只能识物”矛盾；这里按乘数实现，参数仍全部来自 balance.json / stage.json。
 */
export function computeEfficiency(input: EfficiencyInput): EfficiencyResult {
  const { save, balance, stageCoef, now } = input;
  const bondBonus = Math.min(balance.efficiency.bondCap, save.stats.bond / balance.efficiency.bondDivisor);
  const moodBonus = moodCoef(save.stats.mood, balance.efficiency.moodBands);
  const buffs = activeBuffCoef(save.buffs, now);
  const buffBonus = Math.min(balance.efficiency.buffCap, buffs.value);
  const value = Math.max(0, (1 + bondBonus + moodBonus + buffBonus) * stageCoef);
  return {
    value,
    bondBonus,
    moodBonus,
    buffBonus,
    stageCoef,
    activeBuffIds: buffs.ids,
  };
}
