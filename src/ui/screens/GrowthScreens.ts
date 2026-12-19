import { Container, Graphics, Sprite } from '../../render';
import { Button } from '../../render/ui/Button';
import { Label } from '../../render/ui/Label';
import { ART } from '../artKeys';
import { applyButtonSkin } from '../skin';
import { COLORS, LAYOUT } from '../theme';
import type { ScreenContext, ScreenLike } from './context';
import type { BookViewState } from '../../app/App';

/**
 * M2 玩法界面（T-06/07/08/11）：
 * 成长面板 → 共读 / 家务 / 商店 / 相册。
 * 所有判定都在 domain（纯函数），这里只做布局、文案与按钮状态。
 */

interface LabelOpts {
  size?: number;
  color?: string;
  weight?: 'normal' | 'bold';
  wordWrap?: boolean;
  wordWrapWidth?: number;
  lineHeight?: number;
  align?: 'left' | 'center' | 'right';
}

/** 面板屏基类：背景 + 标题 + 返回 + 可重建的内容层 */
abstract class PanelScreen implements ScreenLike {
  readonly view = new Container();
  protected readonly layer = new Container();
  protected readonly buttons: Button[] = [];
  protected readonly ctx: ScreenContext;
  protected readonly top: number;
  protected status: Label | null = null;
  protected lastStatusText = '';
  protected destroyed = false;
  private readonly root: ScreenContext;
  private readonly onBack: () => void;

  constructor(ctx: ScreenContext, titleKey: string, onBack: () => void, hintKey?: string) {
    this.ctx = ctx;
    this.root = ctx;
    this.onBack = onBack;
    this.top = ctx.safeArea.top;
    const { app, factory, art } = ctx;

    const bg = new Graphics();
    bg.beginFill(COLORS.bg);
    bg.drawRect(0, 0, LAYOUT.width, LAYOUT.height);
    bg.endFill();
    this.view.addChild(bg);
    art.when(ART.bgRoomDay, (tex) => {
      if (this.destroyed) return;
      const s = new Sprite(tex);
      s.width = LAYOUT.width;
      s.height = LAYOUT.height;
      this.view.addChildAt(s, 0);
      bg.visible = false;
    });

    const paper = new Graphics();
    paper.beginFill(0xfffaf3, 0.96);
    paper.drawRoundedRect(24, this.top + 110, 702, 1140, 34);
    paper.endFill();
    paper.lineStyle(4, 0xe2d3c3, 1);
    paper.drawRoundedRect(24, this.top + 110, 702, 1140, 34);
    this.view.addChild(paper);

    const title = new Label(factory, app.text(titleKey), { size: 38, weight: 'bold' });
    title.centerAt(375, this.top + 68);
    this.view.addChild(title);

    const back = new Button(factory, app.text('share.back'), 40, this.top + 34, {
      w: 130,
      h: 56,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 22,
    });
    back.onTap(() => this.onBack());
    this.buttons.push(back);
    this.view.addChild(back);
    applyButtonSkin(art, back, ART.btnSoft, ART.btnSoftDown, 12);

    if (hintKey) {
      const hint = new Label(factory, app.text(hintKey), {
        size: 24,
        color: COLORS.sub,
        wordWrap: true,
        wordWrapWidth: 620,
        align: 'center',
        lineHeight: 32,
      });
      hint.position.set(65, this.top + 128);
      this.view.addChild(hint);
    }

    this.view.addChild(this.layer);
  }

  protected label(text: string, x: number, y: number, opts: LabelOpts = {}): Label {
    const l = new Label(this.root.factory, text, {
      size: opts.size ?? 26,
      color: opts.color ?? COLORS.ink,
      weight: opts.weight ?? 'normal',
      wordWrap: opts.wordWrap ?? false,
      wordWrapWidth: opts.wordWrapWidth ?? 560,
      lineHeight: opts.lineHeight ?? 34,
      align: opts.align ?? 'left',
    });
    l.position.set(x, y);
    this.layer.addChild(l);
    return l;
  }

