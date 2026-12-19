import { describe, expect, it } from 'vitest';
import { bundledRawConfigs, loadBundledConfigs } from '../src/data/ConfigStore';
import { validateConfigBundle } from '../src/data/ConfigValidator';

function clone(): any {
  return structuredClone(bundledRawConfigs);
}

describe('配置加载与校验器（13 张表）', () => {
  it('包内配置全量通过；ad strict 仅 energy 可达', () => {
    const result = validateConfigBundle(bundledRawConfigs, 'tt');
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    const { bundle } = loadBundledConfigs('tt');
    expect(bundle.ad.placements.filter((p) => p.enabled).map((p) => p.id)).toEqual(['energy']);
    expect(bundle.ad.placements).toHaveLength(7);
    expect(bundle.ad.placements.filter((p) => !p.enabled)).toHaveLength(6);
  });

  it('删除必填字段被拦截', () => {
    const raw = clone();
    delete raw.sleep.hitArea;
    const r = validateConfigBundle(raw, 'tt');
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toContain('sleep');
  });

  it('改错类型被拦截', () => {
    const raw = clone();
    raw.sleep.progress.need = '10';
    const r = validateConfigBundle(raw, 'tt');
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toContain('sleep.progress.need');
  });

  it('断引用：event.dialogId / book.id / album.templatePool 均被拦截', () => {
    const e = clone();
    e.event.events[0].dialogId = 'd_missing';
    expect(validateConfigBundle(e, 'tt').errors.join()).toContain('dialogId');

    const b = clone();
    b.item.items = b.item.items.filter((i: any) => i.id !== 'book_01');
    expect(validateConfigBundle(b, 'tt').errors.join()).toContain('book_01');

    const a = clone();
    a.album.rules[0].templatePool = ['nope'];
    expect(validateConfigBundle(a, 'tt').errors.join()).toContain('templatePool');
  });

  it('platform.active 与 target 不一致直接失败；启用广告位缺 adUnitId 失败', () => {
    const raw = clone();
    raw.platform.active = 'wx';
    expect(validateConfigBundle(raw, 'tt').errors.join()).toContain("platform.active");

    const noUnit = clone();
    delete noUnit.platform.tt.adUnitId.energy;
    expect(validateConfigBundle(noUnit, 'tt').errors.join()).toContain('adUnitId.energy');
  });

  it('strict 下启用第二个广告位 / 改 policy 均失败', () => {
    const raw = clone();
    raw.ad.placements[1].enabled = true;
    expect(validateConfigBundle(raw, 'tt').ok).toBe(false);

    const full = clone();
    full.ad.policy = 'full';
    expect(validateConfigBundle(full, 'tt').errors.join()).toContain('ad.policy');
  });

  it('文本键缺失/非法占位符/打断选项无唯一正确答案均失败', () => {
    const missing = clone();
    missing.sleep.text.title = 'sleep.no_such_key';
    expect(validateConfigBundle(missing, 'tt').errors.join()).toContain('文本键不存在');

    const badPlaceholder = clone();
    badPlaceholder.text.entries['sleep.hint'].zh = '摸 {mystery} 下';
    expect(validateConfigBundle(badPlaceholder, 'tt').errors.join()).toContain('非法占位符');

    const noCorrect = clone();
    noCorrect.sleep.interrupt.options.forEach((o: any) => (o.correct = false));
    expect(validateConfigBundle(noCorrect, 'tt').errors.join()).toContain('恰好 1 个 correct');
  });

  it('sleep.cost 与 balance.energy.sleepCost 不一致被拦截', () => {
    const raw = clone();
    raw.sleep.cost.energy = 99;
    expect(validateConfigBundle(raw, 'tt').errors.join()).toContain('balance.energy.sleepCost');
  });

  it('MVP 阶段门槛填 vitality 被拦截（架构 §8.1）', () => {
    const raw = clone();
    raw.stage.stages[0].thresholds.vitality = 40;
    expect(validateConfigBundle(raw, 'tt').errors.join()).toContain('MVP 门槛不填体魄');
  });
});
