/** 配置表类型（跨层共享，放 core 以避免 data ↔ domain 类型循环） */

export interface SleepOption {
  id: string;
  textKey: string;
  correct: boolean;
}

export interface SleepConfig {
  version: string;
  hitArea: { relX: number; relY: number; relW: number; relH: number };
  gesture: {
    minVerticalRatio: number;
    minMs: number;
    maxMs: number;
    maxPerSec: number;
    minDxDyPx: number;
    dominance: number;
  };
  progress: { need: number; tutorialNeed: number; failDelta: number; floor: number };
  interrupt: {
    atProgress: number[];
    timeoutMs: number;
    promptKeys: string[];
    options: SleepOption[];
  };
  dreamTalk: {
    chance: number;
    durationMs: number;
    poolByStage: Record<string, string[]>;
  };
  cost: { energy: number };
  reward: { bond: number; mood: number; candy: number };
  autoMode: { unlockAfterTutorial: boolean; adRequired: boolean };
  vibration: boolean;
  perf: { lowFps: number; particleScale: number };
  text: {
    title: string;
    hint: string;
    tutorialHint: string;
    progress: string;
    interruptTitle: string;
    doneTitle: string;
    doneNote: string;
  };
}

export interface MoodBand {
  min: number;
  value: number;
}

export interface BalanceConfig {
  version: string;
  efficiency: { bondDivisor: number; bondCap: number; moodBands: MoodBand[]; buffCap: number };
  moodDecay: { default: number; middle?: number };
  streak: { days: number; bond: number; routineBuff: number };
  sleepBuff: { id: string; value: number; untilHour: number; uses: number };
  vitality: { min: number; cap: number };
  energy: { max: number; sleepCost: number; skipCost: number };
  rounding: { stat: 'floor' | 'round'; mood: number };
  grade: { sRatio: number; bMin: number };
}

export interface StageDef {
  id: string;
  nameKey: string;
  startNode: number;
  endNode: number;
  thresholds: Partial<Record<'knowledge' | 'character' | 'bond' | 'vitality', number>>;
  stageCoef: number;
  gradeRule: string;
}

export interface StageConfig {
  version: string;
  stages: StageDef[];
  mvpMaxNode: number;
  fastForward: { fromNode: number; toAge: number; durationSec: number };
}

export interface AdPlacement {
  id: string;
  enabled: boolean;
  reward: { type: string; value: number };
  dailyCap: number;
  minNode: number;
  silentBlock: boolean;
  entryTextKey: string;
}

export interface AdConfig {
  version: string;
  policy: 'strict' | 'full';
  globalDailyCap: number;
  placements: AdPlacement[];
}

export interface TextEntry {
  zh: string;
  byGender?: { boy: string; girl: string };
}

export interface TextConfig {
  version: string;
  entries: Record<string, TextEntry>;
}

export interface AppConfig {
  name: string;
  icon: string;
  splash: { textKey: string; image: string };
  version: string;
  minBaseLib: string;
  configVersion: string;
  adPolicy: 'strict' | 'full';
  endpoints: { config: string; api: string };
  killSwitch: boolean;
}

export interface PlatformConfig {
  active: 'tt' | 'wx';
  tt: {
    adUnitId: Record<string, string>;
    packageLimitMB: number;
    share: { channels: string[]; guidePublish: boolean };
    login: { force: boolean; reauthAfterMs: number };
  };
  wx: {
    adUnitId: Record<string, string>;
    packageLimitMB: number;
    share: { channels: string[]; guidePublish: boolean };
    login: { force: boolean; reauthAfterMs: number };
  };
}

export type StatKey = 'bond' | 'knowledge' | 'vitality' | 'mood' | 'character';
export type CondOp = '==' | '!=' | '>=' | '<=' | '>' | '<' | 'in' | 'has';
export type EventTiming = 'preSettle' | 'onEnterNode' | 'onInteractionEnd';

/** 事件条件 DSL：只允许白名单字段，不支持表达式与变量赋值（架构 O-05） */
export interface Condition {
  field: string;
  op: CondOp;
  value: unknown;
}

