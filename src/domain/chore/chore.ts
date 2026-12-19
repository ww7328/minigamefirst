import { nextRandom } from '../../core/Rng';
import type { ChoreConfig, ChoreTaskDef } from '../../core/configTypes';
import type { PendingChore, SaveV1 } from '../../data/SaveSchema';

/**
 * 家务派遣（T-07）：只存 startAt/endAt，结果在派遣时预掷（防改系统时间刷结果）。
 * 领取必须满足 now ≥ endAt 且 grantedAt 为空；重复领取返回 already（不发奖）。
 */

const STAGE_RANK: Record<string, number> = { baby: 0, kindergarten: 1 };

export type ChoreReason =
  | 'unknown'
  | 'stage'
  | 'locked'
  | 'cap'
  | 'concurrent'
  | 'energy'
  | 'notFound'
  | 'already'
  | 'notReady'
  | 'noCandy'
  | 'candyOff';

export function choreDef(cfg: ChoreConfig, taskId: string): ChoreTaskDef | null {
  return cfg.tasks.find((t) => t.id === taskId) ?? null;
}

export function stageAllows(minStage: string, current: string): boolean {
  return (STAGE_RANK[current] ?? 0) >= (STAGE_RANK[minStage] ?? 0);
}

export function choreCount(save: SaveV1, taskId: string): number {
  const v = save.flags[`choreCount_${taskId}`];
  return typeof v === 'number' ? v : 0;
}

export function choreDoneCount(save: SaveV1, taskId: string): number {
  const v = save.flags[`choreDone_${taskId}`];
  return typeof v === 'number' ? v : 0;
}

/** 前置任务是否已至少完成一次 */
export function choreUnlocked(save: SaveV1, task: ChoreTaskDef): boolean {
  return (task.requires ?? []).every((id) => choreDoneCount(save, id) > 0);
}

/** 派遣前检查：只返回原因，不改档 */
export function choreBlockReason(
  cfg: ChoreConfig,
  save: SaveV1,
  task: ChoreTaskDef | null,
): ChoreReason | null {
  if (!task) return 'unknown';
  if (!stageAllows(task.minStage, save.stage)) return 'stage';
  if (!choreUnlocked(save, task)) return 'locked';
  if (save.counters.choreToday >= cfg.dailyCap) return 'cap';
  if (save.pendingChores.filter((c) => c.grantedAt === null).length >= cfg.maxConcurrent) return 'concurrent';
  if (save.energy.value < task.energyCost) return 'energy';
  return null;
}

export type DispatchResult =
  | { ok: true; save: SaveV1; chore: PendingChore; rngState: number; coef: number }
  | { ok: false; reason: ChoreReason };

export interface DispatchInput {
  cfg: ChoreConfig;
  save: SaveV1;
  taskId: string;
  now: number;
  rngState: number;
}

export function dispatchChore(input: DispatchInput): DispatchResult {
  const { cfg, save, taskId, now } = input;
  const task = choreDef(cfg, taskId);
  const blocked = choreBlockReason(cfg, save, task);
  if (blocked || !task) return { ok: false, reason: blocked ?? 'unknown' };

  const out = structuredClone(save);
  const roll = nextRandom(input.rngState);
  const repeatIndex = choreCount(out, task.id);
  const coef = cfg.repeatPenalty[Math.min(repeatIndex, cfg.repeatPenalty.length - 1)] ?? 1;
  const chore: PendingChore = {
    uid: `ch_${task.id}_${now.toString(36)}`,
    taskId: task.id,
    startAt: now,
    endAt: now + task.durationMin * 60_000,
    boosted: false,
    outcome: roll.value < task.failRate ? 'fail' : 'ok',
    repeatIndex,
    grantedAt: null,
  };
  out.pendingChores.push(chore);
  out.counters.choreToday += 1;
  out.flags[`choreCount_${task.id}`] = repeatIndex + 1;
  out.energy.value = Math.round(Math.max(0, out.energy.value - task.energyCost));
  return { ok: true, save: out, chore, rngState: roll.state, coef };
}