  protected addButton(
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    onTap: () => void,
    opts: { bg?: number; color?: string; size?: number; enabled?: boolean; skin?: boolean } = {},
  ): Button {
    const b = new Button(this.root.factory, text, x, y, {
      w,
      h,
      bg: opts.bg ?? COLORS.accent,
      bgPressed: COLORS.accentPressed,
      color: opts.color ?? '#fffaf2',
      size: opts.size ?? 26,
    });
    b.onTap(onTap);
    if (opts.enabled === false) b.setEnabled(false);
    this.buttons.push(b);
    this.layer.addChild(b);
    if (opts.skin !== false) applyButtonSkin(this.ctx.art, b, ART.btnPrimary, ART.btnPrimaryDown, 14);
    return b;
  }

  protected addRow(x: number, y: number, w: number, h: number, tint = 0xfffaf3): void {
    const g = new Graphics();
    g.beginFill(tint, 0.98);
    g.drawRoundedRect(x, y, w, h, 20);
    g.endFill();
    g.lineStyle(2, 0xe7d9cb, 1);
    g.drawRoundedRect(x, y, w, h, 20);
    this.layer.addChild(g);
  }

  /** 重建内容层：保留返回按钮，销毁动态按钮 */
  protected clearLayer(): void {
    for (const b of this.buttons.slice(1)) {
      this.layer.removeChild(b);
      b.destroy({ children: true });
    }
    this.buttons.length = 1;
    for (const child of this.layer.removeChildren()) child.destroy({ children: true });
    this.status = null;
  }

  protected setStatus(text: string): void {
    this.lastStatusText = text;
    if (!this.status) {
      this.status = new Label(this.root.factory, text, {
        size: 24,
        color: COLORS.sub,
        wordWrap: true,
        wordWrapWidth: 620,
        align: 'center',
        lineHeight: 32,
      });
      this.status.position.set(65, 1200);
      this.view.addChild(this.status);
    }
    this.status.setContent(text);
  }

  onDown(p: { x: number; y: number }): void {
    for (const b of this.buttons) {
      if (b.contains(p)) b.press();
      else b.cancel();
    }
  }

  onUp(p: { x: number; y: number }): void {
    for (const b of this.buttons) {
      if (b.contains(p)) b.release();
      else b.cancel();
    }
  }

  debugState(): Record<string, unknown> {
    return { status: this.lastStatusText, buttons: this.buttons.length };
  }

  destroy(): void {
    this.destroyed = true;
  }
}

/** 成长面板：幼儿园 7 节点进度 + 四个入口 */
export class GrowthScreen extends PanelScreen {
  constructor(ctx: ScreenContext) {
    super(ctx, 'growth.title', () => ctx.goHome(), 'growth.hint');
    this.refresh();
  }

