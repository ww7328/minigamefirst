import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import {
  answerInterrupt,
  applyGesture,
  createSleepSession,
  interruptRemainingMs,
  judgeGesture,
  pauseSleep,
  resumeSleep,
  sessionElapsedMs,
  tickSleep,
  type GestureAttempt,
  type HitRect,
  type SleepSessionState,
} from '../src/domain/sleep/sleepJudge';

const cfg = loadBundledConfigs('tt').bundle.sleep;
const HIT: HitRect = { x: 200, y: 300, w: 350, h: 600 };
const CHAR_H = 600;

function makeAttempt(start: number, opts: { dy?: number; dur?: number; x?: number; y?: number } = {}): GestureAttempt {
  const x = opts.x ?? 375;
  const y = opts.y ?? 500;
  const dy = opts.dy ?? -250;
  const dur = opts.dur ?? 1200;
  return { down: { t: start, x, y }, moves: [{ t: start + dur / 2, x, y: y + dy / 2 }], up: { t: start + dur, x, y: y + dy } };
}

function pat(state: SleepSessionState, start: number, opts?: Parameters<typeof makeAttempt>[1]) {
  return applyGesture(state, makeAttempt(start, opts), cfg, HIT, CHAR_H);
}

function answerCorrect(state: SleepSessionState, at: number): SleepSessionState {
  const correct = cfg.interrupt.options.find((o) => o.correct)!;
  return answerInterrupt(state, correct.id, at, cfg).state;
}

