import type { EventEffects } from '../../core/configTypes';
import type { ItemConfig, ItemDef } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';
import { applyEffects, type EffectLimits } from '../story/effects';
import { stageAllows } from '../chore/chore';

/**
 * 商店（T-08）：价格、效果、限购全部来自 item.json；余额不足返回结构化错误，UI 负责提示。
 * 购买记录：当日计数写 counters.buyToday，历史总量写 flags["buyTotal_<id>"]。
 */

export type BuyReason = 'unknown' | 'stage' | 'coin' | 'limitDay' | 'limitTotal' | 'owned';

export function itemDef(cfg: ItemConfig, itemId: string): ItemDef | null {
  return cfg.items.find((i) => i.id === itemId) ?? null;
}

export function boughtToday(save: SaveV1, itemId: string): number {
  return save.counters.buyToday[itemId] ?? 0;
}

export function boughtTotal(save: SaveV1, itemId: string): number {
  const v = save.flags[`buyTotal_${itemId}`];
  return typeof v === 'number' ? v : 0;
}

export interface ShopEntry {
  item: ItemDef;
  unlocked: boolean;
  affordable: boolean;
  owned: boolean;
  dayLeft: number | null;
  totalLeft: number | null;
}

export function shopEntries(cfg: ItemConfig, save: SaveV1): ShopEntry[] {
  return cfg.items.map((item) => {
    const dayUsed = boughtToday(save, item.id);
    const totalUsed = boughtTotal(save, item.id);
    const dayLeft = item.limitPerDay === undefined ? null : Math.max(0, item.limitPerDay - dayUsed);
    const totalLeft = item.limitTotal === undefined ? null : Math.max(0, item.limitTotal - totalUsed);
    const owned = item.limitTotal !== undefined && totalUsed >= item.limitTotal;
    return {
      item,
      unlocked: stageAllows(item.minStage, save.stage),
      affordable: save.wallet.coin >= item.price,
      owned,
      dayLeft,
      totalLeft,
    };
  });
}

export type BuyResult =
  | { ok: true; save: SaveV1; item: ItemDef; applied: string[] }
  | { ok: false; reason: BuyReason };

export interface BuyInput {
  cfg: ItemConfig;
  save: SaveV1;
  itemId: string;
  limits: EffectLimits;
}

export function buyItem(input: BuyInput): BuyResult {
  const item = itemDef(input.cfg, input.itemId);
  if (!item) return { ok: false, reason: 'unknown' };
  if (!stageAllows(item.minStage, input.save.stage)) return { ok: false, reason: 'stage' };
  if (item.limitPerDay !== undefined && boughtToday(input.save, item.id) >= item.limitPerDay) {
    return { ok: false, reason: 'limitDay' };
  }
  if (item.limitTotal !== undefined && boughtTotal(input.save, item.id) >= item.limitTotal) {
    return { ok: false, reason: 'limitTotal' };
  }
  if (input.save.wallet.coin < item.price) return { ok: false, reason: 'coin' };

  const paid = structuredClone(input.save);
  paid.wallet.coin -= item.price;
  const effects = applyEffects(paid, item.effects as EventEffects, input.limits);
  const out = effects.save;
  out.counters.buyToday[item.id] = boughtToday(out, item.id) + 1;
  out.flags[`buyTotal_${item.id}`] = boughtTotal(out, item.id) + 1;
  if (item.type === 'book' && !out.inventory.books.includes(item.id)) {
    out.inventory.books.push(item.id);
  }
  return { ok: true, save: out, item, applied: effects.applied };
}

/** 结构化错误 → 文本键，UI 与测试共用同一映射 */
export function buyReasonKey(reason: BuyReason): string {
  switch (reason) {
    case 'coin':
      return 'shop.noCoin';
    case 'limitDay':
      return 'shop.limitDay';
    case 'limitTotal':
      return 'shop.limitTotal';
    case 'stage':
      return 'shop.stage';
    default:
      return 'shop.failed';
  }
}