  refresh(): void {
    if (this.destroyed) return;
    this.clearLayer();
    const { app, factory } = this.ctx;
    const s = app.growthSummary();
    const nodeText = app.text('growth.node', { n: String(s.node) });
    const node = new Label(factory, `${s.stageName} · ${nodeText}（${s.nodeStart}-${s.nodeEnd}）`, {
      size: 24,
      color: COLORS.sub,
    });
    node.position.set(60, this.top + 176);
    this.layer.addChild(node);

    const anchors = new Label(factory, app.text('growth.anchors', { n: String(s.anchors) }), {
      size: 22,
      color: COLORS.sub,
    });
    anchors.position.set(470, this.top + 176);
    this.layer.addChild(anchors);

    const cards: Array<{ key: string; go: () => void; badge?: string }> = [
      { key: 'growth.read', go: () => this.ctx.goBook() },
      { key: 'growth.chore', go: () => this.ctx.goChore(), badge: s.choresReady > 0 ? String(s.choresReady) : undefined },
      { key: 'growth.shop', go: () => this.ctx.goShop() },
      { key: 'growth.album', go: () => this.ctx.goAlbum() },
    ];
    cards.forEach((card, i) => {
      const x = 60 + (i % 2) * 330;
      const y = this.top + 240 + Math.floor(i / 2) * 300;
      const text = card.badge ? `${app.text(card.key)} · ${card.badge}` : app.text(card.key);
      this.addButton(text, x, y, 300, 260, card.go, {
        bg: i % 2 === 0 ? COLORS.accent : 0xb9c8a6,
        size: 34,
      });
    });

    // 事件对话：引擎入队后在这里露出（避免主界面被弹层打断）
    const dialog = app.currentDialog();
    if (dialog) {
      this.addRow(48, this.top + 820, 654, 260, 0xf7efe4);
      this.label(dialog.text, 72, this.top + 842, {
        size: 25,
        wordWrap: true,
        wordWrapWidth: 600,
        lineHeight: 34,
      });
      if (dialog.choices.length > 0) {
        dialog.choices.slice(0, 2).forEach((c, i) => {
          this.addButton(
            c.text,
            72 + i * 300,
            this.top + 990,
            280,
            64,
            () => {
              app.chooseDialog(c.id);
              this.refresh();
            },
            { size: 21 },
          );
        });
      } else {
        this.addButton(
          app.text('growth.continue'),
          500,
          this.top + 990,
          170,
          64,
          () => {
            app.advanceDialog();
            this.refresh();
          },
          { size: 22 },
        );
      }
    }

    this.setStatus(app.text('growth.hint'));
  }

  override debugState(): Record<string, unknown> {
    return { ...super.debugState(), growth: this.ctx.app.growthSummary() };
  }
}

function bookReasonKey(reason?: string): string {
  if (reason === 'cap') return 'book.capped';
  if (reason === 'notOwned') return 'book.notOwned';
  if (reason === 'stage') return 'book.lockedStage';
  return 'book.notOwned';
}

