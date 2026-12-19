import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { createNewSave } from '../src/data/SaveSchema';
import { adGate, type AdGateContext } from '../src/domain/ad/adGate';
import { grantAdReward } from '../src/domain/ad/adReward';

const { bundle } = loadBundledConfigs('tt');
const energy = bundle.ad.placements.find((p) => p.id === 'energy')!;
const NOW = 1_000_000;

function ctx(over: Partial<AdGateContext> = {}): AdGateContext {
  return {
    platform: 'tt',
    policy: 'strict',
    enabled: true,
    silentMoment: false,
    silentBlock: true,
    node: 2,
    minNode: energy.minNode,
    dailyCap: energy.dailyCap,
    adTotal: 0,
    adById: {},
    globalDailyCap: bundle.ad.globalDailyCap,
    network: 'online',
    availability: 'ready',
    hideUntil: 0,
    now: NOW,
    ...over,
  };
}

describe('广告门禁（strict 单精力位）', () => {
  it('第 2 天且次数未用完 → 可见', () => {
    expect(adGate('energy', ctx())).toEqual({ visible: true });
  });

  it('首日禁广 / 次数用完 / 全局上限 → 不可见，reason 正确', () => {
    expect(adGate('energy', ctx({ node: 1 }))).toEqual({ visible: false, reason: 'node' });
    expect(adGate('energy', ctx({ adById: { energy: 2 } }))).toEqual({ visible: false, reason: 'cap' });
    expect(adGate('energy', ctx({ adTotal: 6 }))).toEqual({ visible: false, reason: 'cap' });
  });

  it('strict 关闭位在任何路径都不可见', () => {
    expect(adGate('chore_boost', ctx({ enabled: false }))).toEqual({ visible: false, reason: 'policy' });
    expect(adGate('energy', ctx({ policy: 'full' }))).toEqual({ visible: false, reason: 'policy' });
  });

  it('silentMoment / 离线 / 无填充 / 冷却 → 不可见', () => {
    expect(adGate('energy', ctx({ silentMoment: true }))).toEqual({ visible: false, reason: 'silent' });
    expect(adGate('energy', ctx({ network: 'offline' }))).toEqual({ visible: false, reason: 'offline' });
    expect(adGate('energy', ctx({ availability: 'unsupported' }))).toEqual({ visible: false, reason: 'unsupported' });
    expect(adGate('energy', ctx({ availability: 'error' }))).toEqual({ visible: false, reason: 'error' });
    expect(adGate('energy', ctx({ hideUntil: NOW + 1 }))).toEqual({ visible: false, reason: 'error' });
  });

  it('发奖：先计数后发奖、精力 clamp、第三次拒绝、纯函数', () => {
    const save = createNewSave({ now: NOW, dayKey: '2026-12-18', appVersion: 'a', configVersion: 'c' });
    save.energy.value = 90;
    const first = grantAdReward({ save, placement: energy, now: NOW, balance: bundle.balance, globalDailyCap: 6 });
    if (!first.ok) throw new Error('first');
    expect(first.save.counters.adById.energy).toBe(1);
    expect(first.save.energy.value).toBe(100);
    expect(first.energyAdded).toBe(10);
    expect(save.energy.value).toBe(90);

    const second = grantAdReward({ save: first.save, placement: energy, now: NOW, balance: bundle.balance, globalDailyCap: 6 });
    expect(second.ok).toBe(true);
    const third = grantAdReward({ save: second.ok ? second.save : first.save, placement: energy, now: NOW, balance: bundle.balance, globalDailyCap: 6 });
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.reason).toBe('cap');
  });

  it('只有 energy 类型发奖；其余类型 unsupported', () => {
    const save = createNewSave({ now: NOW, dayKey: '2026-12-18', appVersion: 'a', configVersion: 'c' });
    const chore = bundle.ad.placements.find((p) => p.id === 'chore_boost')!;
    const out = grantAdReward({ save, placement: chore, now: NOW, balance: bundle.balance, globalDailyCap: 6 });
    expect(out.ok).toBe(false);
  });
});
