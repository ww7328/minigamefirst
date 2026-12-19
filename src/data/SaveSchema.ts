import { clamp } from '../core/Format';

export type Gender = 'boy' | 'girl';
export type StageId = 'baby' | 'kindergarten';
export type ParentCall = '妈妈' | '爸爸';

export interface PendingChore {
  uid: string;
  taskId: string;
  startAt: number;
  endAt: number;
  boosted: boolean;
  outcome: 'ok' | 'fail';
  repeatIndex: number;
  grantedAt: number | null;
}

export interface SaveBuff {
  id: string;
  kind: 'timed' | 'permanent';
  expiresAt?: number;
  usesLeft?: number;
  value: number;
}

export interface SaveAnchor {
  id: string;
  type: string;
  value: string;
  node: number;
}

export interface SaveAlbumPage {
  id: string;
  node: number;
  template: string;
  textKey: string;
}

export interface SaveV1 {
  v: 2;
  updatedAt: number;
  createdAt: number;
  appVersion: string;
  configVersion: string;
  gender: Gender;
  childName: string;
  nickname: string;
  parentCall: ParentCall;
  node: number;
  stage: StageId;
  lastSettleAt: number;
  lastActiveAt: number;
  lastSettleDayKey: string;
  stats: { bond: number; knowledge: number; vitality: number; mood: number; character: number };
  wallet: { coin: number; paidCurrency: 0 };
  energy: { value: number };
  inventory: { candy: number; ball: number; books: string[] };
  room: { skin: string };
  ownedCosmetics: never[];
  entitlements: never[];
  pendingChores: PendingChore[];
  flags: Record<string, boolean | string | number>;
  anchors: SaveAnchor[];
  album: SaveAlbumPage[];
  silentMomentsSeen: string[];
  counters: {
    dayKey: string;
    readToday: number;
    readBooks: string[];
    choreToday: number;
    adTotal: number;
    adById: Record<string, number>;
    eventsToday: number;
    eventIdsToday: string[];
    outdoorToday: number;
    /** 商店当日购买计数（itemId → 数量），跨日由 rolloverDay 重置 */
    buyToday: Record<string, number>;
  };
  buffs: SaveBuff[];
  meta: {
    curiosity: number;
    sleepStreak: number;
    lastSleepDayKey: string;
    bookReads: Record<string, number>;
    tutorialStep: number;
    rngFlavor: number;
    streakBest?: number;
  };
  generation: 1;
  familyTalent: null;
  familyAlbumId: null;
}

export const SAVE_VERSION = 2;

export interface NewSaveOptions {
  now: number;
  dayKey: string;
  appVersion: string;
  configVersion: string;
  gender?: Gender;
  childName?: string;
  parentCall?: ParentCall;
  seed?: number;
}

export function createNewSave(opts: NewSaveOptions): SaveV1 {
  return {
    v: SAVE_VERSION,
    updatedAt: opts.now,
    createdAt: opts.now,
    appVersion: opts.appVersion,
    configVersion: opts.configVersion,
    gender: opts.gender ?? 'boy',
    childName: opts.childName ?? '小满',
    nickname: '满满',
    parentCall: opts.parentCall ?? '妈妈',
    node: 1,
    stage: 'baby',
    lastSettleAt: opts.now,
    lastActiveAt: opts.now,
    lastSettleDayKey: '',
    stats: { bond: 0, knowledge: 0, vitality: 50, mood: 70, character: 0 },
    wallet: { coin: 30, paidCurrency: 0 },
    energy: { value: 100 },
    inventory: { candy: 0, ball: 0, books: [] },
    room: { skin: 'default' },
    ownedCosmetics: [],
    entitlements: [],
    pendingChores: [],
    flags: { tutorialDone: false },
    anchors: [],
    album: [],
    silentMomentsSeen: [],
    counters: {
      dayKey: opts.dayKey,
      readToday: 0,
      readBooks: [],
      choreToday: 0,
      adTotal: 0,
      adById: {},
      eventsToday: 0,
      eventIdsToday: [],
      outdoorToday: 0,
      buyToday: {},
    },
    buffs: [],
    meta: {
      curiosity: 0,
      sleepStreak: 0,
      lastSleepDayKey: '',
      bookReads: {},
      tutorialStep: 0,
      rngFlavor: opts.seed ?? 20261218,
    },
    generation: 1,
    familyTalent: null,
    familyAlbumId: null,
  };
}

