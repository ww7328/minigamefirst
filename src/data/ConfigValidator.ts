import type { PlatformId } from '../platform/interfaces';

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

const TABLES = [
  'balance',
  'stage',
  'sleep',
  'book',
  'chore',
  'item',
  'event',
  'dialog',
  'album',
  'outdoor',
  'ad',
  'text',
  'app',
  'platform',
] as const;

const STAT_KEYS = ['bond', 'knowledge', 'vitality', 'mood', 'character'] as const;
const COND_OPS = ['==', '!=', '>=', '<=', '>', '<', 'in', 'has'] as const;
const TIMINGS = ['preSettle', 'onEnterNode', 'onInteractionEnd'] as const;
const PLACEHOLDERS = new Set(['child', 'call', 'ta', 'name', 'n']);
const TARGET_LIMIT: Record<PlatformId, number> = { tt: 4, wx: 6 };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
function isStr(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}
function isArr(v: unknown): v is unknown[] {
  return Array.isArray(v);
}

/**
 * 13 张表启动校验（架构 §8.1）：
 * 必填/类型/枚举/引用完整性/数值范围/文本键/广告 strict/平台表。
 * 任一处失败 → 调用方必须回退包内版并上报，禁止静默。
 */
export function validateConfigBundle(raw: unknown, target: PlatformId): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);
  const warn = (path: string, msg: string) => warnings.push(`${path}: ${msg}`);

  if (!isObj(raw)) return { ok: false, errors: ['configs: 根节点不是对象'], warnings };
  const root = raw as Record<string, unknown>;
  for (const t of TABLES) {
    if (!isObj(root[t])) errors.push(`configs.${t}: 缺失或不是对象`);
  }
  if (errors.length) return { ok: false, errors, warnings };

  // ── text ────────────────────────────────────────────────
  const text = root.text as Record<string, unknown>;
  const entries = isObj(text.entries) ? text.entries : {};
  const textKeys = new Set(Object.keys(entries));
  for (const [key, val] of Object.entries(entries)) {
    const path = `text.${key}`;
    if (!/^[a-zA-Z0-9_.]+$/.test(key)) err(path, '文本键只允许字母数字下划线和点');
    if (typeof val === 'string') {
      checkPlaceholders(val, path, err);
    } else if (isObj(val)) {
      if (!isStr(val.zh)) err(path, '缺少 zh');
      else checkPlaceholders(val.zh, path + '.zh', err);
      if (val.byGender !== undefined) {
        if (!isObj(val.byGender) || !isStr(val.byGender.boy) || !isStr(val.byGender.girl)) {
          err(path, 'byGender 必须同时提供 boy/girl');
        } else {
          checkPlaceholders(val.byGender.boy, path + '.byGender.boy', err);
          checkPlaceholders(val.byGender.girl, path + '.byGender.girl', err);
        }
      }
    } else {
      err(path, '文本值必须是字符串或 {zh, byGender?}');
    }
  }
  const textKey = (key: unknown, path: string): key is string => {
    if (!isStr(key)) {
      err(path, 'textKey 缺失');
      return false;
    }
    if (!textKeys.has(key)) {
      err(path, `文本键不存在：${key}`);
      return false;
    }
    return true;
  };

  // ── balance ─────────────────────────────────────────────
  const balance = root.balance as Record<string, unknown>;
  const eff = isObj(balance.efficiency) ? balance.efficiency : {};
  if (!isNum(eff.bondDivisor) || eff.bondDivisor <= 0) err('balance.efficiency.bondDivisor', '必须 > 0');
  if (!isNum(eff.bondCap) || eff.bondCap < 0 || eff.bondCap > 1) err('balance.efficiency.bondCap', '必须在 0–1');
  if (!isNum(eff.buffCap) || eff.buffCap < 0 || eff.buffCap > 1) err('balance.efficiency.buffCap', '必须在 0–1');
  if (!isArr(eff.moodBands) || eff.moodBands.length === 0) {
    err('balance.efficiency.moodBands', '不能为空');
  } else {
    let last = Infinity;
    eff.moodBands.forEach((b, i) => {
      if (!isObj(b) || !isNum(b.min) || !isNum(b.value)) return err(`balance.moodBands[${i}]`, '需要 min/value 数字');
      if (b.min >= last) err(`balance.moodBands[${i}].min`, '必须从高到低排列');
      last = b.min;
    });
  }
  const decay = isObj(balance.moodDecay) ? balance.moodDecay : {};
  if (!isNum(decay.default) || decay.default > 0) err('balance.moodDecay.default', '必须 ≤ 0');
  if (decay.middle !== undefined && (!isNum(decay.middle) || decay.middle > 0)) err('balance.moodDecay.middle', '必须 ≤ 0');
  const streak = isObj(balance.streak) ? balance.streak : {};
  if (!isNum(streak.days) || streak.days < 1) err('balance.streak.days', '必须 ≥ 1');
  if (!isNum(streak.bond) || streak.bond < 0) err('balance.streak.bond', '必须 ≥ 0');
  if (!isNum(streak.routineBuff) || streak.routineBuff < 0 || streak.routineBuff > 1) err('balance.streak.routineBuff', '必须在 0–1');
  const sleepBuff = isObj(balance.sleepBuff) ? balance.sleepBuff : {};
  if (!isStr(sleepBuff.id)) err('balance.sleepBuff.id', '缺失');
  if (!isNum(sleepBuff.value) || sleepBuff.value < 0 || sleepBuff.value > 1) err('balance.sleepBuff.value', '必须在 0–1');
  if (!isNum(sleepBuff.untilHour) || sleepBuff.untilHour < 0 || sleepBuff.untilHour > 23) err('balance.sleepBuff.untilHour', '必须在 0–23');
  if (!isNum(sleepBuff.uses) || sleepBuff.uses < 1) err('balance.sleepBuff.uses', '必须 ≥ 1');
  const vitality = isObj(balance.vitality) ? balance.vitality : {};
  if (!isNum(vitality.min) || vitality.min < 0) err('balance.vitality.min', '必须 ≥ 0');
  if (!isNum(vitality.cap) || !isNum(vitality.min) || vitality.cap <= vitality.min) err('balance.vitality.cap', '必须大于 min');
  const energyCfg = isObj(balance.energy) ? balance.energy : {};
  if (!isNum(energyCfg.max) || energyCfg.max <= 0) err('balance.energy.max', '必须 > 0');
  if (!isNum(energyCfg.sleepCost) || energyCfg.sleepCost < 0) err('balance.energy.sleepCost', '必须 ≥ 0');
  if (!isNum(energyCfg.skipCost) || energyCfg.skipCost < 0) err('balance.energy.skipCost', '必须 ≥ 0');
  const rounding = isObj(balance.rounding) ? balance.rounding : {};
  if (rounding.stat !== 'floor' && rounding.stat !== 'round') err('balance.rounding.stat', '只允许 floor/round');
  if (!isNum(rounding.mood) || rounding.mood < 0 || rounding.mood > 2) err('balance.rounding.mood', '必须在 0–2');
  const grade = isObj(balance.grade) ? balance.grade : {};
  if (!isNum(grade.sRatio) || grade.sRatio < 1) err('balance.grade.sRatio', '必须 ≥ 1');
  if (!isNum(grade.bMin) || grade.bMin < 1) err('balance.grade.bMin', '必须 ≥ 1');

  // ── stage ───────────────────────────────────────────────
  const stage = root.stage as Record<string, unknown>;
  const stages = isArr(stage.stages) ? stage.stages : [];
  const stageIds = new Set<string>();
  if (stages.length === 0) err('stage.stages', '不能为空');
  stages.forEach((s, i) => {
    const path = `stage.stages[${i}]`;
    if (!isObj(s)) return err(path, '必须是对象');
    if (!isStr(s.id)) err(path + '.id', '缺失');
    else if (stageIds.has(s.id)) err(path + '.id', `重复：${s.id}`);
    else stageIds.add(s.id);
    textKey(s.nameKey, path + '.nameKey');
    if (!isNum(s.startNode) || s.startNode < 1) err(path + '.startNode', '必须 ≥ 1');
    if (!isNum(s.endNode) || !isNum(s.startNode) || s.endNode < s.startNode) err(path + '.endNode', '必须 ≥ startNode');
    if (!isNum(s.stageCoef) || s.stageCoef <= 0 || s.stageCoef > 2) err(path + '.stageCoef', '必须在 (0,2]');
    if (!isObj(s.thresholds)) {
      err(path + '.thresholds', '缺失');
    } else {
      for (const [k, v] of Object.entries(s.thresholds)) {
        if (!(STAT_KEYS as readonly string[]).includes(k)) err(path + '.thresholds.' + k, '未知维度');
        if (!isNum(v) || v < 0) err(path + '.thresholds.' + k, '必须 ≥ 0');
      }
      if ('vitality' in s.thresholds) err(path + '.thresholds.vitality', 'MVP 门槛不填体魄（架构 §8.1）');
    }
    if (!isStr(s.gradeRule)) err(path + '.gradeRule', '缺失');
  });
  for (let i = 1; i < stages.length; i++) {
    const prev = stages[i - 1] as Record<string, unknown>;
    const cur = stages[i] as Record<string, unknown>;
    if (isNum(prev.endNode) && isNum(cur.startNode) && cur.startNode !== prev.endNode + 1) {
      err(`stage.stages[${i}].startNode`, '阶段必须连续衔接（endNode + 1）');
    }
  }
  if (!isNum(stage.mvpMaxNode) || stage.mvpMaxNode < 1) err('stage.mvpMaxNode', '必须 ≥ 1');
  if (isObj(stage.fastForward)) {
    const ff = stage.fastForward;
    if (!isNum(ff.fromNode) || !isNum(ff.toAge) || !isNum(ff.durationSec) || ff.durationSec <= 0) {
      err('stage.fastForward', '字段非法');
    }
  } else {
    err('stage.fastForward', '缺失');
  }

  // ── item ────────────────────────────────────────────────
  const item = root.item as Record<string, unknown>;
  const items = isArr(item.items) ? item.items : [];
  const itemIds = new Set<string>();
  items.forEach((it, i) => {
    const path = `item.items[${i}]`;
    if (!isObj(it)) return err(path, '必须是对象');
    if (!isStr(it.id)) err(path + '.id', '缺失');
    else if (itemIds.has(it.id)) err(path + '.id', `重复：${it.id}`);
    else itemIds.add(it.id);
    textKey(it.nameKey, path + '.nameKey');
    if (!isStr(it.type)) err(path + '.type', '缺失');
    if (!isNum(it.price) || it.price < 0) err(path + '.price', '必须 ≥ 0');
    if (!isObj(it.effects)) err(path + '.effects', '缺失');
    if (!isStr(it.minStage) || !stageIds.has(it.minStage)) err(path + '.minStage', '不在 stage.json 中');
    for (const k of ['limitPerDay', 'limitTotal']) {
      if (it[k] !== undefined && (!isNum(it[k]) || it[k] < 0)) err(`${path}.${k}`, '必须 ≥ 0');
    }
  });

  // ── sleep ───────────────────────────────────────────────
  const sleep = root.sleep as Record<string, unknown>;
  const hit = isObj(sleep.hitArea) ? sleep.hitArea : {};
  for (const k of ['relX', 'relY', 'relW', 'relH']) {
    if (!isNum(hit[k]) || hit[k] < 0 || hit[k] > 1) err(`sleep.hitArea.${k}`, '必须在 0–1');
  }
  if (isNum(hit.relX) && isNum(hit.relW) && hit.relX + hit.relW > 1) err('sleep.hitArea', 'relX + relW 不能 > 1');
  if (isNum(hit.relY) && isNum(hit.relH) && hit.relY + hit.relH > 1) err('sleep.hitArea', 'relY + relH 不能 > 1');
  const g = isObj(sleep.gesture) ? sleep.gesture : {};
  if (!isNum(g.minVerticalRatio) || g.minVerticalRatio <= 0 || g.minVerticalRatio > 1) err('sleep.gesture.minVerticalRatio', '必须在 (0,1]');
  if (!isNum(g.minMs) || g.minMs <= 0) err('sleep.gesture.minMs', '必须 > 0');
  if (!isNum(g.maxMs) || !isNum(g.minMs) || g.maxMs <= g.minMs) err('sleep.gesture.maxMs', '必须 > minMs');
  if (!isNum(g.maxPerSec) || g.maxPerSec < 1) err('sleep.gesture.maxPerSec', '必须 ≥ 1');
  if (!isNum(g.minDxDyPx) || g.minDxDyPx < 0) err('sleep.gesture.minDxDyPx', '必须 ≥ 0');
  if (!isNum(g.dominance) || g.dominance < 1) err('sleep.gesture.dominance', '必须 ≥ 1');
  const progress = isObj(sleep.progress) ? sleep.progress : {};
  if (!isNum(progress.need) || progress.need < 1) err('sleep.progress.need', '必须 ≥ 1');
  if (!isNum(progress.tutorialNeed) || progress.tutorialNeed < 1 || (isNum(progress.need) && progress.tutorialNeed > progress.need)) {
    err('sleep.progress.tutorialNeed', '必须在 1..need');
  }
  if (!isNum(progress.failDelta) || progress.failDelta >= 0) err('sleep.progress.failDelta', '必须 < 0（选错只扣格）');
  if (!isNum(progress.floor) || progress.floor < 0) err('sleep.progress.floor', '必须 ≥ 0');
  const interrupt = isObj(sleep.interrupt) ? sleep.interrupt : {};
  if (!isArr(interrupt.atProgress) || interrupt.atProgress.length === 0) {
    err('sleep.interrupt.atProgress', '不能为空');
  } else {
    let prev = 0;
    interrupt.atProgress.forEach((p, i) => {
      if (!isNum(p) || !Number.isInteger(p) || p < 1) err(`sleep.interrupt.atProgress[${i}]`, '必须是正整数');
      else if (p <= prev) err(`sleep.interrupt.atProgress[${i}]`, '必须严格递增');
      else if (isNum(progress.need) && p >= progress.need) err(`sleep.interrupt.atProgress[${i}]`, '必须小于 need');
      else prev = p;
    });
  }
  if (!isNum(interrupt.timeoutMs) || interrupt.timeoutMs <= 0) err('sleep.interrupt.timeoutMs', '必须 > 0');
  if (!isArr(interrupt.promptKeys) || interrupt.promptKeys.length === 0) err('sleep.interrupt.promptKeys', '不能为空');
  else interrupt.promptKeys.forEach((k, i) => textKey(k, `sleep.interrupt.promptKeys[${i}]`));
  if (!isArr(interrupt.options) || interrupt.options.length !== 3) {
    err('sleep.interrupt.options', '必须是 3 个选项');
  } else {
    const ids = new Set<string>();
    let correct = 0;
    interrupt.options.forEach((o, i) => {
      const path = `sleep.interrupt.options[${i}]`;
      if (!isObj(o)) return err(path, '必须是对象');
      if (!isStr(o.id)) err(path + '.id', '缺失');
      else if (ids.has(o.id)) err(path + '.id', `重复：${o.id}`);
      else ids.add(o.id);
      textKey(o.textKey, path + '.textKey');
      if (typeof o.correct !== 'boolean') err(path + '.correct', '必须是 boolean');
      else if (o.correct) correct++;
    });
    if (correct !== 1) err('sleep.interrupt.options', '必须恰好 1 个 correct');
  }
  const dream = isObj(sleep.dreamTalk) ? sleep.dreamTalk : {};
  if (!isNum(dream.chance) || dream.chance < 0 || dream.chance > 1) err('sleep.dreamTalk.chance', '必须在 0–1');
  if (!isNum(dream.durationMs) || dream.durationMs <= 0) err('sleep.dreamTalk.durationMs', '必须 > 0');
  if (!isObj(dream.poolByStage)) {
    err('sleep.dreamTalk.poolByStage', '缺失');
  } else {
    for (const [stageId, pool] of Object.entries(dream.poolByStage)) {
      if (!stageIds.has(stageId)) err(`sleep.dreamTalk.poolByStage.${stageId}`, '阶段不存在');
      if (!isArr(pool) || pool.length === 0) err(`sleep.dreamTalk.poolByStage.${stageId}`, '必须是非空数组');
      else pool.forEach((k, i) => textKey(k, `sleep.dreamTalk.poolByStage.${stageId}[${i}]`));
    }
  }
  const cost = isObj(sleep.cost) ? sleep.cost : {};
  if (!isNum(cost.energy) || cost.energy < 0) err('sleep.cost.energy', '必须 ≥ 0');
  else if (isNum(energyCfg.sleepCost) && cost.energy !== energyCfg.sleepCost) {
    err('sleep.cost.energy', `必须与 balance.energy.sleepCost 一致（${energyCfg.sleepCost}）`);
  }
  const reward = isObj(sleep.reward) ? sleep.reward : {};
  for (const k of ['bond', 'mood', 'candy']) {
    if (!isNum(reward[k]) || reward[k] < 0) err(`sleep.reward.${k}`, '必须 ≥ 0');
  }
  if (isObj(sleep.autoMode)) {
    if (typeof sleep.autoMode.unlockAfterTutorial !== 'boolean') err('sleep.autoMode.unlockAfterTutorial', '必须是 boolean');
    if (typeof sleep.autoMode.adRequired !== 'boolean') err('sleep.autoMode.adRequired', '必须是 boolean');
  } else err('sleep.autoMode', '缺失');
  if (typeof sleep.vibration !== 'boolean') err('sleep.vibration', '必须是 boolean');
  if (isObj(sleep.perf)) {
    if (!isNum(sleep.perf.lowFps) || sleep.perf.lowFps <= 0) err('sleep.perf.lowFps', '必须 > 0');
    if (!isNum(sleep.perf.particleScale) || sleep.perf.particleScale < 0 || sleep.perf.particleScale > 1) err('sleep.perf.particleScale', '必须在 0–1');
  } else err('sleep.perf', '缺失');
  if (isObj(sleep.text)) {
    for (const [k, v] of Object.entries(sleep.text)) textKey(v, `sleep.text.${k}`);
  } else err('sleep.text', '缺失');

  // ── book ────────────────────────────────────────────────
  const book = root.book as Record<string, unknown>;
  const books = isArr(book.books) ? book.books : [];
  const bookIds = new Set<string>();
  books.forEach((b, i) => {
    const path = `book.books[${i}]`;
    if (!isObj(b)) return err(path, '必须是对象');
    if (!isStr(b.id)) err(path + '.id', '缺失');
    else if (bookIds.has(b.id)) err(path + '.id', `重复：${b.id}`);
    else {
      bookIds.add(b.id);
      if (!itemIds.has(b.id)) err(path + '.id', `引用不完整：item.json 中缺少 ${b.id}`);
    }
    textKey(b.titleKey, path + '.titleKey');
    if (!isStr(b.stage) || !stageIds.has(b.stage)) err(path + '.stage', '不在 stage.json 中');
    if (!isNum(b.price) || b.price < 0) err(path + '.price', '必须 ≥ 0');
    if (!isNum(b.pages) || b.pages <= 0) err(path + '.pages', '必须 > 0');
    if (!isNum(b.pageKnowledge) || b.pageKnowledge < 0) err(path + '.pageKnowledge', '必须 ≥ 0');
    if (!isArr(b.quiz)) err(path + '.quiz', '必须是数组');
    else b.quiz.forEach((q, qi) => {
      if (!isObj(q)) return err(`${path}.quiz[${qi}]`, '必须是对象');
      textKey(q.textKey, `${path}.quiz[${qi}].textKey`);
      if (!isNum(q.correct) || q.correct < 0) err(`${path}.quiz[${qi}].correct`, '必须 ≥ 0');
    });
    if (!isArr(b.repeatFalloff) || b.repeatFalloff.length === 0) err(path + '.repeatFalloff', '不能为空');
    else b.repeatFalloff.forEach((v, vi) => {
      if (!isNum(v) || v < 0 || v > 1) err(`${path}.repeatFalloff[${vi}]`, '必须在 0–1');
    });
  });
  if (!isNum(book.dailyCap) || book.dailyCap < 0) err('book.dailyCap', '必须 ≥ 0');
  if (!isNum(book.minPageStayMs) || book.minPageStayMs < 0) err('book.minPageStayMs', '必须 ≥ 0');
  const explain = isObj(book.explain) ? book.explain : null;
  if (!explain) err('book.explain', '缺失');
  else {
    if (!isNum(explain.cost) || explain.cost < 0) err('book.explain.cost', '必须 ≥ 0');
    if (!isNum(explain.multiplier) || explain.multiplier < 1) err('book.explain.multiplier', '必须 ≥ 1');
  }
  const bubble = isObj(book.bubble) ? book.bubble : null;
  if (!bubble) err('book.bubble', '缺失');
  else {
    if (!isArr(bubble.everyPages) || bubble.everyPages.length === 0) err('book.bubble.everyPages', '不能为空');
    else bubble.everyPages.forEach((v, i) => {
      if (!isNum(v) || v < 1) err(`book.bubble.everyPages[${i}]`, '必须 ≥ 1');
    });
    if (!isNum(bubble.timeoutMs) || bubble.timeoutMs <= 0) err('book.bubble.timeoutMs', '必须 > 0');
  }
  if (book.reward !== undefined) {
    if (!isObj(book.reward)) err('book.reward', '必须是对象');
    else for (const k of ['mood', 'bond']) {
      if (!isNum(book.reward[k]) || (book.reward[k] as number) < 0) err(`book.reward.${k}`, '必须 ≥ 0');
    }
  }

  // ── chore ───────────────────────────────────────────────
  const chore = root.chore as Record<string, unknown>;
  const tasks = isArr(chore.tasks) ? chore.tasks : [];
  const taskIds = new Set<string>();
  tasks.forEach((t, i) => {
    const path = `chore.tasks[${i}]`;
    if (!isObj(t)) return err(path, '必须是对象');
    if (!isStr(t.id)) err(path + '.id', '缺失');
    else taskIds.add(t.id);
    textKey(t.nameKey, path + '.nameKey');
    if (!isStr(t.minStage) || !stageIds.has(t.minStage)) err(path + '.minStage', '不在 stage.json 中');
    for (const k of ['durationMin', 'coin', 'character', 'vitality', 'energyCost']) {
      if (!isNum(t[k]) || t[k] < 0) err(`${path}.${k}`, '必须 ≥ 0');
    }
    if (!isNum(t.failRate) || t.failRate < 0 || t.failRate > 1) err(path + '.failRate', '必须在 0–1');
  });
  tasks.forEach((t, i) => {
    if (!isObj(t) || !isArr(t.requires)) return;
    t.requires.forEach((r, ri) => {
      if (!isStr(r) || !taskIds.has(r)) err(`chore.tasks[${i}].requires[${ri}]`, `引用了不存在的任务 ${String(r)}`);
    });
  });
  if (!isNum(chore.maxConcurrent) || chore.maxConcurrent < 1) err('chore.maxConcurrent', '必须 ≥ 1');
  if (!isNum(chore.dailyCap) || chore.dailyCap < 0) err('chore.dailyCap', '必须 ≥ 0');
  if (!isArr(chore.repeatPenalty) || chore.repeatPenalty.length === 0) err('chore.repeatPenalty', '不能为空');
  else chore.repeatPenalty.forEach((v, i) => {
    if (!isNum(v) || v < 0 || v > 1) err(`chore.repeatPenalty[${i}]`, '必须在 0–1');
  });
  if (!isNum(chore.failMood) || chore.failMood > 0) err('chore.failMood', '必须 ≤ 0');

  // ── dialog（先校验，event 引用它） ──────────────────────
  const dialog = root.dialog as Record<string, unknown>;
  const dialogs = isArr(dialog.dialogs) ? dialog.dialogs : [];
  const dialogIds = new Set<string>();
  dialogs.forEach((d, i) => {
    const path = `dialog.dialogs[${i}]`;
    if (!isObj(d)) return err(path, '必须是对象');
    if (!isStr(d.id)) err(path + '.id', '缺失');
    else if (dialogIds.has(d.id)) err(path + '.id', `重复：${d.id}`);
    else dialogIds.add(d.id);
    if (!isArr(d.lines) || d.lines.length === 0) err(path + '.lines', '不能为空');
    else d.lines.forEach((line, li) => {
      if (!isStr(line)) return err(`${path}.lines[${li}]`, '必须是文本键');
      if (/[\u4e00-\u9fa5]/.test(line)) err(`${path}.lines[${li}]`, '必须写 textKey，不能直接写中文');
      textKey(line, `${path}.lines[${li}]`);
    });
    if (d.choices !== undefined) {
      if (!isArr(d.choices)) err(path + '.choices', '必须是数组');
      else d.choices.forEach((c, ci) => {
        const cp = `${path}.choices[${ci}]`;
        if (!isObj(c)) return err(cp, '必须是对象');
        if (!isStr(c.id)) err(cp + '.id', '缺失');
        textKey(c.textKey, cp + '.textKey');
        if (c.cond !== undefined) {
          if (!isArr(c.cond)) err(cp + '.cond', '必须是数组');
          else c.cond.forEach((cc, cci) => checkCond(cc, `${cp}.cond[${cci}]`, err));
        }
        checkEffects(c.effects, cp + '.effects', err);
        if (c.next !== null && c.next !== undefined && (!isStr(c.next) || !dialogIds.has(c.next))) {
          err(cp + '.next', `引用了不存在的对话 ${String(c.next)}`);
        }
      });
    }
  });
  dialogs.forEach((d, i) => {
    if (!isObj(d) || !isArr(d.choices)) return;
    d.choices.forEach((c, ci) => {
      if (!isObj(c) || c.next === null || c.next === undefined) return;
      if (!isStr(c.next) || !dialogIds.has(c.next)) err(`dialog.dialogs[${i}].choices[${ci}].next`, '断引用');
    });
  });

  // ── event ───────────────────────────────────────────────
  const event = root.event as Record<string, unknown>;
  const events = isArr(event.events) ? event.events : [];
  const eventIds = new Set<string>();
  events.forEach((e, i) => {
    const path = `event.events[${i}]`;
    if (!isObj(e)) return err(path, '必须是对象');
    if (!isStr(e.id)) err(path + '.id', '缺失');
    else if (eventIds.has(e.id)) err(path + '.id', `重复：${e.id}`);
    else eventIds.add(e.id);
    if (!isStr(e.stage) || !stageIds.has(e.stage)) err(path + '.stage', '不在 stage.json 中');
    if (e.node !== undefined && (!isNum(e.node) || e.node < 1)) err(path + '.node', '必须 ≥ 1');
    if (!isStr(e.timing) || !(TIMINGS as readonly string[]).includes(e.timing)) err(path + '.timing', '枚举非法');
    if (!isNum(e.weight) || e.weight <= 0) err(path + '.weight', '必须 > 0');
    if (typeof e.once !== 'boolean') err(path + '.once', '必须是 boolean');
    if (typeof e.silentMoment !== 'boolean') err(path + '.silentMoment', '必须是 boolean');
    if (!isArr(e.cond)) err(path + '.cond', '必须是数组');
    else e.cond.forEach((c, ci) => checkCond(c, `${path}.cond[${ci}]`, err));
    checkEffects(e.effects, path + '.effects', err);
    if (e.dialogId !== undefined) {
      if (!isStr(e.dialogId) || !dialogIds.has(e.dialogId)) err(path + '.dialogId', `断引用：${String(e.dialogId)}`);
    }
  });
  if (!isObj(event.limits)) err('event.limits', '缺失');
  else {
    if (!isNum(event.limits.maxPerNode) || event.limits.maxPerNode < 1) err('event.limits.maxPerNode', '必须 ≥ 1');
    if (!isNum(event.limits.maxPerTiming) || event.limits.maxPerTiming < 1) err('event.limits.maxPerTiming', '必须 ≥ 1');
  }

  // ── outdoor ─────────────────────────────────────────────
  const outdoor = root.outdoor as Record<string, unknown>;
  if (!isNum(outdoor.dailyCap) || outdoor.dailyCap < 0) err('outdoor.dailyCap', '必须 ≥ 0');
  if (!isNum(outdoor.unlockNode) || outdoor.unlockNode < 1) err('outdoor.unlockNode', '必须 ≥ 1');
  const variants = isArr(outdoor.variants) ? outdoor.variants : [];
  const variantStages = new Set<string>();
  if (variants.length === 0) err('outdoor.variants', '不能为空');
  variants.forEach((v, i) => {
    const path = `outdoor.variants[${i}]`;
    if (!isObj(v)) return err(path, '必须是对象');
    if (!isStr(v.stage) || !stageIds.has(v.stage)) err(path + '.stage', '不在 stage.json 中');
    else if (variantStages.has(v.stage)) err(path + '.stage', `重复：${v.stage}`);
    else variantStages.add(v.stage);
    textKey(v.nameKey, path + '.nameKey');
    textKey(v.descKey, path + '.descKey');
    for (const k of ['energyCost', 'vitality', 'mood', 'bond']) {
      if (!isNum(v[k]) || v[k] < 0) err(`${path}.${k}`, '必须 ≥ 0');
    }
  });
  for (const sid of stageIds) {
    if (!variantStages.has(sid)) err('outdoor.variants', `阶段 ${sid} 缺少户外配置`);
  }

  // ── album ───────────────────────────────────────────────
  const album = root.album as Record<string, unknown>;
  const templates = isArr(album.templates) ? album.templates : [];
  const templateIds = new Set<string>();
  templates.forEach((t, i) => {
    const path = `album.templates[${i}]`;
    if (!isObj(t)) return err(path, '必须是对象');
    if (!isStr(t.id)) err(path + '.id', '缺失');
    else templateIds.add(t.id);
    textKey(t.titleKey, path + '.titleKey');
    textKey(t.bodyKey, path + '.bodyKey');
    if (!isStr(t.layout)) err(path + '.layout', '缺失');
    if (!isArr(t.slots)) err(path + '.slots', '必须是数组');
  });
  if (!isArr(album.rules)) err('album.rules', '必须是数组');
  else (album.rules as unknown[]).forEach((r, i) => {
    const path = `album.rules[${i}]`;
    if (!isObj(r)) return err(path, '必须是对象');
    if (!isStr(r.stage) || !stageIds.has(r.stage)) err(path + '.stage', '不在 stage.json 中');
    if (!isNum(r.count) || r.count < 0) err(path + '.count', '必须 ≥ 0');
    if (!isArr(r.cond)) err(path + '.cond', '必须是数组');
    else r.cond.forEach((c, ci) => checkCond(c, `${path}.cond[${ci}]`, err));
    if (!isArr(r.templatePool) || r.templatePool.length === 0) err(path + '.templatePool', '不能为空');
    else r.templatePool.forEach((t, ti) => {
      if (!isStr(t) || !templateIds.has(t)) err(`${path}.templatePool[${ti}]`, `断引用：${String(t)}`);
    });
  });

  // ── ad ──────────────────────────────────────────────────
  const ad = root.ad as Record<string, unknown>;
  if (ad.policy !== 'strict') err('ad.policy', "必须为 'strict'（v1.2 全量 strict）");
  if (!isNum(ad.globalDailyCap) || ad.globalDailyCap < 1) err('ad.globalDailyCap', '必须 ≥ 1');
  const placements = isArr(ad.placements) ? ad.placements : [];
  const placementIds = new Set<string>();
  let enabledCount = 0;
  const enabledIds: string[] = [];
  if (placements.length !== 7) err('ad.placements', '必须是 7 个广告位（1 启用 + 6 关闭）');
  placements.forEach((p, i) => {
    const path = `ad.placements[${i}]`;
    if (!isObj(p)) return err(path, '必须是对象');
    if (!isStr(p.id)) err(path + '.id', '缺失');
    else if (placementIds.has(p.id)) err(path + '.id', `重复：${p.id}`);
    else placementIds.add(p.id);
    if (typeof p.enabled !== 'boolean') err(path + '.enabled', '必须是 boolean');
    else if (p.enabled) {
      enabledCount++;
      if (isStr(p.id)) enabledIds.push(p.id);
    }
    if (!isObj(p.reward) || !isStr(p.reward.type) || !isNum(p.reward.value)) err(path + '.reward', '需要 type/value');
    if (!isNum(p.dailyCap) || p.dailyCap < 0) err(path + '.dailyCap', '必须 ≥ 0');
    if (!isNum(p.minNode) || p.minNode < 1) err(path + '.minNode', '必须 ≥ 1');
    if (typeof p.silentBlock !== 'boolean') err(path + '.silentBlock', '必须是 boolean');
    textKey(p.entryTextKey, path + '.entryTextKey');
  });
  if (enabledCount !== 1) err('ad.placements', `strict 下只能有 1 个 enabled（当前 ${enabledCount}）`);
  if (enabledIds.length === 1 && enabledIds[0] !== 'energy') err('ad.placements', `strict 白名单只允许 energy（当前 ${enabledIds[0]}）`);
  const energy = placements.find((p) => isObj(p) && p.id === 'energy') as Record<string, unknown> | undefined;
  if (!energy) err('ad.placements', '缺少 energy 位');
  else {
    if (energy.enabled !== true) err('ad.placements.energy.enabled', '必须启用');
    if (energy.dailyCap === undefined || !isNum(energy.dailyCap) || energy.dailyCap < 1 || energy.dailyCap > 2) {
      err('ad.placements.energy.dailyCap', '必须在 1..2（默认 1，配置上限 2）');
    }
    if (energy.minNode !== 2) warn('ad.placements.energy.minNode', '首日禁广应为 2');
    if (!isObj(energy.reward) || energy.reward.type !== 'energy') err('ad.placements.energy.reward', "type 必须为 'energy'");
  }

  // ── app ─────────────────────────────────────────────────
  const app = root.app as Record<string, unknown>;
  if (!isStr(app.name)) err('app.name', '缺失');
  textKey((isObj(app.splash) ? app.splash.textKey : undefined), 'app.splash.textKey');
  if (!isStr(app.version)) err('app.version', '缺失');
  if (!isStr(app.minBaseLib)) err('app.minBaseLib', '缺失');
  if (!isStr(app.configVersion)) err('app.configVersion', '缺失');
  if (app.adPolicy !== 'strict') err('app.adPolicy', "必须为 'strict'");
  if (typeof app.killSwitch !== 'boolean') err('app.killSwitch', '必须是 boolean');
  if (!isObj(app.endpoints)) err('app.endpoints', '缺失');
  if (isObj(app.splash) && !isStr(app.splash.image)) err('app.splash.image', '缺失');

  // ── platform ────────────────────────────────────────────
  const platform = root.platform as Record<string, unknown>;
  if (platform.active !== target) err('platform.active', `必须等于构建 target '${target}'（当前 ${String(platform.active)}）`);
  const section = isObj(platform[target]) ? (platform[target] as Record<string, unknown>) : {};
  if (!isObj(platform[target])) err(`platform.${target}`, '缺失');
  const units = isObj(section.adUnitId) ? section.adUnitId : {};
  if (!isObj(section.adUnitId)) err(`platform.${target}.adUnitId`, '缺失');
  for (const p of placements) {
    if (!isObj(p) || p.enabled !== true) continue;
    if (isStr(p.id) && !isStr(units[p.id])) err(`platform.${target}.adUnitId.${p.id}`, '启用的广告位缺 adUnitId（构建失败）');
  }
  if (!isNum(section.packageLimitMB)) err(`platform.${target}.packageLimitMB`, '缺失');
  else if (section.packageLimitMB !== TARGET_LIMIT[target]) {
    err(`platform.${target}.packageLimitMB`, `必须为 ${TARGET_LIMIT[target]}MB`);
  }
  if (!isObj(section.share) || !isArr(section.share.channels)) err(`platform.${target}.share`, '缺失');
  if (!isObj(section.login) || typeof section.login.force !== 'boolean') err(`platform.${target}.login`, '缺失');

  return { ok: errors.length === 0, errors, warnings };
}

