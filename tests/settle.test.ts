import { describe, expect, it } from 'vitest';
import { shiftDayKey } from '../src/core/TimeUtil';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { createNewSave, type SaveV1 } from '../src/data/SaveSchema';
import { computeEfficiency } from '../src/domain/settle/efficiency';
import { checkThreshold } from '../src/domain/settle/threshold';
import { gradeFor } from '../src/domain/settle/grade';
import { rolloverDay, settle } from '../src/domain/settle/settle';
import { toHudVM, formatHud } from '../src/domain/hud/HudVM';

const { bundle } = loadBundledConfigs('tt');
const DAY = '2026-12-18';
const NOW = new Date(2026, 11, 18, 21, 0).getTime();

function newSave(): SaveV1 {
  return createNewSave({
    now: NOW,
    dayKey: DAY,
    appVersion: '0.1.0',
    configVersion: bundle.app.configVersion,
    seed: 99,
  });
}

function settleSleep(save: SaveV1, dayKey = DAY, now = NOW) {
  const out = settle({ save, mode: 'sleep', now, dayKey, balance: bundle.balance, stage: bundle.stage, sleep: bundle.sleep });
  if (!out.ok) throw new Error(out.reason);
  return out;
}

describe('结算内核（纯函数 / 可重放）', () => {
  it('哄睡结算：心情 -15 +4、精力 -15、亲密 +2、糖果 +1、节点 +1', () => {
    const save = newSave();
    const { save: next, report } = settleSleep(save);

    expect(save.node).toBe(1); // 入参不被修改
    expect(next.node).toBe(2);
    expect(next.energy.value).toBe(85);
    expect(next.stats.mood).toBe(59);
    expect(next.stats.bond).toBe(2);
    expect(next.inventory.candy).toBe(1);
    expect(next.lastSettleDayKey).toBe(DAY);
    expect(next.buffs.map((b) => b.id)).toContain('sleep_steady');
    expect(report.mode).toBe('sleep');
    expect(report.grade).toBe('C');
  });

  it('同一天重复结算被拒绝（1 日 1 节点幂等）', () => {
    const first = settleSleep(newSave());
    const again = settle({ save: first.save, mode: 'sleep', now: NOW + 1000, dayKey: DAY, balance: bundle.balance, stage: bundle.stage, sleep: bundle.sleep });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.reason).toBe('alreadySettled');
  });

  it('同一输入重放 100 次结果完全一致', () => {
    const input = newSave();
    const snapshot = JSON.stringify(input);
    const base = JSON.stringify(settleSleep(input));
    expect(JSON.stringify(input)).toBe(snapshot);
    for (let i = 0; i < 100; i++) expect(JSON.stringify(settleSleep(input))).toBe(base);
  });

  it('skip 模式：收益 0、扣 20 精力、节点仍 +1、连续天数清零', () => {
    const save = newSave();
    save.meta.sleepStreak = 4;
    save.meta.lastSleepDayKey = '2026-12-17';
    const out = settle({ save, mode: 'skip', now: NOW, dayKey: DAY, balance: bundle.balance, stage: bundle.stage, sleep: bundle.sleep });
    if (!out.ok) throw new Error(out.reason);
    expect(out.save.node).toBe(2);
    expect(out.save.energy.value).toBe(80);
    expect(out.save.inventory.candy).toBe(0);
    expect(out.save.stats.bond).toBe(0);
    expect(out.save.meta.sleepStreak).toBe(0);
    expect(out.save.buffs.some((b) => b.id === 'sleep_steady')).toBe(false);
  });

  it('连续 7 天哄睡：亲密 +10 且永久 Buff「作息规律」只发一次', () => {
    let save = newSave();
    for (let i = 0; i < 7; i++) {
      const dayKey = shiftDayKey(DAY, i);
      const now = NOW + i * 86_400_000;
      save = rolloverDay(save, dayKey, bundle.balance.energy.max);
      const out = settleSleep(save, dayKey, now);
      save = out.save;
      if (i < 6) expect(out.report.streakRewarded).toBe(false);
      else {
        expect(out.report.sleepStreak).toBe(7);
        expect(out.report.streakRewarded).toBe(true);
        expect(out.report.routineBuffAdded).toBe(true);
        expect(out.report.bondDelta).toBe(12); // 2 + 10
      }
    }
    expect(save.meta.sleepStreak).toBe(7);
    expect(save.buffs.filter((b) => b.id === 'routine')).toHaveLength(1);

    // 第 8 天不再重复发 10 亲密
    const day8 = shiftDayKey(DAY, 7);
    save = rolloverDay(save, day8, bundle.balance.energy.max);
    const out8 = settleSleep(save, day8, NOW + 7 * 86_400_000);
    expect(out8.report.streakRewarded).toBe(false);
    expect(out8.report.bondDelta).toBe(2);
  });

  it('断签后连续天数从 1 重新开始', () => {
    const save = newSave();
    save.meta.sleepStreak = 6;
    save.meta.lastSleepDayKey = '2026-12-15'; // 隔了两天
    const out = settleSleep(save);
    expect(out.report.sleepStreak).toBe(1);
    expect(out.report.streakRewarded).toBe(false);
  });

  it('vitality 写入后 clamp 0–100，溢出丢弃', () => {
    const hi = newSave();
    hi.stats.vitality = 120;
    expect(settleSleep(hi).save.stats.vitality).toBe(100);
    const lo = newSave();
    lo.stats.vitality = -5;
    expect(settleSleep(lo).save.stats.vitality).toBe(0);
  });

  it('效率公式与配置参数：改 JSON 立即生效；心情分档、亲密上限、Buff 上限', () => {
    const save = newSave();
    save.stats.bond = 10_000; // 触发 0.4 上限
    save.stats.mood = 80;
    const base = computeEfficiency({ save, balance: bundle.balance, stageCoef: 0.9, now: NOW });
    expect(base.bondBonus).toBe(0.4);
    expect(base.moodBonus).toBe(0.1);
    expect(base.value).toBeCloseTo((1 + 0.4 + 0.1) * 0.9, 6);

    const tuned = structuredClone(bundle.balance);
    tuned.efficiency.moodBands = [{ min: 0, value: 0.5 }];
    const changed = computeEfficiency({ save, balance: tuned, stageCoef: 0.9, now: NOW });
    expect(changed.moodBonus).toBe(0.5);
    expect(changed.value).toBeGreaterThan(base.value);

    save.buffs = [
      { id: 'a', kind: 'permanent', value: 0.2 },
      { id: 'b', kind: 'permanent', value: 0.2 },
    ];
    const capped = computeEfficiency({ save, balance: bundle.balance, stageCoef: 1, now: NOW });
    expect(capped.buffBonus).toBe(bundle.balance.efficiency.buffCap);
  });

  it('共读动作按效率产出知识；安稳睡眠 Buff 首次共读消耗 1 次', () => {
    const save = newSave();
    save.buffs = [{ id: 'sleep_steady', kind: 'timed', expiresAt: NOW + 3_600_000, usesLeft: 1, value: 0.2 }];
    const out = settle({
      save,
      mode: 'sleep',
      now: NOW,
      dayKey: DAY,
      balance: bundle.balance,
      stage: bundle.stage,
      sleep: bundle.sleep,
      actions: [{ type: 'read', bookId: 'book_01', baseKnowledge: 100, multiplier: 2 }],
    });
    if (!out.ok) throw new Error(out.reason);
    expect(out.report.knowledgeGain).toBeGreaterThan(100);
    // 今晚哄睡会续上“次日 Buff”，所以最终仍是 1 次可用
    expect(out.save.buffs.find((b) => b.id === 'sleep_steady')!.usesLeft).toBe(1);

    const skipSave = newSave();
    skipSave.buffs = [{ id: 'sleep_steady', kind: 'timed', expiresAt: NOW + 3_600_000, usesLeft: 1, value: 0.2 }];
    const skipped = settle({
      save: skipSave,
      mode: 'skip',
      now: NOW,
      dayKey: DAY,
      balance: bundle.balance,
      stage: bundle.stage,
      sleep: bundle.sleep,
      actions: [{ type: 'read', bookId: 'book_01', baseKnowledge: 100 }],
    });
    if (!skipped.ok) throw new Error(skipped.reason);
    expect(skipped.save.buffs.find((b) => b.id === 'sleep_steady')!.usesLeft).toBe(0);
  });

  it('门槛与评级：全达标 A，超额 S，达标不足 C', () => {
    const baby = bundle.stage.stages[0];
    expect(checkThreshold({ bond: 25, knowledge: 40, vitality: 0, mood: 50, character: 0 }, baby).allMet).toBe(true);
    expect(gradeFor({ bond: 25, knowledge: 40, vitality: 0, mood: 50, character: 0 }, baby, bundle.balance).grade).toBe('A');
    expect(gradeFor({ bond: 30, knowledge: 50, vitality: 0, mood: 50, character: 0 }, baby, bundle.balance).grade).toBe('S');
    expect(gradeFor({ bond: 0, knowledge: 0, vitality: 0, mood: 50, character: 0 }, baby, bundle.balance).grade).toBe('C');
  });

  it('rolloverDay 只重置精力与日计数，不推进节点', () => {
    const save = newSave();
    save.node = 4;
    save.counters.adTotal = 3;
    save.counters.adById = { energy: 2 };
    save.energy.value = 10;
    const next = rolloverDay(save, shiftDayKey(DAY, 1), bundle.balance.energy.max);
    expect(next.node).toBe(4);
    expect(next.energy.value).toBe(100);
    expect(next.counters.adTotal).toBe(0);
    expect(next.counters.dayKey).toBe(shiftDayKey(DAY, 1));
  });
});

describe('HUD 派生（只读 VM）', () => {
  it('clamp / 格式 / 字段兜底', () => {
    const save = newSave();
    save.stats.vitality = 140;
    save.stats.mood = 78.26;
    save.stats.knowledge = 1234;
    save.wallet.coin = 0;
    save.energy.value = 130;
    const vm = toHudVM(save, bundle.balance);
    expect(vm.stats.vitality).toBe(100);
    expect(vm.stats.mood).toBe(78.3);
    expect(vm.energy.v).toBe(100);
    const fmt = formatHud(vm);
    expect(fmt.knowledge).toBe('1.2k');
    expect(fmt.mood).toBe('78.3');
    expect(fmt.vitality).toBe('100');
    expect(fmt.energy).toBe('100/100');

    const broken = structuredClone(save) as unknown as Record<string, unknown>;
    broken.stats = {};
    const vm2 = toHudVM(broken as unknown as SaveV1, bundle.balance);
    expect(vm2.stats.vitality).toBe(0);
    expect(vm2.stats.knowledge).toBe(0);
  });
});
