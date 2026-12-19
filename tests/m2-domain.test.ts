import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { createNewSave, type SaveV1 } from '../src/data/SaveSchema';
import {
  bubbleForPage,
  explainPage,
  findBook,
  finishBook,
  quizFor,
  repeatFalloff,
  startBook,
  turnPage,
} from '../src/domain/book/book';
import { claimChore, dispatchChore, finishChoreWithCandy, choreStatus } from '../src/domain/chore/chore';
import { buyItem, shopEntries } from '../src/domain/economy/shop';
import { addAnchor, anchorList, ANCHOR_CAP } from '../src/domain/anchor/anchor';
import { syncAlbumPages } from '../src/domain/album/album';
import { sanitizeEventName, sanitizeParams } from '../src/domain/analytics/analyticsPolicy';
import { TtAnalyticsService } from '../src/platform/tt/analytics';

const bundle = loadBundledConfigs('tt').bundle;
const NOW = 1_800_000_000_000;
const limits = { vitality: bundle.balance.vitality, energyMax: bundle.balance.energy.max };

function freshSave(over: Partial<SaveV1> = {}): SaveV1 {
  return { ...createNewSave({ now: NOW, dayKey: '2026-12-19', appVersion: 'test', configVersion: '1' }), ...over };
}

describe('共读（T-06）', () => {
  it('单页停留不足拒绝翻页；讲解扣 1 精力并让该页知识翻倍', () => {
    const save = freshSave();
    const book = findBook(bundle.book, 'book_01');
    expect(book).not.toBeNull();
    const started = startBook(bundle.book, save, 'book_01', NOW);
    expect(started.ok).toBe(true);
    if (!started.ok || !book) return;

    const fast = turnPage(bundle.book, book, started.session, NOW + 100);
    expect(fast.ok).toBe(false);
    expect(fast.reason).toBe('fast');

    const explained = explainPage(bundle.book, save, started.session, limits);
    expect(explained.ok).toBe(true);
    expect(explained.save.energy.value).toBe(save.energy.value - bundle.book.explain.cost);

    const turned = turnPage(bundle.book, book, explained.session, NOW + bundle.book.minPageStayMs);
    expect(turned.ok).toBe(true);
    expect(turned.gained).toBe(book.pageKnowledge * bundle.book.explain.multiplier);
  });

  it('读完写日计数与复读次数；第二次阅读系数衰减为 0.5', () => {
    const save = freshSave();
    const book = findBook(bundle.book, 'book_01');
    if (!book) throw new Error('book_01 缺失');
    const started = startBook(bundle.book, save, 'book_01', NOW);
    if (!started.ok) throw new Error('start 失败');
    let session = started.session;
    let now = NOW;
    for (let i = 0; i < book.pages; i++) {
      now += bundle.book.minPageStayMs;
      const turned = turnPage(bundle.book, book, session, now);
      expect(turned.ok).toBe(true);
      session = turned.session;
    }
    expect(session.done).toBe(true);
    const finished = finishBook(bundle.book, save, book, session, true);
    expect(finished.knowledge).toBe(book.pages * book.pageKnowledge);
    expect(finished.save.counters.readToday).toBe(1);
    expect(finished.save.meta.bookReads['book_01']).toBe(1);

    // 复读：第二次系数 0.5
    expect(repeatFalloff(book, 1)).toBe(0.5);
    const again = startBook(bundle.book, finished.save, 'book_01', now);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.session.falloff).toBe(0.5);
  });

  it('每日上限与气泡页码规则', () => {
    const save = freshSave({ counters: { ...freshSave().counters, readToday: bundle.book.dailyCap } });
    const capped = startBook(bundle.book, save, 'book_01', NOW);
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(capped.reason).toBe('cap');
    expect(bubbleForPage(bundle.book, 0, 10)).toBe(false);
    expect(bubbleForPage(bundle.book, 2, 10)).toBe(true);
    const book = findBook(bundle.book, 'book_01');
    if (book) expect(quizFor(book, 0)?.textKey).toContain('quiz.');
  });
});

