import type { Condition, CondOp } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';

export interface CondFailure {
  index: number;
  cond: Condition;
  actual: unknown;
}

export interface CondResult {
  ok: boolean;
  failed: CondFailure[];
}

/** 条件字段白名单读取（与 ConfigValidator 的字段正则保持一致） */
export function readField(save: SaveV1, field: string): unknown {
  if (field === 'node') return save.node;
  if (field === 'stage') return save.stage;
  if (field === 'energy') return save.energy.value;
  const parts = field.split('.');
  if (parts.length !== 2) return undefined;
  const [head, key] = parts as [string, string];
  switch (head) {
    case 'wallet':
      return (save.wallet as unknown as Record<string, unknown>)[key];
    case 'stats':
      return (save.stats as unknown as Record<string, unknown>)[key];
    case 'flags':
      return save.flags[key];
    case 'counters':
      return (save.counters as unknown as Record<string, unknown>)[key];
    case 'meta':
      return (save.meta as unknown as Record<string, unknown>)[key];
    default:
      return undefined;
  }
}

function compare(op: CondOp, actual: unknown, expected: unknown): boolean {
  switch (op) {
    case '==':
      return actual === expected;
    case '!=':
      return actual !== expected;
    case '>=':
    case '<=':
    case '>':
    case '<': {
      if (typeof actual !== 'number' || typeof expected !== 'number') return false;
      if (op === '>=') return actual >= expected;
      if (op === '<=') return actual <= expected;
      if (op === '>') return actual > expected;
      return actual < expected;
    }
    case 'in':
      return Array.isArray(expected) && expected.includes(actual);
    case 'has':
      if (Array.isArray(actual)) return actual.includes(expected);
      if (typeof actual === 'string') return actual.includes(String(expected));
      if (actual && typeof actual === 'object') return Object.prototype.hasOwnProperty.call(actual, String(expected));
      return false;
    default:
      return false;
  }
}

/** 条件数组 AND 语义；返回每个失败项，便于日志回答“为什么没触发” */
export function evalConditions(save: SaveV1, conds: Condition[]): CondResult {
  const failed: CondFailure[] = [];
  conds.forEach((cond, index) => {
    const actual = readField(save, cond.field);
    if (!compare(cond.op, actual, cond.value)) failed.push({ index, cond, actual });
  });
  return { ok: failed.length === 0, failed };
}

export function evalCondition(save: SaveV1, cond: Condition): boolean {
  return compare(cond.op, readField(save, cond.field), cond.value);
}
