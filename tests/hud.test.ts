import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { createNewSave } from '../src/data/SaveSchema';
import { formatHud, toHudVM } from '../src/domain/hud/HudVM';

const { bundle } = loadBundledConfigs('tt');
const NOW = 1_000_000;

describe('HUD 状态带（T-19）', () => {
  it('五维常驻：知识/亲密/品格/体魄/心情全部有值', () => {
    const save = createNewSave({ now: NOW, dayKey: 'd', appVersion: 'a', configVersion: 'c' });
    const vm = toHudVM(save, bundle.balance);
    expect(Object.keys(vm.stats).sort()).toEqual(['bond', 'character', 'knowledge', 'mood', 'vitality']);
    expect(vm.stats.vitality).toBe(50);
    const fmt = formatHud(vm);
    expect(fmt.vitality).toBe('50');
    expect(fmt.mood).toBe('70');
    expect(fmt.energy).toBe('100/100');
  });

  it('体魄非法值被 clamp 到配置上下限，不出现 NaN', () => {
    const save = createNewSave({ now: NOW, dayKey: 'd', appVersion: 'a', configVersion: 'c' });
    save.stats.vitality = 999;
    save.stats.mood = Number.NaN;
    save.energy.value = -5;
    const vm = toHudVM(save, bundle.balance);
    expect(vm.stats.vitality).toBe(100);
    expect(vm.stats.mood).toBe(0);
    expect(vm.energy.v).toBe(0);
  });

  it('只读派生：不修改存档', () => {
    const save = createNewSave({ now: NOW, dayKey: 'd', appVersion: 'a', configVersion: 'c' });
    const before = JSON.stringify(save);
    toHudVM(save, bundle.balance);
    expect(JSON.stringify(save)).toBe(before);
  });
});