export interface EventEffects {
  bond?: number;
  knowledge?: number;
  vitality?: number;
  mood?: number;
  character?: number;
  coin?: number;
  energy?: number;
  stats?: Partial<Record<StatKey, number>>;
  flags?: Record<string, boolean | string | number>;
  anchor?: { id: string; type: string; value?: string };
  item?: { id: string; n: number };
}

export interface EventDef {
  id: string;
  stage: string;
  node?: number;
  timing: EventTiming;
  weight: number;
  once: boolean;
  silentMoment: boolean;
  cond: Condition[];
  effects: EventEffects;
  dialogId?: string;
}

export interface EventConfig {
  version: string;
  events: EventDef[];
  limits: { maxPerNode: number; maxPerTiming: number };
}

export interface DialogChoice {
  id: string;
  textKey: string;
  cond?: Condition[];
  effects: EventEffects;
  next: string | null;
}

export interface DialogDef {
  id: string;
  lines: string[];
  choices?: DialogChoice[];
}

export interface DialogConfig {
  version: string;
  dialogs: DialogDef[];
}

export interface OutdoorVariant {
  stage: string;
  nameKey: string;
  descKey: string;
  energyCost: number;
  vitality: number;
  mood: number;
  bond: number;
}

export interface OutdoorConfig {
  version: string;
  dailyCap: number;
  unlockNode: number;
  variants: OutdoorVariant[];
}

/** 共读（T-06）：页数/知识/复读衰减全部来自配置 */
export interface BookDef {
  id: string;
  titleKey: string;
  stage: string;
  price: number;
  pages: number;
  pageKnowledge: number;
  quiz: Array<{ textKey: string; correct: number }>;
  repeatFalloff: number[];
}

export interface BookConfig {
  version: string;
  books: BookDef[];
  dailyCap: number;
  explain: { cost: number; multiplier: number };
  bubble: { everyPages: number[]; timeoutMs: number };
  minPageStayMs: number;
  reward?: { mood: number; bond: number };
}

export interface ChoreTaskDef {
  id: string;
  nameKey: string;
  minStage: string;
  durationMin: number;
  coin: number;
  character: number;
  vitality: number;
  energyCost: number;
  failRate: number;
  requires?: string[];
}

export interface ChoreConfig {
  version: string;
  tasks: ChoreTaskDef[];
  maxConcurrent: number;
  dailyCap: number;
  boost: { adFactor: number; adDailyCap: number };
  candyFinish: boolean;
  repeatPenalty: number[];
  failMood: number;
}

export interface ItemDef {
  id: string;
  nameKey: string;
  type: string;
  price: number;
  effects: Record<string, number>;
  minStage: string;
  limitPerDay?: number;
  limitTotal?: number;
}

export interface ItemConfig {
  version: string;
  items: ItemDef[];
}

export interface AlbumTemplate {
  id: string;
  layout: string;
  t1?: string;
  t2?: string;
  t3?: string;
  t4?: string;
  t5?: string;
  t6?: string;
  t7?: string;
  t8?: string;
  t9?: string;
  background: string;
  titleKey: string;
  bodyKey: string;
  slots: string[];
}

export interface AlbumRule {
  stage: string;
  node: number;
  cond: Condition[];
  count: number;
  templatePool: string[];
}

export interface AlbumConfig {
  version: string;
  templates: AlbumTemplate[];
  rules: AlbumRule[];
  share: { width: number; height: number };
}

export interface RawConfigBundle {
  balance: BalanceConfig;
  stage: StageConfig;
  sleep: SleepConfig;
  book: BookConfig;
  chore: ChoreConfig;
  item: ItemConfig;
  event: EventConfig;
  dialog: DialogConfig;
  album: AlbumConfig;
  outdoor: OutdoorConfig;
  ad: AdConfig;
  text: TextConfig;
  app: AppConfig;
  platform: PlatformConfig;
}

export interface ConfigBundle extends RawConfigBundle {}