/** 共读：书单 → 翻页/讲解 → 读后感 3 选 1 */
export class BookScreen extends PanelScreen {
  private bubbleShownFor = -1;
  private bubbleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: ScreenContext) {
    super(ctx, 'growth.read', () => {
      ctx.app.cancelBook();
      ctx.goGrowth();
    });
    this.refresh();
  }

  refresh(): void {
    if (this.destroyed) return;
    this.clearLayer();
    if (this.bubbleTimer) {
      clearTimeout(this.bubbleTimer);
      this.bubbleTimer = null;
    }
    const view = this.ctx.app.bookView();
    if (!view) this.renderList();
    else if (view.done === true) this.renderQuiz();
    else this.renderPage(view);
  }

  private renderList(): void {
    const { app } = this.ctx;
    this.setStatus(app.text('book.hint'));
    const books = app.bookList();
    books.forEach((b, i) => {
      const y = this.top + 190 + i * 116;
      this.addRow(48, y, 654, 104);
      const title = this.label(String(b.title), 72, y + 18, { size: 28, weight: 'bold' });
      void title;
      this.label(
        `第 ${b.pages} 页 · 已读 ${b.reads} 次 · 系数 ${b.falloff}`,
        72,
        y + 60,
        { size: 21, color: COLORS.sub },
      );
      const canStart = b.owned === true && b.capped !== true;
      this.addButton(
        b.owned === true ? app.text('book.cover') : app.text('book.notOwned'),
        500,
        y + 20,
        170,
        64,
        () => {
          const result = app.beginBook(String(b.id));
          if (!result.ok) this.setStatus(app.text(bookReasonKey(result.reason)));
          this.refresh();
        },
        { size: 24, enabled: canStart, bg: canStart ? COLORS.accent : COLORS.panelEdge, color: canStart ? '#fffaf2' : COLORS.ink },
      );
    });
  }

  private renderPage(view: BookViewState): void {
    const { app } = this.ctx;
    const page = Number(view.page ?? 0);
    const pages = Number(view.pages ?? 0);
    this.label(String(view.title), 60, this.top + 190, { size: 32, weight: 'bold' });
    this.label(app.text('book.page', { n: String(page + 1) }), 60, this.top + 246, { size: 26, color: COLORS.sub });
    this.label(`本书已积累知识 ${String(view.knowledge)}`, 470, this.top + 246, { size: 21, color: COLORS.sub });

    const body = this.label(app.text('book.hint'), 80, this.top + 340, {
      size: 30,
      color: COLORS.ink,
      wordWrap: true,
      wordWrapWidth: 590,
      lineHeight: 44,
    });
    void body;

    // 气泡：按配置页码出现，超时自动消失
    if (view.bubble === true && this.bubbleShownFor !== page) {
      this.bubbleShownFor = page;
      const bubble = this.label(app.text('book.bubble'), 90, this.top + 300, {
        size: 26,
        color: COLORS.ink,
        wordWrap: true,
        wordWrapWidth: 540,
      });
      const timeout = app.configs.book.bubble.timeoutMs;
      this.bubbleTimer = setTimeout(() => {
        bubble.visible = false;
      }, timeout);
    }

    const explained = view.explained === true;
    this.addButton(
      explained ? app.text('book.explained') : app.text('book.explain.short'),
      60,
      this.top + 960,
      330,
      78,
      () => {
        const result = app.explainBookPage();
        if (!result.ok) {
          this.setStatus(app.text(result.reason === 'energy' ? 'book.noEnergy' : 'book.explained'));
        }
        this.refresh();
      },
      { size: 26, enabled: !explained, bg: explained ? COLORS.panelEdge : 0xb9c8a6, color: explained ? COLORS.ink : '#fffaf2' },
    );
    this.label(app.text('book.explain.cost'), 72, this.top + 1052, { size: 20, color: COLORS.sub });

    this.addButton(
      app.text('book.page', { n: String(Math.min(page + 2, pages)) }),
      410,
      this.top + 960,
      280,
      78,
      () => {
        const result = app.turnBookPage();
        if (!result.ok) this.setStatus(app.text('book.tooFast'));
        this.refresh();
      },
      { size: 26 },
    );

    this.setStatus(
      app.text('book.hint') + (explained ? ` · ${app.text('book.explained')}` : ''),
    );
  }

  private renderQuiz(): void {
    const { app } = this.ctx;
    const quiz = app.bookQuizView();
    const view = app.bookView();
    this.label(app.text('book.done', { n: String(view?.knowledge ?? 0) }), 60, this.top + 200, {
      size: 30,
      weight: 'bold',
    });
    if (!quiz) {
      this.addButton(app.text('book.finish'), 240, this.top + 380, 270, 78, () => {
        app.cancelBook();
        this.ctx.goGrowth();
      });
      return;
    }
    this.label(app.text('book.quiz'), 60, this.top + 280, { size: 26, color: COLORS.sub });
    this.label(app.text(quiz.textKey), 60, this.top + 330, { size: 30, wordWrap: true, wordWrapWidth: 620 });
    quiz.options.forEach((opt, i) => {
      this.addButton(
        app.text(opt.textKey),
        60,
        this.top + 430 + i * 96,
        630,
        76,
        () => {
          const result = app.finishBookReading(opt.index);
          app.platform.audio.playSfx('chime');
          this.setStatus(
            result.ok
              ? `${app.text(result.correct ? 'book.quizRight' : 'book.quizWrong')} · ${app.text('book.done', { n: String(result.knowledge ?? 0) })}`
              : app.text('book.quizWrong'),
          );
          this.refresh();
        },
        { size: 26, bg: COLORS.panelEdge, color: COLORS.ink },
      );
    });
  }

  override debugState(): Record<string, unknown> {
    return {
      ...super.debugState(),
      book: this.ctx.app.bookView(),
      quiz: this.ctx.app.bookQuizView(),
      books: this.ctx.app.bookList(),
    };
  }

  override destroy(): void {
    if (this.bubbleTimer) clearTimeout(this.bubbleTimer);
    this.ctx.app.cancelBook();
    super.destroy();
  }
}

