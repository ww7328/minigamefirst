import type { SleepConfig, SleepOption } from '../../core/configTypes';
import { nextRandom, pickIndex, shuffle } from '../../core/Rng';

export interface Sample {
  t: number;
  x: number;
  y: number;
}

/** 一次“按下-移动-抬起”的完整触摸序列（事件驱动，不按帧采样，C-01） */
export interface GestureAttempt {
  down: Sample;
  moves: Sample[];
  up: Sample;
}

export interface HitRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Verdict =
  | 'ok'
  | 'outOfHitArea'
  | 'tooFast'
  | 'tooShort'
  | 'tooSlow'
  | 'notVertical'
  | 'tooSmall'
  | 'interrupted'
  | 'done';

export interface GestureResult {
  ok: boolean;
  verdict: Verdict;
  durationMs: number;
  dx: number;
  dy: number;
  ratio: number;
}

export interface PatRecord {
  index: number;
  at: number;
  durationMs: number;
  dx: number;
  dy: number;
  ratio: number;
}

export interface AttemptLog {
  at: number;
  durationMs: number;
  dx: number;
  dy: number;
  ratio: number;
  verdict: Verdict;
  progressAfter: number;
}

export interface DecisionLog {
  at: number;
  type: 'correct' | 'wrong' | 'timeout';
  optionId?: string;
  progressAfter: number;
}

export interface InterruptState {
  milestone: number;
  promptKey: string;
  options: SleepOption[];
  startedAt: number;
  deadlineAt: number;
  timeoutMs: number;
  pausedAt: number | null;
  pausedMs: number;
}

export interface DreamBubble {
  textKey: string;
  at: number;
}

export interface SleepSessionState {
  status: 'running' | 'interrupted' | 'done';
  stage: string;
  progress: number;
  need: number;
  tutorial: boolean;
  startedAt: number;
  firstPatAt: number | null;
  lastPatAt: number | null;
  finishedAt: number | null;
  attemptTimes: number[];
  milestonesFired: number[];
  interrupt: InterruptState | null;
  rngState: number;
  pats: PatRecord[];
  logs: AttemptLog[];
  decisions: DecisionLog[];
  lastVerdict: Verdict | null;
  dream: DreamBubble | null;
  toastKey: string | null;
  resumedCount: number;
}