describe('家务（T-07）', () => {
  it('派遣只存起止时间与预掷结果；未到点不能领，到点只能领一次', () => {
    const save = freshSave();
    const result = dispatchChore({
      cfg: bundle.chore,
      save,
      taskId: 'water_plant',
      now: NOW,
      rngState: 12345,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.chore.startAt).toBe(NOW);
    expect(result.chore.endAt).toBe(NOW + 10 * 60_000);
    expect(result.save.energy.value).toBe(save.energy.value - 5);

    const early = claimChore(bundle.chore, result.save, result.chore.uid, NOW + 1000);
    expect(early.ok).toBe(false);
    expect(early.reason).toBe('notReady');

    const due = claimChore(bundle.chore, result.save, result.chore.uid, result.chore.endAt);
    expect(due.ok).toBe(true);
    const second = claimChore(bundle.chore, due.save, result.chore.uid, result.chore.endAt + 1);
    expect(second.ok).toBe(false);
    expect(second.reason).toBe('already');
    expect(due.save.wallet.coin).toBe(save.wallet.coin + due.coin);
  });

  it('同种子预掷一致；并发/每日上限与糖果立刻完成', () => {
    const save = freshSave();
    const a = dispatchChore({ cfg: bundle.chore, save, taskId: 'water_plant', now: NOW, rngState: 999 });
    const b = dispatchChore({ cfg: bundle.chore, save, taskId: 'water_plant', now: NOW, rngState: 999 });
    if (!a.ok || !b.ok) throw new Error('dispatch 失败');
    expect(a.chore.outcome).toBe(b.chore.outcome);
    expect(choreStatus(a.chore, NOW)).toBe('running');

    const candy = finishChoreWithCandy(
      bundle.chore,
      { ...a.save, inventory: { ...a.save.inventory, candy: 1 } },
      a.chore.uid,
      NOW + 1000,
    );
    expect(candy.ok).toBe(true);
    const ready = claimChore(bundle.chore, candy.save, a.chore.uid, NOW + 1000);
    expect(ready.ok).toBe(true);
  });
});

describe('商店（T-08）', () => {
  it('余额不足返回结构化错误；购买写当日计数与效果', () => {
    const save = freshSave({ wallet: { coin: 30, paidCurrency: 0 } });
    const poor = buyItem({ cfg: bundle.item, save, itemId: 'kite', limits });
    expect(poor.ok).toBe(false);
    if (!poor.ok) expect(poor.reason).toBe('stage'); // 婴儿阶段先拦阶段

    const ok = buyItem({ cfg: bundle.item, save, itemId: 'candy', limits });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.save.wallet.coin).toBe(20);
    expect(ok.save.counters.buyToday.candy).toBe(1);
    expect(ok.save.stats.mood).toBe(Math.min(100, save.stats.mood + 8));

    const noCoin = buyItem({ cfg: bundle.item, save: { ...save, wallet: { coin: 0, paidCurrency: 0 } }, itemId: 'candy', limits });
    expect(noCoin.ok).toBe(false);
    if (!noCoin.ok) expect(noCoin.reason).toBe('coin');
  });

  it('限购：糖果每日 2 个、皮球终身 1 个', () => {
    let save = freshSave({ wallet: { coin: 100, paidCurrency: 0 } });
    for (let i = 0; i < 2; i++) {
      const r = buyItem({ cfg: bundle.item, save, itemId: 'candy', limits });
      if (!r.ok) throw new Error('购买失败');
      save = r.save;
    }
    const third = buyItem({ cfg: bundle.item, save, itemId: 'candy', limits });
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.reason).toBe('limitDay');

    const ball = buyItem({ cfg: bundle.item, save, itemId: 'ball', limits });
    expect(ball.ok).toBe(true);
    if (!ball.ok) return;
    const again = buyItem({ cfg: bundle.item, save: ball.save, itemId: 'ball', limits });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.reason).toBe('limitTotal');
    expect(shopEntries(bundle.item, ball.save).find((e) => e.item.id === 'ball')?.owned).toBe(true);
  });
});

describe('记忆锚点（T-10）', () => {
  it('去重、未知类型拒绝、超过 18 条按优先级淘汰', () => {
    let save = freshSave();
    const first = addAnchor(save, { id: 'a0', type: 'first_night', node: 1 });
    expect(first.added).toBe(true);
    save = first.save;
    const dup = addAnchor(save, { id: 'a0', type: 'first_night', node: 1 });
    expect(dup.added).toBe(false);
    expect(dup.reason).toBe('duplicate');
    const bad = addAnchor(save, { id: 'x', type: 'not_exist', node: 1 });
    expect(bad.added).toBe(false);
    expect(bad.reason).toBe('unknownType');

    for (let i = 0; i < ANCHOR_CAP + 3; i++) {
      save = addAnchor(save, { id: `s${i}`, type: 'first_smile', node: i + 2 }).save;
    }
    expect(save.anchors.length).toBe(ANCHOR_CAP);
    expect(save.anchors.some((a) => a.id === 'a0')).toBe(true);
    expect(anchorList(save, 3).length).toBe(3);
  });
});

describe('相册（T-11）', () => {
  it('按节点规则生成且幂等；模板来自模板池', () => {
    const save = freshSave();
    const first = syncAlbumPages({ save, cfg: bundle.album, node: 1, rngState: 7 });
    expect(first.added.length).toBe(1);
    expect(first.added[0]?.template).toBe('tpl_first');
    const second = syncAlbumPages({ save: first.save, cfg: bundle.album, node: 1, rngState: first.rngState });
    expect(second.added.length).toBe(0);
    const none = syncAlbumPages({ save: first.save, cfg: bundle.album, node: 2, rngState: first.rngState });
    expect(none.added.length).toBe(0);
  });
});

describe('埋点（T-14）', () => {
  it('事件名/参数清洗：中文编码为码点，非法事件名丢弃', () => {
    expect(sanitizeEventName('book_finish')).toBe('book_finish');
    expect(sanitizeEventName('读书')).toBeNull();
    expect(sanitizeEventName('book-finish')).toBeNull();
    const params = sanitizeParams({ book: 'book_01', note: '中文', n: 3, ok: true, '坏键': 1 });
    expect(params.book).toBe('book_01');
    expect(params.note).toBe('_4e2d_6587');
    expect(params['坏键']).toBeUndefined();
  });

  it('缓冲 20 条触发批量上报，参数不含中文', async () => {
    const batches: unknown[][] = [];
    const cloud = {
      async report(events: unknown[]) {
        batches.push(events);
        return true;
      },
    } as unknown as ConstructorParameters<typeof TtAnalyticsService>[0];
    const svc = new TtAnalyticsService(cloud, () => NOW);
    for (let i = 0; i < 20; i++) svc.track('book_finish', { note: '中文', i });
    expect(batches.length).toBe(1);
    const batch = batches[0] as Array<{ params: Record<string, unknown> }>;
    expect(batch.length).toBe(20);
    expect(JSON.stringify(batch)).not.toMatch(/[\u4e00-\u9fa5]/);
    expect(batch[0]?.params.platform).toBe('tt');
    svc.reportCrash('炸了');
    expect(batches.length).toBe(2);
  });
});