function choreReasonKey(reason?: string): string {
  if (reason === 'cap') return 'chore.cap';
  if (reason === 'energy') return 'chore.energy';
  if (reason === 'locked') return 'chore.locked';
  if (reason === 'stage') return 'chore.stage';
  if (reason === 'concurrent') return 'chore.concurrent';
  return 'chore.cap';
}

/** 家务：派遣（预掷结果）→ 到点领取（只能领一次） */
export class ChoreScreen extends PanelScreen {
  constructor(ctx: ScreenContext) {
    super(ctx, 'growth.chore', () => ctx.goGrowth(), 'chore.hint');
    this.refresh();
  }

  refresh(): void {
    if (this.destroyed) return;
    this.clearLayer();
    const { app } = this.ctx;
    app.choreList().forEach((task, i) => {
      const y = this.top + 190 + i * 104;
      this.addRow(48, y, 654, 92);
      this.label(String(task.name), 72, y + 16, { size: 27, weight: 'bold' });
      this.label(
        `${task.durationMin} 分钟 · 金币 +${task.coin} · 精力 -${task.energyCost} · 已完成 ${task.done}`,
        72,
        y + 54,
        { size: 20, color: COLORS.sub },
      );
      const blocked = task.blocked as string | null;
      this.addButton(
        blocked ? app.text(choreReasonKey(blocked)) : app.text('chore.dispatch'),
        480,
        y + 14,
        200,
        64,
        () => {
          const result = app.dispatchChore(String(task.id));
          if (!result.ok) this.setStatus(app.text(choreReasonKey(result.reason)));
          this.refresh();
        },
        { size: 22, enabled: !blocked },
      );
    });

    const pending = app.pendingChores();
    const titleY = this.top + 190 + app.choreList().length * 104 + 24;
    this.label(app.text('chore.title'), 48, titleY, { size: 26, weight: 'bold', color: COLORS.sub });
    if (pending.length === 0) {
      this.setStatus(app.text('chore.hint'));
      return;
    }
    pending.slice(-4).forEach((p, i) => {
      const y = titleY + 44 + i * 96;
      this.addRow(48, y, 654, 84, 0xf7efe4);
      const status = String(p.status);
      const statusText =
        status === 'ready' ? app.text('chore.ready') : status === 'done' ? app.text('chore.done') : app.text('chore.running');
      this.label(`${String(p.name)} · ${statusText}`, 72, y + 14, { size: 24 });
      const remainMin = Math.ceil(Number(p.remainingMs ?? 0) / 60000);
      this.label(
        status === 'running' ? `${remainMin} 分钟` : status === 'ready' ? app.text('chore.claim') : '',
        72,
        y + 50,
        { size: 20, color: COLORS.sub },
      );
      if (status === 'ready') {
        this.addButton(app.text('chore.claim'), 500, y + 12, 170, 60, () => {
          const result = app.claimChore(String(p.uid));
          if (result.ok) {
            app.platform.audio.playSfx('chime');
            this.setStatus(
              result.outcome === 'fail'
                ? app.text('chore.fail')
                : app.text('chore.result', { n: String(result.coin ?? 0) }),
            );
          } else {
            this.setStatus(app.text(result.reason === 'already' ? 'chore.done' : 'chore.running'));
          }
          this.refresh();
        }, { size: 22 });
      } else if (status === 'running' && p.grantedAt === null) {
        this.addButton(app.text('chore.candy'), 470, y + 12, 200, 60, () => {
          const result = app.finishChoreWithCandy(String(p.uid));
          if (!result.ok) this.setStatus(app.text('chore.noCandy'));
          this.refresh();
        }, { size: 20, bg: COLORS.panelEdge, color: COLORS.ink, skin: false });
      }
    });
    this.setStatus(app.text('chore.hint'));
  }

  override debugState(): Record<string, unknown> {
    return {
      ...super.debugState(),
      chores: this.ctx.app.choreList(),
      pending: this.ctx.app.pendingChores(),
    };
  }
}