describe('哄睡判定内核（M0 生死线）', () => {
  it('10 次有效抚摸在 12–20s 内完成，且不误判', () => {
    let state = createSleepSession(cfg, { tutorial: false, stage: 'baby', now: 0, seed: 7 });
    let t = 0;
    for (let i = 1; i <= 10; i++) {
      const applied = pat(state, t);
      state = applied.state;
      expect(applied.result.ok).toBe(true);
      if (state.status === 'interrupted') state = answerCorrect(state, t + 1500);
      t += 1500;
    }
    expect(state.status).toBe('done');
    expect(state.progress).toBe(10);
    const elapsed = sessionElapsedMs(state, t);
    expect(elapsed).toBeGreaterThanOrEqual(12_000);
    expect(elapsed).toBeLessThanOrEqual(20_000);
    expect(state.pats.filter((p) => p.durationMs >= cfg.gesture.minMs && p.durationMs <= cfg.gesture.maxMs)).toHaveLength(10);
  });

  it('连续快速划动（>3 次/秒）不被判为有效抚摸', () => {
    let state = createSleepSession(cfg, { tutorial: false, stage: 'baby', now: 0, seed: 1 });
    const verdicts: string[] = [];
    for (let i = 0; i < 4; i++) {
      const applied = pat(state, i * 150, { dur: 120, dy: -260 });
      state = applied.state;
      verdicts.push(applied.result.verdict);
    }
    expect(state.progress).toBe(0);
    expect(verdicts).toContain('tooShort');
    expect(verdicts[3]).toBe('tooFast');
  });

  it('第 3/6/9 下触发打断；选错只掉 1 格、不重来、不循环触发', () => {
    let state = createSleepSession(cfg, { tutorial: false, stage: 'baby', now: 0, seed: 3 });
    let t = 0;
    const wrong = cfg.interrupt.options.find((o) => !o.correct)!;
    const interrupts: number[] = [];

    for (let i = 1; i <= 13; i++) {
      const applied = pat(state, t);
      state = applied.state;
      expect(applied.result.ok).toBe(true);
      if (state.status === 'interrupted') {
        interrupts.push(state.interrupt!.milestone);
        if (state.progress === 3) {
          const answered = answerInterrupt(state, wrong.id, t + 1400, cfg);
          state = answered.state;
          expect(answered.outcome).toBe('wrong');
          expect(state.progress).toBe(2); // 3 → 2，不归零、不重来
          expect(state.status).toBe('running');
        } else {
          state = answerCorrect(state, t + 1400);
        }
        // 第 3 下已经触发过，回到 3 时不得再次弹打断
        if (state.progress === 3) {
          const again = pat(state, t + 1500);
          state = again.state;
          expect(state.status).toBe('running');
          t += 1500;
        }
      }
      t += 1500;
      if (state.status === 'done') break;
    }
    expect(interrupts).toEqual([3, 6, 9]);
    expect(state.status).toBe('done');
    expect(state.progress).toBe(10);
    expect(state.pats.length).toBeGreaterThan(10); // 选错 → 多摸一下，而不是重开
  });

  it('超时按选错处理：进度 -1 且继续', () => {
    let state = createSleepSession(cfg, { tutorial: false, stage: 'baby', now: 0, seed: 5 });
    for (let i = 0; i < 3; i++) state = pat(state, i * 1500).state;
    expect(state.status).toBe('interrupted');
    const deadline = state.interrupt!.deadlineAt;
    const timed = tickSleep(state, deadline + 1, cfg);
    expect(timed.outcome).toBe('timeout');
    expect(timed.state.progress).toBe(2);
    expect(timed.state.interrupt).toBeNull();
  });

  it('切后台暂停倒计时，切回后继续（验收 3）', () => {
    let state = createSleepSession(cfg, { tutorial: false, stage: 'baby', now: 0, seed: 9 });
    for (let i = 0; i < 3; i++) state = pat(state, i * 1500).state;
    const deadline = state.interrupt!.deadlineAt;
    state = pauseSleep(state, deadline - 200);
    expect(interruptRemainingMs(state, deadline + 10_000)).toBe(200); // 暂停期间不扣
    expect(tickSleep(state, deadline + 10_000, cfg).outcome).toBe('none');
    state = resumeSleep(state, deadline + 10_000);
    expect(tickSleep(state, deadline + 10_000 + 100, cfg).outcome).toBe('none');
    const timed = tickSleep(state, deadline + 10_000 + 250, cfg);
    expect(timed.outcome).toBe('timeout');
  });

  it('新手引导只需 3 下，且最后一下直接完成、不再弹打断', () => {
    let state = createSleepSession(cfg, { tutorial: true, stage: 'baby', now: 0, seed: 11 });
    for (let i = 0; i < 3; i++) state = pat(state, i * 1500).state;
    expect(state.need).toBe(cfg.progress.tutorialNeed);
    expect(state.status).toBe('done');
    expect(state.progress).toBe(3);
    expect(state.interrupt).toBeNull();
  });

  it('手势判定：热区/纵向/时长/幅度分别拦截', () => {
    const judge = (a: GestureAttempt, times: number[] = []) => judgeGesture(a, cfg, HIT, CHAR_H, times).verdict;
    expect(judge(makeAttempt(0, { x: 10, y: 10 }))).toBe('outOfHitArea');
    expect(judge(makeAttempt(0, { dur: 100 }))).toBe('tooShort');
    expect(judge(makeAttempt(0, { dur: 2000 }))).toBe('tooSlow');
    expect(judge(makeAttempt(0, { dy: -40 }))).toBe('tooSmall');
    expect(judge(makeAttempt(0, { dy: -40, dur: 1200 }))).not.toBe('ok');
    const sideways: GestureAttempt = { down: { t: 0, x: 300, y: 500 }, moves: [], up: { t: 1200, x: 700, y: 560 } };
    expect(judge(sideways)).toBe('notVertical');
    expect(judge(makeAttempt(0), [200, 400, 600])).toBe('tooFast');
  });

  it('同一事件序列重放 100 次，状态与日志完全一致', () => {
    const run = () => {
      let state = createSleepSession(cfg, { tutorial: false, stage: 'baby', now: 0, seed: 42 });
      const wrong = cfg.interrupt.options.find((o) => !o.correct)!;
      let t = 0;
      for (let i = 1; i <= 12; i++) {
        state = pat(state, t).state;
        if (state.status === 'interrupted') {
          state = i === 3 ? answerInterrupt(state, wrong.id, t + 1200, cfg).state : answerCorrect(state, t + 1200);
        }
        t += 1500;
        if (state.status === 'done') break;
      }
      return JSON.stringify(state);
    };
    const base = run();
    for (let i = 0; i < 100; i++) expect(run()).toBe(base);
  });
});