export type ChoreStatus = 'running' | 'ready' | 'done';

export function choreStatus(chore: PendingChore, now: number): ChoreStatus {
  if (chore.grantedAt !== null) return 'done';
  return now >= chore.endAt ? 'ready' : 'running';
}

export interface ClaimResult {
  ok: boolean;
  reason?: ChoreReason;
  save: SaveV1;
  coin: number;
  character: number;
  vitality: number;
  mood: number;
  outcome: 'ok' | 'fail' | null;
}

/** 领取：发奖并标记 grantedAt，第二次调用返回 already */
export function claimChore(cfg: ChoreConfig, save: SaveV1, uid: string, now: number): ClaimResult {
  const idx = save.pendingChores.findIndex((c) => c.uid === uid);
  if (idx < 0) {
    return { ok: false, reason: 'notFound', save, coin: 0, character: 0, vitality: 0, mood: 0, outcome: null };
  }
  const chore = save.pendingChores[idx] as PendingChore;
  if (chore.grantedAt !== null) {
    return { ok: false, reason: 'already', save, coin: 0, character: 0, vitality: 0, mood: 0, outcome: chore.outcome };
  }
  if (now < chore.endAt) {
    return { ok: false, reason: 'notReady', save, coin: 0, character: 0, vitality: 0, mood: 0, outcome: chore.outcome };
  }
  const task = choreDef(cfg, chore.taskId);
  if (!task) {
    return { ok: false, reason: 'unknown', save, coin: 0, character: 0, vitality: 0, mood: 0, outcome: null };
  }
  const out = structuredClone(save);
  const coef = cfg.repeatPenalty[Math.min(chore.repeatIndex, cfg.repeatPenalty.length - 1)] ?? 1;
  const success = chore.outcome === 'ok';
  const coin = success ? Math.round(task.coin * coef) : 0;
  const character = success ? Math.round(task.character * coef) : 0;
  const vitality = success ? Math.round(task.vitality * coef) : 0;
  out.wallet.coin += coin;
  out.stats.character += character;
  out.stats.vitality += vitality;
  const mood = success ? 0 : cfg.failMood;
  out.stats.mood = Math.max(0, Math.min(100, out.stats.mood + mood));
  const target = out.pendingChores[idx] as PendingChore;
  target.grantedAt = now;
  out.flags[`choreDone_${task.id}`] = choreDoneCount(out, task.id) + 1;
  return { ok: true, save: out, coin, character, vitality, mood, outcome: chore.outcome };
}

/** 糖果立刻结束：配置关闭或糖果不足时明确拒绝 */
export function finishChoreWithCandy(
  cfg: ChoreConfig,
  save: SaveV1,
  uid: string,
  now: number,
): { ok: boolean; reason?: ChoreReason; save: SaveV1 } {
  if (!cfg.candyFinish) return { ok: false, reason: 'candyOff', save };
  const idx = save.pendingChores.findIndex((c) => c.uid === uid);
  if (idx < 0) return { ok: false, reason: 'notFound', save };
  const chore = save.pendingChores[idx] as PendingChore;
  if (chore.grantedAt !== null) return { ok: false, reason: 'already', save };
  if (save.inventory.candy <= 0) return { ok: false, reason: 'noCandy', save };
  const out = structuredClone(save);
  out.inventory.candy -= 1;
  (out.pendingChores[idx] as PendingChore).endAt = now;
  return { ok: true, save: out };
}

/** 清理已领取的家务（保留最近 12 条） */
export function pruneChores(save: SaveV1): SaveV1 {
  const running = save.pendingChores.filter((c) => c.grantedAt === null);
  const done = save.pendingChores.filter((c) => c.grantedAt !== null).slice(-12);
  if (running.length + done.length === save.pendingChores.length) return save;
  return { ...save, pendingChores: [...running, ...done] };
}
