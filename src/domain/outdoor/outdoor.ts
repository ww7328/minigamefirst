import type { BalanceConfig, OutdoorConfig, OutdoorVariant } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';

export type OutdoorReason = 'locked' | 'cap' | 'energy' | 'stage';

export interface OutdoorStatus {
  ok: boolean;
  reason?: OutdoorReason;
  variant?: OutdoorVariant;
}

export interface OutdoorOutcome {
  variant: OutdoorVariant;
  energyCost: number;
  vitality: number;
  mood: number;
  bond: number;
}

export type OutdoorResult =
  | { ok: true; save: SaveV1; outcome: OutdoorOutcome }
  | { ok: false; reason: OutdoorReason };

export function variantFor(config: OutdoorConfig, stage: string): OutdoorVariant | undefined {
  return config.variants.find((v) => v.stage === stage);
}

/** 行动卡可用性（只读，不修改存档） */
export function outdoorStatus(save: SaveV1, config: OutdoorConfig): OutdoorStatus {
  const variant = variantFor(config, save.stage);
  if (!variant) return { ok: false, reason: 'stage' };
  if (save.node < config.unlockNode) return { ok: false, reason: 'locked', variant };
  if (save.counters.outdoorToday >= config.dailyCap) return { ok: false, reason: 'cap', variant };
  if (save.energy.value < variant.energyCost) return { ok: false, reason: 'energy', variant };
  return { ok: true, variant };
}

/**
 * 户外行动（纯函数）：扣精力、涨体魄/心情/亲密，日限 1 次。
 * 婴儿期为推车晒太阳，幼儿园为户外玩耍（配置驱动，不写魔法数字）。
 */
export function applyOutdoor(input: { save: SaveV1; config: OutdoorConfig; balance: BalanceConfig }): OutdoorResult {
  const status = outdoorStatus(input.save, input.config);
  if (!status.ok || !status.variant) return { ok: false, reason: status.reason ?? 'stage' };
  const variant = status.variant;
  const out = structuredClone(input.save);
  out.energy.value = Math.max(0, out.energy.value - variant.energyCost);
  out.stats.vitality = Math.round(
    Math.max(input.balance.vitality.min, Math.min(input.balance.vitality.cap, out.stats.vitality + variant.vitality)),
  );
  out.stats.mood = Math.round(Math.max(0, Math.min(100, out.stats.mood + variant.mood)));
  out.stats.bond = Math.max(0, Math.floor(out.stats.bond + variant.bond));
  out.counters.outdoorToday += 1;
  return {
    ok: true,
    save: out,
    outcome: {
      variant,
      energyCost: variant.energyCost,
      vitality: variant.vitality,
      mood: variant.mood,
      bond: variant.bond,
    },
  };
}