export function isInRect(p: { x: number; y: number }, r: HitRect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/**
 * 单次手势判定（纯函数）：
 * 热区命中 → 快速划动门禁 → 时长 0.4–1.6s → 纵向主导 → 位移 ≥ 身高 1/3。
 */
export function judgeGesture(
  attempt: GestureAttempt,
  cfg: SleepConfig,
  hit: HitRect,
  characterHeightPx: number,
  recentAttemptTimes: number[],
): GestureResult {
  const durationMs = Math.max(0, attempt.up.t - attempt.down.t);
  const dx = attempt.up.x - attempt.down.x;
  const dy = attempt.up.y - attempt.down.y;
  const ratio = characterHeightPx > 0 ? Math.abs(dy) / characterHeightPx : 0;
  const base = { durationMs, dx, dy, ratio };

  if (!isInRect(attempt.down, hit)) return { ok: false, verdict: 'outOfHitArea', ...base };

  const recent = recentAttemptTimes.filter((t) => t >= attempt.up.t - 1000);
  if (recent.length >= cfg.gesture.maxPerSec) return { ok: false, verdict: 'tooFast', ...base };

  if (durationMs < cfg.gesture.minMs) return { ok: false, verdict: 'tooShort', ...base };
  if (durationMs > cfg.gesture.maxMs) return { ok: false, verdict: 'tooSlow', ...base };
  if (Math.abs(dy) < Math.abs(dx) * cfg.gesture.dominance) return { ok: false, verdict: 'notVertical', ...base };

  const minAmplitude = Math.max(cfg.gesture.minDxDyPx, cfg.gesture.minVerticalRatio * characterHeightPx);
  if (Math.abs(dy) < minAmplitude) return { ok: false, verdict: 'tooSmall', ...base };

  return { ok: true, verdict: 'ok', ...base };
}

export interface CreateSessionOptions {
  tutorial: boolean;
  stage: string;
  now: number;
  seed: number;
}

export function createSleepSession(cfg: SleepConfig, opts: CreateSessionOptions): SleepSessionState {
  return {
    status: 'running',
    stage: opts.stage,
    progress: 0,
    need: opts.tutorial ? cfg.progress.tutorialNeed : cfg.progress.need,
    tutorial: opts.tutorial,
    startedAt: opts.now,
    firstPatAt: null,
    lastPatAt: null,
    finishedAt: null,
    attemptTimes: [],
    milestonesFired: [],
    interrupt: null,
    rngState: opts.seed >>> 0,
    pats: [],
    logs: [],
    decisions: [],
    lastVerdict: null,
    dream: null,
    toastKey: null,
    resumedCount: 0,
  };
}

export interface ApplyResult {
  state: SleepSessionState;
  result: GestureResult;
}

/**
 * 应用一次手势，返回新状态（不修改入参，便于 100 次重放）。
 * 有效抚摸 → 进度 +1；到 3/6/9 → 进入打断；10/10 → done。
 */
export function applyGesture(
  prev: SleepSessionState,
  attempt: GestureAttempt,
  cfg: SleepConfig,
  hit: HitRect,
  characterHeightPx: number,
): ApplyResult {
  const now = attempt.up.t;
  if (prev.status !== 'running') {
    const verdict: Verdict = prev.status === 'done' ? 'done' : 'interrupted';
    const result: GestureResult = {
      ok: false,
      verdict,
      durationMs: attempt.up.t - attempt.down.t,
      dx: attempt.up.x - attempt.down.x,
      dy: attempt.up.y - attempt.down.y,
      ratio: 0,
    };
    return { state: { ...prev, lastVerdict: verdict }, result };
  }

  const judged = judgeGesture(attempt, cfg, hit, characterHeightPx, prev.attemptTimes);
  const attemptTimes = [...prev.attemptTimes.filter((t) => t >= now - 5000), now];
  const state: SleepSessionState = {
    ...prev,
    attemptTimes,
    logs: [
      ...prev.logs,
      {
        at: now,
        durationMs: judged.durationMs,
        dx: judged.dx,
        dy: judged.dy,
        ratio: judged.ratio,
        verdict: judged.verdict,
        progressAfter: prev.progress + (judged.ok ? 1 : 0),
      },
    ],
    lastVerdict: judged.verdict,
    toastKey: null,
  };

  if (!judged.ok) return { state, result: judged };

  state.progress = prev.progress + 1;
  state.firstPatAt = prev.firstPatAt ?? now;
  state.lastPatAt = now;
  state.pats = [
    ...prev.pats,
    {
      index: state.progress,
      at: now,
      durationMs: judged.durationMs,
      dx: judged.dx,
      dy: judged.dy,
      ratio: judged.ratio,
    },
  ];

  // 梦话：纯装饰，15% 概率，roll 使用确定性 RNG
  const roll = nextRandom(state.rngState);
  state.rngState = roll.state;
  if (roll.value < cfg.dreamTalk.chance) {
    const pool = cfg.dreamTalk.poolByStage[state.stage] ?? cfg.dreamTalk.poolByStage.baby ?? [];
    if (pool.length > 0) {
      const pick = pickIndex(state.rngState, pool.length);
      state.rngState = pick.state;
      state.dream = { textKey: pool[pick.index] as string, at: now };
    }
  }

  if (state.progress >= state.need) {
    state.status = 'done';
    state.finishedAt = now;
    state.interrupt = null;
    state.lastVerdict = 'ok';
    return { state, result: { ...judged, ok: true } };
  }

  if (cfg.interrupt.atProgress.includes(state.progress) && !state.milestonesFired.includes(state.progress)) {
    const prompt = pickIndex(state.rngState, cfg.interrupt.promptKeys.length);
    state.rngState = prompt.state;
    const shuffled = shuffle(cfg.interrupt.options, state.rngState);
    state.rngState = shuffled.state;
    state.milestonesFired = [...state.milestonesFired, state.progress];
    state.interrupt = {
      milestone: state.progress,
      promptKey: cfg.interrupt.promptKeys[prompt.index] as string,
      options: shuffled.items,
      startedAt: now,
      deadlineAt: now + cfg.interrupt.timeoutMs,
      timeoutMs: cfg.interrupt.timeoutMs,
      pausedAt: null,
      pausedMs: 0,
    };
    state.status = 'interrupted';
  }

  return { state, result: judged };
}

export interface AnswerResult {
  state: SleepSessionState;
  outcome: 'correct' | 'wrong' | 'timeout' | 'none';
}

/** 打断作答：选对继续；选错/超时进度 -1（不归零、不重来） */
export function answerInterrupt(
  prev: SleepSessionState,
  optionId: string,
  now: number,
  cfg: SleepConfig,
): AnswerResult {
  const it = prev.interrupt;
  if (!it || prev.status !== 'interrupted') return { state: prev, outcome: 'none' };
  const effectiveNow = it.pausedAt ?? now;
  if (effectiveNow > it.deadlineAt) return resolveTimeout(prev, cfg, it.deadlineAt);

  const option = it.options.find((o) => o.id === optionId);
  if (!option) return { state: prev, outcome: 'none' };

  if (option.correct) {
    return {
      state: {
        ...prev,
        status: 'running',
        interrupt: null,
        lastVerdict: 'ok',
        toastKey: 'sleep.correct',
        decisions: [...prev.decisions, { at: now, type: 'correct', optionId, progressAfter: prev.progress }],
        resumedCount: prev.resumedCount + 1,
      },
      outcome: 'correct',
    };
  }
  const progress = Math.max(cfg.progress.floor, prev.progress + cfg.progress.failDelta);
  return {
    state: {
      ...prev,
      status: 'running',
      progress,
      interrupt: null,
      toastKey: 'sleep.recovered',
      decisions: [...prev.decisions, { at: now, type: 'wrong', optionId, progressAfter: progress }],
      resumedCount: prev.resumedCount + 1,
    },
    outcome: 'wrong',
  };
}

/** 每 100ms 由渲染层调用；只处理打断超时，不做其他事 */
export function tickSleep(prev: SleepSessionState, now: number, cfg: SleepConfig): AnswerResult {
  const it = prev.interrupt;
  if (!it || prev.status !== 'interrupted') return { state: prev, outcome: 'none' };
  if (it.pausedAt !== null) return { state: prev, outcome: 'none' };
  if (now <= it.deadlineAt) return { state: prev, outcome: 'none' };
  return resolveTimeout(prev, cfg, it.deadlineAt);
}

function resolveTimeout(prev: SleepSessionState, cfg: SleepConfig, at: number): AnswerResult {
  const progress = Math.max(cfg.progress.floor, prev.progress + cfg.progress.failDelta);
  return {
    state: {
      ...prev,
      status: 'running',
      progress,
      interrupt: null,
      toastKey: 'sleep.timeout',
      decisions: [...prev.decisions, { at, type: 'timeout', progressAfter: progress }],
      resumedCount: prev.resumedCount + 1,
    },
    outcome: 'timeout',
  };
}

/** 切后台：冻结打断倒计时（验收 3） */
export function pauseSleep(prev: SleepSessionState, now: number): SleepSessionState {
  const it = prev.interrupt;
  if (!it || it.pausedAt !== null) return prev;
  return { ...prev, interrupt: { ...it, pausedAt: now } };
}

/** 切回：把暂停时长补回 deadline，倒计时不继续扣 */
export function resumeSleep(prev: SleepSessionState, now: number): SleepSessionState {
  const it = prev.interrupt;
  if (!it || it.pausedAt === null) return prev;
  const delta = Math.max(0, now - it.pausedAt);
  return {
    ...prev,
    interrupt: { ...it, deadlineAt: it.deadlineAt + delta, pausedAt: null, pausedMs: it.pausedMs + delta },
  };
}

export function interruptRemainingMs(state: SleepSessionState, now: number): number {
  const it = state.interrupt;
  if (!it) return 0;
  const at = it.pausedAt ?? now;
  return Math.max(0, it.deadlineAt - at);
}

export function sessionElapsedMs(state: SleepSessionState, now: number): number {
  // 验收口径：从第一次触摸按下算起，不含页面停留时间
  return (state.finishedAt ?? now) - (state.firstPatAt ?? state.startedAt);
}
