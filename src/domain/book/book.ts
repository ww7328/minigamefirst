import type { BookConfig, BookDef } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';
import type { EffectLimits } from '../story/effects';

/**
 * 共读（T-06）：纯函数状态机，UI 只负责翻页动画与计时。
 * 规则：单页停留 ≥ minPageStayMs；讲解扣 1 精力并将该页知识 ×multiplier；
 * 读完记一次 meta.bookReads（复读按 repeatFalloff 衰减）；每日上限 dailyCap。
 */

export interface BookSession {
  bookId: string;
  pages: number;
  page: number;
  enteredAt: number;
  explained: number[];
  knowledge: number;
  /** 本次复读系数（开始阅读时锁定，避免中途改变） */
  falloff: number;
  done: boolean;
  quizAnswered: boolean;
}

export type BookStartReason = 'unknown' | 'stage' | 'cap' | 'notOwned';
export type BookTurnReason = 'fast' | 'done';

export function findBook(cfg: BookConfig, bookId: string): BookDef | null {
  return cfg.books.find((b) => b.id === bookId) ?? null;
}

/** 复读衰减：第 1 次 = 1，之后按 repeatFalloff 依次递减 */
export function repeatFalloff(cfg: BookDef, reads: number): number {
  if (reads <= 0) return 1;
  const table = cfg.repeatFalloff;
  return table[Math.min(reads, table.length - 1)] ?? 0.1;
}

export type StartBookResult =
  | { ok: true; session: BookSession }
  | { ok: false; reason: BookStartReason };

export function startBook(
  cfg: BookConfig,
  save: SaveV1,
  bookId: string,
  now: number,
): StartBookResult {
  const book = findBook(cfg, bookId);
  if (!book) return { ok: false, reason: 'unknown' };
  if (book.stage !== save.stage) return { ok: false, reason: 'stage' };
  if (save.counters.readToday >= cfg.dailyCap) return { ok: false, reason: 'cap' };
  if (book.price > 0 && !save.inventory.books.includes(book.id)) return { ok: false, reason: 'notOwned' };
  const reads = save.meta.bookReads[book.id] ?? 0;
  return {
    ok: true,
    session: {
      bookId,
      pages: book.pages,
      page: 0,
      enteredAt: now,
      explained: [],
      knowledge: 0,
      falloff: repeatFalloff(book, reads),
      done: false,
      quizAnswered: false,
    },
  };
}

/** 翻页：返回本页结算的知识（整数，向下取整） */
export function turnPage(
  cfg: BookConfig,
  book: BookDef,
  session: BookSession,
  now: number,
): { ok: boolean; reason?: BookTurnReason; session: BookSession; gained: number } {
  if (session.done) return { ok: false, reason: 'done', session, gained: 0 };
  if (now - session.enteredAt < cfg.minPageStayMs) {
    return { ok: false, reason: 'fast', session, gained: 0 };
  }
  const explained = session.explained.includes(session.page);
  const base = book.pageKnowledge * session.falloff * (explained ? cfg.explain.multiplier : 1);
  const gained = Math.max(0, Math.floor(base));
  const nextPage = session.page + 1;
  return {
    ok: true,
    gained,
    session: {
      ...session,
      page: nextPage,
      enteredAt: now,
      knowledge: session.knowledge + gained,
      done: nextPage >= session.pages,
    },
  };
}

/** 讲解当前页：扣精力，同页只允许一次 */
export function explainPage(
  cfg: BookConfig,
  save: SaveV1,
  session: BookSession,
  limits: EffectLimits,
): { ok: boolean; reason?: 'explained' | 'energy' | 'done'; save: SaveV1; session: BookSession } {
  if (session.done) return { ok: false, reason: 'done', save, session };
  if (session.explained.includes(session.page)) return { ok: false, reason: 'explained', save, session };
  if (save.energy.value < cfg.explain.cost) return { ok: false, reason: 'energy', save, session };
  const next = structuredClone(save);
  next.energy.value = Math.round(Math.min(limits.energyMax, next.energy.value - cfg.explain.cost));
  return {
    ok: true,
    save: next,
    session: { ...session, explained: [...session.explained, session.page] },
  };
}

/** 气泡页码：everyPages 轮转，首页与末页不出 */
export function bubbleForPage(cfg: BookConfig, page: number, pages: number): boolean {
  if (page <= 0 || page >= pages - 1) return false;
  const cycle = cfg.bubble.everyPages;
  if (cycle.length === 0) return false;
  const step = cycle[page % cycle.length] ?? cycle[0] ?? 2;
  return step > 0 && page % step === 0;
}

export interface BookFinishResult {
  save: SaveV1;
  knowledge: number;
  readsBefore: number;
  falloff: number;
  quizCorrect: boolean;
}

/** 读完结算：写知识/日计数/复读次数/奖励；幂等由 UI 的 done 标记保证 */
export function finishBook(
  cfg: BookConfig,
  save: SaveV1,
  book: BookDef,
  session: BookSession,
  quizCorrect: boolean,
): BookFinishResult {
  const out = structuredClone(save);
  const readsBefore = out.meta.bookReads[book.id] ?? 0;
  out.stats.knowledge += session.knowledge;
  out.counters.readToday += 1;
  if (!out.counters.readBooks.includes(book.id)) out.counters.readBooks.push(book.id);
  out.meta.bookReads[book.id] = readsBefore + 1;
  out.flags[`bookDone_${book.id}`] = true;
  const reward = cfg.reward ?? { mood: 2, bond: 1 };
  out.stats.mood = Math.min(100, out.stats.mood + reward.mood);
  out.stats.bond += reward.bond;
  if (!session.quizAnswered) session.quizAnswered = quizCorrect;
  return {
    save: out,
    knowledge: session.knowledge,
    readsBefore,
    falloff: session.falloff,
    quizCorrect,
  };
}

/** 读后感题目：按已读次数轮转，避免每次同一题 */
export function quizFor(book: BookDef, reads: number): { textKey: string; correct: number } | null {
  if (book.quiz.length === 0) return null;
  return book.quiz[reads % book.quiz.length] ?? book.quiz[0] ?? null;
}

/** 3 选 1 的通用选项文案键；正确项由配置 correct 决定（正式题面待策划补） */
export function quizOptions(quiz: { correct: number }): Array<{ index: number; textKey: string; correct: boolean }> {
  return [0, 1, 2].map((index) => ({
    index,
    textKey: `book.quiz.opt.${index}`,
    correct: index === quiz.correct,
  }));
}
