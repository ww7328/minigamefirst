import type { EventEffects, StatKey } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';

const STAT_KEYS: StatKey[] = ['bond', 'knowledge', 'vitality', 'mood', 'character'];
const ANCHOR_CAP = 50;

export interface EffectLimits {
  vitality: { min: number; cap: number };
  energyMax: number;
}

export interface EffectResult {
  save: SaveV1;
  applied: string[];
}

/**
 * 事件效果应用（纯函数）：不修改入参，返回新存档。
 * 数值边界统一在这里收口，避免事件配置把存档写坏。
 */
export function applyEffects(save: SaveV1, effects: EventEffects, limits: EffectLimits): EffectResult {
  const out = structuredClone(save);
  const applied: string[] = [];

  for (const key of STAT_KEYS) {
    const delta = effects[key];
    if (typeof delta !== 'number') continue;
    out.stats[key] += delta;
    applied.push(`${key}${delta >= 0 ? '+' : ''}${delta}`);
  }
  if (effects.stats) {
    for (const key of STAT_KEYS) {
      const delta = effects.stats[key];
      if (typeof delta !== 'number') continue;
      out.stats[key] += delta;
      applied.push(`stats.${key}${delta >= 0 ? '+' : ''}${delta}`);
    }
  }
  if (typeof effects.coin === 'number') {
    out.wallet.coin += effects.coin;
    applied.push(`coin${effects.coin >= 0 ? '+' : ''}${effects.coin}`);
  }
  if (typeof effects.energy === 'number') {
    out.energy.value += effects.energy;
    applied.push(`energy${effects.energy >= 0 ? '+' : ''}${effects.energy}`);
  }
  if (effects.flags) {
    for (const [key, value] of Object.entries(effects.flags)) {
      out.flags[key] = value;
      applied.push(`flags.${key}`);
    }
  }
  if (effects.anchor) {
    out.anchors.push({
      id: effects.anchor.id,
      type: effects.anchor.type,
      value: effects.anchor.value ?? '',
      node: out.node,
    });
    if (out.anchors.length > ANCHOR_CAP) out.anchors.splice(0, out.anchors.length - ANCHOR_CAP);
    applied.push(`anchor.${effects.anchor.id}`);
  }
  if (effects.item) {
    if (effects.item.id === 'candy') out.inventory.candy += effects.item.n;
    else if (effects.item.id === 'ball') out.inventory.ball += effects.item.n;
    else if (!out.inventory.books.includes(effects.item.id)) out.inventory.books.push(effects.item.id);
    applied.push(`item.${effects.item.id}${effects.item.n >= 0 ? '+' : ''}${effects.item.n}`);
  }

  out.stats.mood = Math.max(0, Math.min(100, out.stats.mood));
  out.stats.vitality = Math.round(
    Math.max(limits.vitality.min, Math.min(limits.vitality.cap, out.stats.vitality)),
  );
  out.stats.bond = Math.max(0, Math.floor(out.stats.bond));
  out.stats.knowledge = Math.max(0, Math.floor(out.stats.knowledge));
  out.stats.character = Math.max(0, Math.floor(out.stats.character));
  out.wallet.coin = Math.max(0, Math.floor(out.wallet.coin));
  out.energy.value = Math.round(Math.max(0, Math.min(limits.energyMax, out.energy.value)));

  return { save: out, applied };
}
