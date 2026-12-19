import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { createNewSave, type SaveV1 } from '../src/data/SaveSchema';
import { applyOutdoor, outdoorStatus, variantFor } from '../src/domain/outdoor/outdoor';

const { bundle } = loadBundledConfigs('tt');
const NOW = 1_000_000;

function newSave(over: Partial<SaveV1> = {}): SaveV1 {
  return Object.assign(
    createNewSave({ now: NOW, dayKey: '2026-12-18', appVersion: 'a', configVersion: 'c' }),
    over,
  );
}

describe('户外行动卡（T-18）', () => {
  it('婴儿期：推车晒太阳 20 精力 / 体魄 +6 / 心情 +12 / 亲密 +4', () => {
    const save = newSave();
    const status = outdoorStatus(save, bundle.outdoor);
    expect(status.ok).toBe(true);
    expect(status.variant?.stage).toBe('baby');

    const out = applyOutdoor({ save, config: bundle.outdoor, balance: bundle.balance });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.save.energy.value).toBe(80);
    expect(out.save.stats.vitality).toBe(56);
    expect(out.save.stats.mood).toBe(82);
    expect(out.save.stats.bond).toBe(4);
    expect(out.save.counters.outdoorToday).toBe(1);
    // 纯函数：入参不变
    expect(save.energy.value).toBe(100);
    expect(save.stats.vitality).toBe(50);
  });

  it('日限 1 次：第二次返回 cap', () => {
    const first = applyOutdoor({ save: newSave(), config: bundle.outdoor, balance: bundle.balance });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = applyOutdoor({ save: first.save, config: bundle.outdoor, balance: bundle.balance });
    expect(second).toEqual({ ok: false, reason: 'cap' });
  });

  it('精力不足 / 节点未解锁', () => {
    const poor = newSave();
    poor.energy.value = 10;
    expect(applyOutdoor({ save: poor, config: bundle.outdoor, balance: bundle.balance })).toEqual({
      ok: false,
      reason: 'energy',
    });

    const locked = newSave();
    locked.node = 0;
    expect(outdoorStatus(locked, bundle.outdoor)).toEqual({ ok: false, reason: 'locked', variant: bundle.outdoor.variants[0] });
  });

  it('幼儿园期使用户外玩耍 25 / 体魄 +8 / 心情 +15 / 亲密 +3', () => {
    const save = newSave({ stage: 'kindergarten' });
    save.node = 6;
    const variant = variantFor(bundle.outdoor, save.stage);
    expect(variant?.energyCost).toBe(25);
    const out = applyOutdoor({ save, config: bundle.outdoor, balance: bundle.balance });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.save.energy.value).toBe(75);
    expect(out.save.stats.vitality).toBe(58);
    expect(out.save.stats.mood).toBe(85);
    expect(out.save.stats.bond).toBe(3);
  });
});
