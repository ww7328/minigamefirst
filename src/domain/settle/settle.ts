import type { BalanceConfig, StageConfig, StageDef, SleepConfig } from '../../core/configTypes';
import { roundTo } from '../../core/Format';
import { dayDiff, hourOfDayKey, shiftDayKey } from '../../core/TimeUtil';
import type { SaveBuff, SaveV1 } from '../../data/SaveSchema';
import { computeEfficiency, isBuffActive, type EfficiencyResult } from './efficiency';
import { gradeFor, type Grade } from './grade';
import type { ThresholdResult } from './threshold';

export interface ReadAction {
  type: 'read';
  bookId: string;
  baseKnowledge: number;
  multiplier?: number;
}

export type SettleAction = ReadAction;

export interface SettleInput {
  save: SaveV1;
  mode: 'sleep' | 'skip';
  now: number;
  dayKey: string;
  balance: BalanceConfig;
  stage: StageConfig;
  sleep: SleepConfig;
  actions?: SettleAction[];
}

export interface SettleReport {
  mode: 'sleep' | 'skip';
  dayKey: string;
  nodeBefore: number;
  nodeAfter: number;
  stageBefore: string;
  stageAfter: string;
  energyBefore: number;
  energyAfter: number;
  moodBefore: number;
  moodAfter: number;
  bondDelta: number;
  moodDelta: number;
  knowledgeGain: number;
  candyDelta: number;
  efficiency: EfficiencyResult;
  sleepStreak: number;
  streakRewarded: boolean;
  routineBuffAdded: boolean;
  buffsAdded: SaveBuff[];
  grade: Grade;
  threshold: ThresholdResult;
  actionsApplied: number;
}

export type SettleOutput =
  | { ok: true; save: SaveV1; report: SettleReport }
  | { ok: false; reason: 'alreadySettled' | 'rollback' };

function stageAt(cfg: StageConfig, node: number): StageDef {
  return cfg.stages.find((s) => node >= s.startNode && node <= s.endNode) ?? (cfg.stages[cfg.stages.length - 1] as StageDef);
}

function upsertBuff(buffs: SaveBuff[], buff: SaveBuff): SaveBuff[] {
  return [...buffs.filter((b) => b.id !== buff.id), buff];
}

/**
 * 日结算内核（纯函数）：不修改入参，同输入 100 次结果一致。
 * 顺序：心情衰减 → 效率 → 累加产出 → 门槛/评级 → 返回新档（写档由调用方做）。
 * mode='skip' 也走同一函数：收益 0、扣 20 精力，保证“1 日 1 节点”幂等。
 */