function checkPlaceholders(value: string, path: string, err: (p: string, m: string) => void): void {
  for (const m of value.matchAll(/\{([^}]*)\}/g)) {
    if (!PLACEHOLDERS.has(m[1] as string)) err(path, `非法占位符 {${m[1]}}`);
  }
}

type Err = (path: string, msg: string) => void;

function checkCond(cond: unknown, path: string, err: Err): void {
  if (!isObj(cond)) return err(path, '条件必须是对象');
  if (!isStr(cond.field)) err(path + '.field', '缺失');
  else if (!/^(node|stage|wallet\.\w+|energy|stats\.\w+|flags\.[\w.]+|counters\.\w+|meta\.\w+)$/.test(cond.field)) {
    err(path + '.field', `未知路径 ${cond.field}`);
  }
  if (!isStr(cond.op) || !(COND_OPS as readonly string[]).includes(cond.op)) err(path + '.op', '枚举非法');
  if (!('value' in cond)) err(path + '.value', '缺失');
  else if (cond.op === 'in' && !isArr(cond.value)) err(path + '.value', 'in 需要数组');
  else if (cond.op === 'has' && !isStr(cond.value)) err(path + '.value', 'has 需要字符串');
}

const EFFECT_KEYS = new Set([...STAT_KEYS, 'coin', 'energy', 'stats', 'flags', 'anchor', 'item']);