/** 商店：价格/效果/限购全部来自配置；余额不足给结构化提示 */
export class ShopScreen extends PanelScreen {
  constructor(ctx: ScreenContext) {
    super(ctx, 'growth.shop', () => ctx.goGrowth(), 'shop.hint');
    this.refresh();
  }

  refresh(): void {
    if (this.destroyed) return;
    this.clearLayer();
    const { app } = this.ctx;
    const save = app.getSave();
    this.label(`金币 ${save.wallet.coin}`, 60, this.top + 170, { size: 26, weight: 'bold' });
    app.shopList().forEach((item, i) => {
      const y = this.top + 220 + i * 108;
      this.addRow(48, y, 654, 96);
      this.label(String(item.name), 72, y + 14, { size: 26, weight: 'bold' });
      const limit =
        item.dayLeft !== null
          ? `今日剩 ${item.dayLeft}`
          : item.owned
            ? app.text('shop.owned')
            : `$${item.price}`;
      this.label(limit, 72, y + 52, { size: 20, color: COLORS.sub });
      const canBuy = item.unlocked === true && item.owned !== true && item.affordable === true;
      this.addButton(
        item.owned === true ? app.text('shop.owned') : app.text('shop.buy'),
        500,
        y + 16,
        170,
        64,
        () => {
          const result = app.buyItem(String(item.id));
          if (result.ok) {
            app.platform.audio.playSfx('chime');
            this.setStatus(app.text('shop.bought'));
          } else {
            this.setStatus(app.text(result.messageKey ?? 'shop.failed'));
          }
          this.refresh();
        },
        { size: 24, enabled: canBuy },
      );
    });
    this.setStatus(this.lastStatusText || app.text('shop.hint'));
  }

  override debugState(): Record<string, unknown> {
    return {
      ...super.debugState(),
      shop: this.ctx.app.shopList(),
      coin: this.ctx.app.getSave().wallet.coin,
    };
  }
}

/** 账号与数据：查看本地数据、二次确认注销（M3） */
export class AccountScreen extends PanelScreen {
  private confirm = false;
  private done = false;
  private deletion: Record<string, unknown> | null = null;

  constructor(ctx: ScreenContext) {
    super(ctx, 'account.title', () => ctx.goAlbum(), 'account.hint');
    this.refresh();
  }

  refresh(): void {
    if (this.destroyed) return;
    this.clearLayer();
    const { app } = this.ctx;
    const save = app.getSave();

    this.label(app.text('account.info', { n: String(save.node) }), 60, this.top + 200, { size: 28, weight: 'bold' });
    this.label(app.text('account.local', { n: String(app.saveService.raw()?.length ?? 0) }), 60, this.top + 248, {
      size: 22,
      color: COLORS.sub,
    });
    this.label(app.text(app.configs.app.endpoints.api ? 'account.cloudOn' : 'account.cloudOff'), 60, this.top + 288, {
      size: 22,
      color: COLORS.sub,
    });
    this.label(app.text('account.scope'), 60, this.top + 350, {
      size: 21,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 620,
      lineHeight: 32,
    });

    if (this.done) {
      this.setStatus(app.text('account.deleted'));
      this.addButton(app.text('account.doneButton'), 240, this.top + 900, 270, 78, () => this.ctx.goBoot(), {
        size: 26,
      });
      return;
    }

    if (this.confirm) {
      this.label(app.text('account.confirmTitle'), 60, this.top + 640, { size: 32, weight: 'bold', color: '#b4543c' });
      this.label(app.text('account.confirmBody'), 60, this.top + 700, {
        size: 22,
        color: COLORS.sub,
        wordWrap: true,
        wordWrapWidth: 620,
        lineHeight: 32,
      });
      this.addButton(app.text('account.confirm'), 60, this.top + 860, 300, 80, () => void this.doDelete(), {
        size: 26,
        bg: 0xb4543c,
        skin: false,
      });
      this.addButton(app.text('account.cancel'), 390, this.top + 860, 300, 80, () => {
        this.confirm = false;
        this.refresh();
      }, { size: 26, bg: COLORS.panelEdge, color: COLORS.ink });
      return;
    }

    this.addButton(app.text('account.delete'), 60, this.top + 860, 630, 84, () => {
      this.confirm = true;
      this.refresh();
    }, { size: 27, bg: 0xb4543c, skin: false });
  }