export function settle(input: SettleInput): SettleOutput {
  const { save, mode, now, dayKey, balance, stage, sleep } = input;

  if (save.lastSettleDayKey === dayKey) return { ok: false, reason: 'alreadySettled' };
  if (now < save.lastSettleAt - 60_000) return { ok: false, reason: 'rollback' };

  const out = structuredClone(save);
  const stageBefore = stageAt(stage, out.node);
  const nodeBefore = out.node;
  const energyBefore = out.energy.value;
  const moodBefore = out.stats.mood;

  // ① 心情衰减
  out.stats.mood = roundTo(Math.max(0, out.stats.mood + balance.moodDecay.default), balance.rounding.mood);

  // ② 效率（衰减之后计算；阶段系数取“今天所处阶段”）
  const efficiency = computeEfficiency({ save: out, balance, stageCoef: stageBefore.stageCoef, now });

  // ③ 累加产出：先算共读等动作，再算哄睡奖励（避免当日哄睡的 +2 亲密反过来抬高当日效率）
  let knowledgeGain = 0;
  let actionsApplied = 0;
  let sleepBuffConsumed = false;
  for (const action of input.actions ?? []) {
    if (action.type !== 'read') continue;
    const base = Math.max(0, action.baseKnowledge) * (action.multiplier ?? 1);
    knowledgeGain += Math.floor(base * efficiency.value);
    actionsApplied++;
    if (!sleepBuffConsumed) {
      const buff = out.buffs.find((b) => b.id === balance.sleepBuff.id);
      if (buff && isBuffActive(buff, now) && (buff.usesLeft ?? 0) > 0) {
        buff.usesLeft = (buff.usesLeft ?? 1) - 1;
        sleepBuffConsumed = true;
      }
    }
  }
  if (knowledgeGain > 0) out.stats.knowledge += knowledgeGain;

  let bondDelta = 0;
  let candyDelta = 0;
  const buffsAdded: SaveBuff[] = [];

  if (mode === 'sleep') {
    bondDelta += sleep.reward.bond;
    out.stats.bond += sleep.reward.bond;
    out.stats.mood = roundTo(Math.min(100, out.stats.mood + sleep.reward.mood), balance.rounding.mood);
    candyDelta += sleep.reward.candy;
    out.inventory.candy += sleep.reward.candy;
    out.energy.value = Math.max(0, out.energy.value - sleep.cost.energy);

    const buff: SaveBuff = {
      id: balance.sleepBuff.id,
      kind: 'timed',
      expiresAt: hourOfDayKey(shiftDayKey(dayKey, 1), balance.sleepBuff.untilHour),
      usesLeft: balance.sleepBuff.uses,
      value: balance.sleepBuff.value,
    };
    out.buffs = upsertBuff(out.buffs, buff);
    buffsAdded.push(buff);
  } else {
    out.energy.value = Math.max(0, out.energy.value - balance.energy.skipCost);
  }

  // 连续哄睡：昨天睡过 → +1；否则从 1 开始；skip 清零
  let streakRewarded = false;
  let routineBuffAdded = false;
  if (mode === 'sleep') {
    const diff = out.meta.lastSleepDayKey ? dayDiff(out.meta.lastSleepDayKey, dayKey) : Number.NaN;
    const nextStreak = diff === 1 ? out.meta.sleepStreak + 1 : 1;
    out.meta.sleepStreak = nextStreak;
    out.meta.lastSleepDayKey = dayKey;
    const hasRoutine = out.buffs.some((b) => b.id === 'routine');
    if (nextStreak >= balance.streak.days && !hasRoutine) {
      out.stats.bond += balance.streak.bond;
      bondDelta += balance.streak.bond;
      const routine: SaveBuff = { id: 'routine', kind: 'permanent', value: balance.streak.routineBuff };
      out.buffs = upsertBuff(out.buffs, routine);
      buffsAdded.push(routine);
      streakRewarded = true;
      routineBuffAdded = true;
    }
  } else {
    out.meta.sleepStreak = 0;
    out.meta.lastSleepDayKey = '';
  }

  // ④ 节点推进 + 阶段（MVP 上限 mvpMaxNode，到顶后不再加天）
  out.node = Math.min(nodeBefore + 1, stage.mvpMaxNode);
  out.stage = stageAt(stage, out.node).id as SaveV1['stage'];
  out.lastSettleAt = now;
  out.lastSettleDayKey = dayKey;
  out.lastActiveAt = now;
  out.updatedAt = now;

  // ⑤ 门槛与评级（对刚结束的阶段）
  const grade = gradeFor(out.stats, stageBefore, balance);

  // ⑥ 数值兜底（vitality 统一 clamp，溢出丢弃）
  out.stats.vitality = Math.round(Math.min(balance.vitality.cap, Math.max(balance.vitality.min, out.stats.vitality)));
  out.stats.bond = Math.max(0, Math.floor(out.stats.bond));
  out.stats.knowledge = Math.max(0, Math.floor(out.stats.knowledge));
  out.stats.character = Math.max(0, Math.floor(out.stats.character));
  out.energy.value = Math.round(Math.max(0, out.energy.value));
  out.counters.dayKey = dayKey;
  out.counters.readToday = 0;
  out.counters.choreToday = 0;
  out.counters.eventsToday = 0;
  out.counters.eventIdsToday = [];
  out.counters.outdoorToday = 0;
  out.counters.buyToday = {};

  return {
    ok: true,
    save: out,
    report: {
      mode,
      dayKey,
      nodeBefore,
      nodeAfter: out.node,
      stageBefore: stageBefore.id,
      stageAfter: out.stage,
      energyBefore,
      energyAfter: out.energy.value,
      moodBefore,
      moodAfter: out.stats.mood,
      bondDelta,
      moodDelta: roundTo(out.stats.mood - moodBefore, balance.rounding.mood),
      knowledgeGain,
      candyDelta,
      efficiency,
      sleepStreak: out.meta.sleepStreak,
      streakRewarded,
      routineBuffAdded,
      buffsAdded,
      grade: grade.grade,
      threshold: grade.threshold,
      actionsApplied,
    },
  };
}

/** 进入新的一天：只重置精力与日计数，不推进节点（技术 3.4 / C-16） */
export function rolloverDay(save: SaveV1, todayKey: string, maxEnergy: number): SaveV1 {
  if (save.counters.dayKey === todayKey) return save;
  const out = structuredClone(save);
  out.counters.dayKey = todayKey;
  out.counters.readToday = 0;
  out.counters.readBooks = [];
  out.counters.choreToday = 0;
  out.counters.adTotal = 0;
  out.counters.adById = {};
  out.counters.eventsToday = 0;
  out.counters.eventIdsToday = [];
  out.counters.outdoorToday = 0;
  out.counters.buyToday = {};
  out.energy.value = maxEnergy;
  return out;
}