/** 加载时的结构体检：不信任磁盘字节；缺字段/类型错返回错误列表 */
export function validateSaveShape(input: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') return { ok: false, errors: ['save 不是对象'] };
  const s = input as Record<string, unknown>;
  const num = (k: string) => typeof s[k] === 'number' && Number.isFinite(s[k] as number);
  const str = (k: string) => typeof s[k] === 'string';
  if (!num('v')) errors.push('v 缺失或非数字');
  if (!num('updatedAt')) errors.push('updatedAt 缺失');
  if (!num('node')) errors.push('node 缺失');
  if (!str('stage')) errors.push('stage 缺失');
  if (!str('lastSettleDayKey')) errors.push('lastSettleDayKey 缺失');
  for (const k of ['stats', 'wallet', 'energy', 'counters', 'meta', 'inventory']) {
    if (!s[k] || typeof s[k] !== 'object') errors.push(`${k} 缺失`);
  }
  const stats = s.stats as Record<string, unknown> | undefined;
  if (stats) {
    for (const k of ['bond', 'knowledge', 'vitality', 'mood', 'character']) {
      if (typeof stats[k] !== 'number' || !Number.isFinite(stats[k])) errors.push(`stats.${k} 非法`);
    }
  }
  if (!Array.isArray(s.buffs)) errors.push('buffs 缺失');
  if (s.counters && typeof s.counters === 'object') {
    const c = s.counters as Record<string, unknown>;
    if (c.eventIdsToday !== undefined && !Array.isArray(c.eventIdsToday)) errors.push('counters.eventIdsToday 非法');
    if (c.outdoorToday !== undefined && typeof c.outdoorToday !== 'number') errors.push('counters.outdoorToday 非法');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 数值兜底：加载/写入后统一 clamp。
 * vitality 非法（NaN/undefined/越界）→ 取 min（架构 §7.6），不阻断启动。
 */
export function normalizeSave(save: SaveV1, vitality: { min: number; cap: number }): SaveV1 {
  const out = structuredClone(save);
  const st = out.stats;
  st.bond = Math.max(0, Math.floor(Number.isFinite(st.bond) ? st.bond : 0));
  st.knowledge = Math.max(0, Math.floor(Number.isFinite(st.knowledge) ? st.knowledge : 0));
  st.character = Math.max(0, Math.floor(Number.isFinite(st.character) ? st.character : 0));
  st.vitality = Math.round(clamp(Number.isFinite(st.vitality) ? st.vitality : vitality.min, vitality.min, vitality.cap));
  st.mood = clamp(Number.isFinite(st.mood) ? st.mood : 0, 0, 100);
  out.energy.value = Math.round(clamp(Number.isFinite(out.energy.value) ? out.energy.value : 0, 0, 100));
  out.wallet.coin = Math.max(0, Math.floor(Number.isFinite(out.wallet.coin) ? out.wallet.coin : 0));
  const counters = out.counters;
  counters.eventsToday = Math.max(0, Math.floor(Number.isFinite(counters.eventsToday) ? counters.eventsToday : 0));
  counters.outdoorToday = Math.max(0, Math.floor(Number.isFinite(counters.outdoorToday) ? counters.outdoorToday : 0));
  counters.eventIdsToday = Array.isArray(counters.eventIdsToday)
    ? counters.eventIdsToday.filter((id): id is string => typeof id === 'string')
    : [];
  if (!counters.buyToday || typeof counters.buyToday !== 'object') counters.buyToday = {};
  return out;
}