/** 与 domain/anchor 的 9 类白名单保持一致；data 层不反向依赖 domain */
const ANCHOR_TYPES = new Set([
  'first_night',
  'first_word',
  'first_step',
  'first_smile',
  'first_book',
  'first_share',
  'first_school',
  'first_friend',
  'first_dream',
]);

function checkEffects(effects: unknown, path: string, err: Err): void {
  if (!isObj(effects)) return err(path, '必须是对象');
  for (const [k, v] of Object.entries(effects)) {
    if (!EFFECT_KEYS.has(k)) {
      err(path + '.' + k, '未知效果字段');
      continue;
    }
    if (k === 'stats') {
      if (!isObj(v)) err(path + '.stats', '必须是对象');
      else for (const [sk, sv] of Object.entries(v)) {
        if (!(STAT_KEYS as readonly string[]).includes(sk)) err(path + '.stats.' + sk, '未知维度');
        if (!isNum(sv)) err(path + '.stats.' + sk, '必须是数字');
      }
      continue;
    }
    if ((STAT_KEYS as readonly string[]).includes(k)) {
      if (!isNum(v)) err(path + '.' + k, '必须是数字');
      else if (Math.abs(v) > 50) err(path + '.' + k, '单次事件改动绝对值不能 > 50');
      continue;
    }
    if (k === 'coin' || k === 'energy') {
      if (!isNum(v)) err(path + '.' + k, '必须是数字');
      continue;
    }
    if (k === 'flags') {
      if (!isObj(v)) err(path + '.flags', '必须是对象');
      continue;
    }
    if (k === 'anchor') {
      if (!isObj(v) || !isStr(v.id) || !isStr(v.type)) err(path + '.anchor', '需要 id/type');
      else if (!ANCHOR_TYPES.has(v.type)) err(path + '.anchor.type', `未知锚点类型 ${v.type}`);
      continue;
    }
    if (k === 'item') {
      if (!isObj(v) || !isStr(v.id) || !isNum(v.n)) err(path + '.item', '需要 id/n');
    }
  }
}
