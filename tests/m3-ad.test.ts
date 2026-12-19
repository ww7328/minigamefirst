import { describe, expect, it } from 'vitest';
import { adGate, type AdGateContext } from '../src/domain/ad/adGate';
import { grantAdReward } from '../src/domain/ad/adReward';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { createNewSave } from '../src/data/SaveSchema';

const bundle = loadBundledConfigs('tt').bundle;
const NOW = 1_800_000_000_000;

function ctx(over: Partial<AdGateContext> = {}): AdGateContext {
  return {
    platform: 'tt',
    policy: 'strict',
    enabled: true,
    silentMoment: false,
    silentBlock: true,
    node: 2,
    minNode: 2,
    dailyCap: 1,
    adTotal: 0,
    adById: {},
    globalDailyCap: 1,
    network: 'online',
    availability: 'ready',
    hideUntil: 0,
    now: NOW,
    ...over,
  };
}

describe('广告门禁（M3）', () => {
  it('唯一 energy 位默认日限 1，配置上限 2', () => {
    const energy = bundle.ad.placements.find((p) => p.id === 'energy');
    expect(energy?.enabled).toBe(true);
    expect(energy?.dailyCap).toBe(1);
    expect(energy?.dailyCap).toBeLessThanOrEqual(2);
    expect(bundle.ad.placements.filter((p) => p.enabled).length).toBe(1);
    expect(bundle.ad.placements.filter((p) => p.id !== 'energy').every((p) => p.enabled === false)).toBe(true);
  });

  it('三层不可达：配置关闭 / 非 energy 不可用 / 门禁拒绝', () => {
    expect(adGate('energy', ctx({ enabled: false })).visible).toBe(false);
    expect(adGate('energy', ctx({ policy: 'full' })).visible).toBe(false);
    expect(adGate('energy', ctx({ availability: 'unsupported' })).visible).toBe(false);
    expect(adGate('energy', ctx({ network: 'offline' })).visible).toBe(false);
    expect(adGate('energy', ctx({ availability: 'error' })).visible).toBe(false);
    expect(adGate('energy', ctx({ node: 1 })).visible).toBe(false);
    expect(adGate('energy', ctx({ adById: { energy: 1 } })).visible).toBe(false);
    expect(adGate('energy', ctx({ adTotal: 1 })).visible).toBe(false);
    expect(adGate('energy', ctx({ silentMoment: true })).visible).toBe(false);
    expect(adGate('energy', ctx()).visible).toBe(true);
  });

  it('发奖先计数、按日上限幂等、精力溢出丢弃', () => {
    const save = createNewSave({ now: NOW, dayKey: '2026-12-19', appVersion: 't', configVersion: '1' });
    const placement = bundle.ad.placements.find((p) => p.id === 'energy');
    if (!placement) throw new Error('energy 缺失');
    const first = grantAdReward({
      save: { ...save, energy: { value: 90 } },
      placement,
      now: NOW,
      balance: bundle.balance,
      globalDailyCap: bundle.ad.globalDailyCap,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.energyAdded).toBe(10);
    expect(first.save.counters.adById.energy).toBe(1);
    const second = grantAdReward({
      save: first.save,
      placement,
      now: NOW,
      balance: bundle.balance,
      globalDailyCap: bundle.ad.globalDailyCap,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe('cap');
  });
});
