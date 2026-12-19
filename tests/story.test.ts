import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { createNewSave, type SaveV1 } from '../src/data/SaveSchema';
import { evalConditions, readField } from '../src/domain/story/condEval';
import { applyEffects } from '../src/domain/story/effects';
import { runEvents } from '../src/domain/story/eventEngine';
import {
  advanceLine,
  availableChoices,
  chooseDialog,
  currentLineKey,
  isLastLine,
  startDialog,
} from '../src/domain/story/dialog';

const { bundle } = loadBundledConfigs('tt');
const NOW = 1_000_000;
const LIMITS = { vitality: bundle.balance.vitality, energyMax: bundle.balance.energy.max };

function newSave(over: Partial<SaveV1> = {}): SaveV1 {
  return Object.assign(
    createNewSave({ now: NOW, dayKey: '2026-12-18', appVersion: 'a', configVersion: 'c' }),
    over,
  );
}

describe('事件条件 DSL', () => {
  it('字段白名单读取：node/stage/energy/stats/flags/counters', () => {
    const save = newSave();
    save.flags.picked = true;
    save.counters.eventsToday = 2;
    expect(readField(save, 'node')).toBe(1);
    expect(readField(save, 'stage')).toBe('baby');
    expect(readField(save, 'energy')).toBe(100);
    expect(readField(save, 'stats.bond')).toBe(0);
    expect(readField(save, 'flags.picked')).toBe(true);
    expect(readField(save, 'counters.eventsToday')).toBe(2);
    expect(readField(save, 'unknown.x')).toBeUndefined();
  });

  it('八种操作符与失败原因', () => {
    const save = newSave();
    save.stats.bond = 5;
    save.flags.answer = 'yes';
    save.inventory.books = ['book_01'];
    const ok = evalConditions(save, [
      { field: 'stats.bond', op: '>=', value: 5 },
      { field: 'stats.bond', op: '!=', value: 0 },
      { field: 'flags.answer', op: '==', value: 'yes' },
      { field: 'stage', op: 'in', value: ['baby', 'kindergarten'] },
      { field: 'flags.answer', op: 'has', value: 'ye' },
    ]);
    expect(ok.ok).toBe(true);

    const bad = evalConditions(save, [
      { field: 'stats.bond', op: '>', value: 9 },
      { field: 'counters.eventsToday', op: '<', value: 0 },
    ]);
    expect(bad.ok).toBe(false);
    expect(bad.failed.map((f) => f.index)).toEqual([0, 1]);
    expect(bad.failed[0]?.actual).toBe(5);
  });
});

