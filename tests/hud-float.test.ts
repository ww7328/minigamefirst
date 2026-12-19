import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { createNewSave } from '../src/data/SaveSchema';
import { diffHud, toHudVM } from '../src/domain/hud/HudVM';

const { bundle } = loadBundledConfigs('tt');

function vmOf(patch: Partial<ReturnType<typeof createNewSave>['stats']> = {}, energy = 100) {
  const save = createNewSave({ now: 1, dayKey: '2026-12-18', appVersion: 'a', configVersion: 'c' });
  Object.assign(save.stats, patch);
  save.energy.value = energy;
  return toHudVM(save, bundle.balance);
}

describe('HUD 脏值刷新与飘字（T-19）', () => {
  it('首次渲染不飘字', () => {
    expect(diffHud(null, vmOf())).toEqual([]);
  });

  it('只返回变化维度，且正负号正确', () => {
    const prev = vmOf({ bond: 10, knowledge: 20, vitality: 50, mood: 60, character: 5 });
    const next = vmOf({ bond: 12, knowledge: 20, vitality: 46, mood: 63.5, character: 5 });
    expect(diffHud(prev, next)).toEqual([
      { key: 'bond', delta: 2 },
      { key: 'vitality', delta: -4 },
      { key: 'mood', delta: 3.5 },
    ]);
  });

  it('无变化或变化小于 0.05 时不飘字', () => {
    const prev = vmOf({ mood: 60 });
    const next = vmOf({ mood: 60.04 });
    expect(diffHud(prev, next)).toEqual([]);
  });

  it('五维常驻：HudVM 始终给出 5 个维度，且 clamp 体魄 0–100', () => {
    const vm = vmOf({ vitality: 999 });
    expect(Object.keys(vm.stats).sort()).toEqual(['bond', 'character', 'knowledge', 'mood', 'vitality']);
    expect(vm.stats.vitality).toBe(100);
    const low = vmOf({ vitality: -20 });
    expect(low.stats.vitality).toBe(0);
  });

  it('diffHud 不修改入参', () => {
    const prev = vmOf({ bond: 1 });
    const next = vmOf({ bond: 9 });
    const snapshot = JSON.stringify(prev);
    diffHud(prev, next);
    expect(JSON.stringify(prev)).toBe(snapshot);
  });
});