  private async doDelete(): Promise<void> {
    this.deletion = await this.ctx.app.deleteAccount();
    this.done = true;
    this.confirm = false;
    this.refresh();
  }

  override debugState(): Record<string, unknown> {
    return {
      ...super.debugState(),
      confirm: this.confirm,
      done: this.done,
      deletion: this.deletion,
      consented: this.ctx.app.hasConsent(),
      node: this.ctx.app.getSave().node,
      createdAt: this.ctx.app.getSave().createdAt,
    };
  }
}

export class AlbumScreen extends PanelScreen {
  constructor(ctx: ScreenContext) {
    super(ctx, 'growth.album', () => ctx.goGrowth(), 'album.hint');
    this.refresh();
  }

  refresh(): void {
    if (this.destroyed) return;
    this.clearLayer();
    const { app } = this.ctx;
    const pages = app.albumList();
    if (pages.length === 0) {
      this.label(app.text('album.empty'), 60, this.top + 200, { size: 26, color: COLORS.sub });
    }
    pages.slice(0, 4).forEach((p, i) => {
      const y = this.top + 190 + i * 122;
      this.addRow(48, y, 654, 110);
      this.label(String(p.title), 72, y + 16, { size: 26, weight: 'bold' });
      this.label(`${String(p.body)}`, 72, y + 52, { size: 19, color: COLORS.sub, wordWrap: true, wordWrapWidth: 380, lineHeight: 24 });
      this.addButton(app.text('album.export'), 500, y + 24, 170, 62, () => {
        void this.doExport(String(p.id));
      }, { size: 22 });
    });

    const anchors = app.anchorView();
    const anchorY = this.top + 190 + Math.max(1, Math.min(4, pages.length)) * 122 + 16;
    this.label(app.text('album.anchors'), 60, anchorY, { size: 24, weight: 'bold', color: COLORS.sub });
    if (anchors.length === 0) {
      this.label(app.text('album.anchorEmpty'), 60, anchorY + 36, { size: 20, color: COLORS.sub });
    } else {
      anchors.slice(0, 4).forEach((a, i) => {
        this.label(
          `${String(a.label)} · ${app.text('album.node', { n: String(a.node) })}`,
          60 + (i % 2) * 320,
          anchorY + 36 + Math.floor(i / 2) * 30,
          { size: 20, color: COLORS.sub },
        );
      });
    }

    this.addButton(app.text('share.title'), 60, this.top + 1030, 290, 70, () => this.ctx.goShare('card'), {
      size: 24,
      bg: COLORS.panelEdge,
      color: COLORS.ink,
    });
    this.addButton(app.text('account.title'), 370, this.top + 1030, 290, 70, () => this.ctx.goAccount(), {
      size: 24,
      bg: COLORS.panelEdge,
      color: COLORS.ink,
    });
    this.setStatus(this.lastStatusText || app.text('album.hint'));
  }

  private async doExport(pageId: string): Promise<void> {
    const { app } = this.ctx;
    this.setStatus(app.text('share.saving'));
    const result = await app.exportAlbumPage(pageId);
    if (result.ok) {
      this.setStatus(app.text('album.saved'));
      app.platform.audio.playSfx('chime');
    } else if (result.authDenied) {
      this.setStatus(app.text('album.denied'));
    } else {
      this.setStatus(app.text('album.failed'));
    }
  }

  override debugState(): Record<string, unknown> {
    return {
      ...super.debugState(),
      album: this.ctx.app.albumList(),
      anchors: this.ctx.app.anchorView(),
    };
  }
}