describe('事件引擎（配置驱动 / 可重放）', () => {
  it('进入节点触发一次性事件，写 flag、计数与事件队列', () => {
    const save = newSave();
    const run = runEvents({ save, config: bundle.event, timing: 'onEnterNode', dayKey: '2026-12-18', rngState: 7, limits: LIMITS });
    expect(run.triggered.map((t) => t.event.id)).toEqual(['ev_first_night']);
    expect(run.save.flags.ev_first_night).toBe(true);
    expect(run.save.counters.eventsToday).toBe(1);
    expect(run.save.counters.eventIdsToday).toContain('ev_first_night');
    expect(run.save.stats.bond).toBe(2);
    expect(run.triggered[0]?.event.dialogId).toBe('d_first_night');
    expect(run.save.counters.eventsToday).toBe(1);
    expect(save.counters.eventsToday).toBe(0);
  });

  it('once 事件同一天重进不再触发', () => {
    const first = runEvents({ save: newSave(), config: bundle.event, timing: 'onEnterNode', dayKey: 'd', rngState: 1, limits: LIMITS });
    const second = runEvents({ save: first.save, config: bundle.event, timing: 'onEnterNode', dayKey: 'd', rngState: 1, limits: LIMITS });
    expect(second.triggered).toHaveLength(0);
    expect(second.skipped.some((s) => s.id === 'ev_first_night' && s.reason === 'once')).toBe(true);
  });

  it('条件不满足时给出可读原因，不进入事件池', () => {
    const save = newSave();
    const run = runEvents({ save, config: bundle.event, timing: 'preSettle', dayKey: 'd', rngState: 2, limits: LIMITS });
    expect(run.triggered).toHaveLength(0);
    const moon = run.skipped.find((s) => s.id === 'ev_moon');
    expect(moon?.reason).toBe('cond');
    expect(moon?.detail).toContain('stats.bond');
  });

  it('条件满足后按权重触发 preSettle 事件', () => {
    const save = newSave();
    save.stats.bond = 6;
    const run = runEvents({ save, config: bundle.event, timing: 'preSettle', dayKey: 'd', rngState: 3, limits: LIMITS });
    expect(run.triggered.map((t) => t.event.id)).toEqual(['ev_moon']);
    expect(run.save.stats.mood).toBe(73);
  });

  it('同节点事件数上限与同事件去重', () => {
    const save = newSave({ stage: 'kindergarten' });
    save.node = 6;
    save.counters.eventsToday = 1;
    const cappedCfg = structuredClone(bundle.event);
    cappedCfg.limits.maxPerNode = 1;
    cappedCfg.events = cappedCfg.events.map((e) => (e.id === 'ev_night_door' ? { ...e, cond: [] } : e));
    const capped = runEvents({ save, config: cappedCfg, timing: 'preSettle', dayKey: 'd', rngState: 4, limits: LIMITS });
    expect(capped.triggered).toHaveLength(0);
    expect(capped.skipped.some((s) => s.reason === 'limit')).toBe(true);

    save.counters.eventsToday = 0;
    const once = runEvents({ save, config: bundle.event, timing: 'preSettle', dayKey: 'd', rngState: 5, limits: LIMITS });
    expect(once.triggered.map((t) => t.event.id)).toEqual(['ev_night_door']);
    const again = runEvents({ save: once.save, config: bundle.event, timing: 'preSettle', dayKey: 'd', rngState: 5, limits: LIMITS });
    expect(again.triggered).toHaveLength(0);
    expect(again.skipped.some((s) => s.id === 'ev_night_door' && s.reason === 'dupNode')).toBe(true);
  });

  it('同种子同结果（可重放）', () => {
    const save = newSave();
    save.stats.bond = 8;
    const a = runEvents({ save, config: bundle.event, timing: 'preSettle', dayKey: 'd', rngState: 99, limits: LIMITS });
    const b = runEvents({ save, config: bundle.event, timing: 'preSettle', dayKey: 'd', rngState: 99, limits: LIMITS });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('效果应用纯函数：不修改入参，体力/精力被 clamp', () => {
    const save = newSave();
    save.stats.vitality = 99;
    save.stats.mood = 98;
    save.energy.value = 99;
    const res = applyEffects(save, { vitality: 5, mood: 5, energy: 10, bond: 3 }, LIMITS);
    expect(res.save.stats.vitality).toBe(100);
    expect(res.save.stats.mood).toBe(100);
    expect(res.save.energy.value).toBe(100);
    expect(res.save.stats.bond).toBe(3);
    expect(save.stats.vitality).toBe(99);
    expect(save.stats.bond).toBe(0);
  });
});

describe('对话引擎（分支 / 条件 / 占位）', () => {
  it('逐行推进，最后一行出现选项', () => {
    const state = startDialog(bundle.dialog, 'd_first_night')!;
    expect(state.lineIndex).toBe(0);
    expect(currentLineKey(bundle.dialog, state)).toBe('dialog.d_first_night.l1');
    const next = advanceLine(bundle.dialog, state);
    expect(isLastLine(bundle.dialog, next)).toBe(true);
    const save = newSave();
    const choices = availableChoices(bundle.dialog, next, save);
    expect(choices.map((c) => c.id)).toEqual(['len', 'off']);
  });

  it('选项效果落到存档，点击后关闭（next=null）', () => {
    const state = advanceLine(bundle.dialog, startDialog(bundle.dialog, 'd_first_night')!);
    const save = newSave();
    const out = chooseDialog({ config: bundle.dialog, state, choiceId: 'len', save, limits: LIMITS });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.save.stats.bond).toBe(3);
    expect(out.next).toBeNull();
    expect(save.stats.bond).toBe(0);
  });

  it('不满足条件的选项不渲染，强行选择返回 cond', () => {
    const state = advanceLine(bundle.dialog, startDialog(bundle.dialog, 'd_moon')!);
    const save = newSave();
    expect(availableChoices(bundle.dialog, state, save).map((c) => c.id)).toEqual(['quiet']);
    const out = chooseDialog({ config: bundle.dialog, state, choiceId: 'yes', save, limits: LIMITS });
    expect(out).toEqual({ ok: false, reason: 'cond' });
  });

  it('next 支持对话链', () => {
    const config = {
      version: 'test',
      dialogs: [
        { id: 'a', lines: ['dialog.d_first_night.l1'], choices: [{ id: 'go', textKey: 'dialog.d_first_night.choice.len', effects: {}, next: 'b' }] },
        { id: 'b', lines: ['dialog.d_moon.l1'], choices: [] },
      ],
    };
    const state = startDialog(config, 'a')!;
    const out = chooseDialog({ config, state, choiceId: 'go', save: newSave(), limits: LIMITS });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.next).toEqual({ dialogId: 'b', lineIndex: 0 });
  });
});
