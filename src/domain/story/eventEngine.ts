import { nextRandom } from '../../core/Rng';
import type { EventConfig, EventDef, EventTiming } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';
import { evalConditions } from './condEval';
import { applyEffects, type EffectLimits } from './effects';

export interface EventRunInput {
  save: SaveV1;
  config: EventConfig;
  timing: EventTiming;
  dayKey: string;
  rngState: number;
  limits: EffectLimits;
}

export type EventSkipReason = 'node' | 'once' | 'dupNode' | 'cond' | 'limit' | 'effects';

export interface EventSkip {
  id: string;
  reason: EventSkipReason;
  detail?: string;
}

export interface TriggeredEvent {
  event: EventDef;
  effectsApplied: string[];
}

export interface EventRunResult {
  save: SaveV1;
  triggered: TriggeredEvent[];
  skipped: EventSkip[];
  rngState: number;
}

function flagKey(eventId: string): string {
  return eventId.startsWith('ev_') ? eventId : `ev_${eventId}`;
}

function pickWeighted(pool: EventDef[], state: number): { event: EventDef; rngState: number } {
  const total = pool.reduce((sum, e) => sum + e.weight, 0);
  const step = nextRandom(state);
  let target = step.value * total;
  let picked = pool[pool.length - 1] as EventDef;
  for (const e of pool) {
    target -= e.weight;
    if (target <= 0) {
      picked = e;
      break;
    }
  }
  return { event: picked, rngState: step.state };
}

/**
 * 事件引擎（纯函数，可重放）：
 * 1. 只从“同阶段 + 同时机”的事件池取；条件不满足写 skipped.reason='cond' 便于日志。
 * 2. once 事件写 flags["ev_"+id]；同节点通过 counters.eventIdsToday 去重。
 * 3. 权重决定顺序/候选，rngState 由调用方持久化，保证同种子同结果。
 * 4. 同一时机最多 maxPerTiming 个，同节点最多 maxPerNode 个。
 */
export function runEvents(input: EventRunInput): EventRunResult {
  const { config, timing } = input;
  let out = structuredClone(input.save);
  let rngState = input.rngState;
  const triggered: TriggeredEvent[] = [];
  const skipped: EventSkip[] = [];
  const pool: EventDef[] = [];

  for (const event of config.events) {
    if (event.stage !== out.stage) continue;
    if (event.timing !== timing) continue;
    if (event.node !== undefined && event.node !== out.node) {
      skipped.push({ id: event.id, reason: 'node', detail: `配置节点 ${event.node} ≠ 当前 ${out.node}` });
      continue;
    }
    if (event.once && out.flags[flagKey(event.id)] === true) {
      skipped.push({ id: event.id, reason: 'once' });
      continue;
    }
    if (out.counters.eventIdsToday.includes(event.id)) {
      skipped.push({ id: event.id, reason: 'dupNode' });
      continue;
    }
    const cond = evalConditions(out, event.cond);
    if (!cond.ok) {
      const first = cond.failed[0];
      skipped.push({
        id: event.id,
        reason: 'cond',
        detail: first ? `${first.cond.field} ${first.cond.op} ${JSON.stringify(first.cond.value)}（实际 ${JSON.stringify(first.actual)}）` : '',
      });
      continue;
    }
    pool.push(event);
  }

  while (triggered.length < config.limits.maxPerTiming && pool.length > 0) {
    if (out.counters.eventsToday >= config.limits.maxPerNode) {
      for (const e of pool) skipped.push({ id: e.id, reason: 'limit', detail: '本节点事件数已达上限' });
      break;
    }
    const picked = pickWeighted(pool, rngState);
    rngState = picked.rngState;
    const index = pool.indexOf(picked.event);
    if (index >= 0) pool.splice(index, 1);

    const effects = applyEffects(out, picked.event.effects, input.limits);
    if (effects.applied.length === 0) skipped.push({ id: picked.event.id, reason: 'effects' });
    out = effects.save;
    if (picked.event.once) out.flags[flagKey(picked.event.id)] = true;
    out.counters.eventsToday += 1;
    out.counters.eventIdsToday.push(picked.event.id);
    triggered.push({ event: picked.event, effectsApplied: effects.applied });
  }

  return { save: out, triggered, skipped, rngState };
}
