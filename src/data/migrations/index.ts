/**
 * 存档迁移框架（架构 §7.3）
 * 规则：每个迁移必须幂等、可重入；迁移前调用方负责备份原档。
 * 当前发布版本为 v2；1→2 同时作为 CI 用例，保证旧档可进入游戏。
 */
export type RawSave = Record<string, unknown> & { v: number };
export type Migration = (save: RawSave) => RawSave;

/** v1 → v2：新增 meta.streakBest / counters.eventIdsToday / counters.outdoorToday（可重入） */
export const m1to2: Migration = (save) => {
  if (save.v >= 2) return save;
  const next = structuredClone(save);
  const meta = (next.meta ?? {}) as Record<string, unknown>;
  const streak = typeof meta.sleepStreak === 'number' ? meta.sleepStreak : 0;
  const best = typeof meta.streakBest === 'number' ? meta.streakBest : 0;
  meta.streakBest = Math.max(best, streak);
  next.meta = meta;
  const counters = (next.counters ?? {}) as Record<string, unknown>;
  if (!Array.isArray(counters.eventIdsToday)) counters.eventIdsToday = [];
  if (typeof counters.outdoorToday !== 'number') counters.outdoorToday = 0;
  if (typeof counters.eventsToday !== 'number') counters.eventsToday = 0;
  next.counters = counters;
  next.v = 2;
  return next;
};

export const migrationChain: Record<number, Migration> = { 1: m1to2 };

export function runMigrations<T extends RawSave>(input: T, from: number, to: number): RawSave {
  if (to < from) throw new Error(`非法迁移方向 v${from} → v${to}`);
  let current: RawSave = structuredClone(input) as RawSave;
  let version = from;
  while (version < to) {
    const migrate = migrationChain[version];
    if (!migrate) throw new Error(`缺少迁移函数 v${version} → v${version + 1}`);
    current = migrate(current);
    if (current.v !== version + 1) {
      throw new Error(`迁移 v${version} 未把版本号推进到 v${version + 1}`);
    }
    version++;
  }
  return current;
}
