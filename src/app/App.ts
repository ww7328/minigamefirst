import { DAY_MS, dayDiff, shiftDayKey } from '../core/TimeUtil';
import type { AdConfig, AdPlacement, BookDef, ConfigBundle, EventTiming } from '../core/configTypes';
import type { BookSession } from '../domain/book/book';
import {
  bubbleForPage,
  explainPage,
  findBook,
  finishBook,
  quizFor,
  quizOptions,
  repeatFalloff,
  startBook,
  turnPage,
} from '../domain/book/book';
import {
  choreBlockReason,
  choreCount,
  choreDef,
  choreDoneCount,
  choreStatus,
  claimChore,
  dispatchChore,
  finishChoreWithCandy,
  pruneChores,
} from '../domain/chore/chore';
import { buyItem, buyReasonKey, shopEntries } from '../domain/economy/shop';
import { anchorLabelKey, anchorList } from '../domain/anchor/anchor';
import { albumEntries, albumExportPayload, syncAlbumPages } from '../domain/album/album';
import { EVENTS } from '../domain/analytics/analyticsPolicy';
import type { AdPlacementId, PlatformBundle } from '../platform/interfaces';
import { createTtPlatform } from '../platform/tt';
import { loadBundledConfigs } from '../data/ConfigStore';
import { SaveService } from '../data/SaveService';
import { createNewSave, type SaveV1 } from '../data/SaveSchema';
import { adGate, type AdGateContext, type AdGateResult } from '../domain/ad/adGate';
import { grantAdReward } from '../domain/ad/adReward';
import { applyOutdoor, outdoorStatus, variantFor, type OutdoorResult, type OutdoorStatus } from '../domain/outdoor/outdoor';
import { rolloverDay, settle, type SettleOutput } from '../domain/settle/settle';
import {
  advanceLine,
  availableChoices,
  chooseDialog as chooseDialogEngine,
  currentLineKey,
  isLastLine,
  startDialog,
  type DialogState,
} from '../domain/story/dialog';
import { runEvents as runEventEngine, type EventRunResult } from '../domain/story/eventEngine';
import { renderText, type TextParams } from '../ui/TextRenderer';

export interface SevenDayResult {
  ok: boolean;
  reason?: string;
  streak?: number;
  routine?: boolean;
  nodeDelta?: number;
}

export interface DialogChoiceView {
  id: string;
  text: string;
}

export interface DialogView {
  dialogId: string;
  lineIndex: number;
  lineKey: string;
  text: string;
  isLast: boolean;
  choices: DialogChoiceView[];
  remaining: number;
}

/** M2 玩法视图类型：UI 只读这些结构，不直接碰存档 */
export interface GrowthSummary {
  node: number;
  stage: string;
  stageName: string;
  nodeStart: number;
  nodeEnd: number;
  anchors: number;
  album: number;
  choresReady: number;
  booksRead: number;
}

export interface BookListItem {
  id: string;
  title: string;
  pages: number;
  price: number;
  owned: boolean;
  reads: number;
  falloff: number;
  capped: boolean;
}

export interface BookViewState {
  bookId: string;
  title: string;
  page: number;
  pages: number;
  done: boolean;
  explained: boolean;
  bubble: boolean;
  knowledge: number;
  falloff: number;
}

export interface BookQuizView {
  textKey: string;
  options: Array<{ index: number; textKey: string; correct: boolean }>;
}

export interface ChoreListItem {
  id: string;
  name: string;
  minStage: string;
  durationMin: number;
  coin: number;
  character: number;
  energyCost: number;
  count: number;
  done: number;
  blocked: string | null;
}

export interface PendingChoreView {
  uid: string;
  taskId: string;
  name: string;
  status: string;
  remainingMs: number;
  outcome: string;
  grantedAt: number | null;
}

export interface ShopItemView {
  id: string;
  name: string;
  type: string;
  price: number;
  unlocked: boolean;
  affordable: boolean;
  owned: boolean;
  dayLeft: number | null;
  totalLeft: number | null;
  effects: Record<string, number>;
}

export interface AlbumItemView {
  id: string;
  node: number;
  template: string;
  layout: string;
  title: string;
  body: string;
  footer: string;
}

export interface AnchorItemView {
  id: string;
  type: string;
  label: string;
  value: string;
  node: number;
}

export interface AppOptions {
  configs?: ConfigBundle;
  warnings?: string[];
  platform?: PlatformBundle;
}

/** 应用装配：配置 → 平台 → 存档 → 时间/日切 → 事件/玩法入口 */
export class App {
  readonly configs: ConfigBundle;
  readonly platform: PlatformBundle;
  readonly saveService: SaveService;
  private save: SaveV1;
  private demoDayOffset = 0;
  private readonly listeners = new Set<() => void>();
  private readonly warnings: string[];
  private eventRng: number;
  private dialogState: DialogState | null = null;
  private readonly dialogQueue: DialogState[] = [];
  private lastEventRun: EventRunResult | null = null;
  private silentMoment = false;
  private bookSession: BookSession | null = null;
  private bookDef: BookDef | null = null;
  private bookQuiz: { textKey: string; correct: number } | null = null;
  private adInFlight = false;
  private lastAdResult: { status: string; code: number } | null = null;

  constructor(opts: AppOptions = {}) {
    const loaded = opts.configs
      ? { bundle: opts.configs, warnings: opts.warnings ?? [] }
      : loadBundledConfigs('tt');
    this.configs = loaded.bundle;
    this.warnings = loaded.warnings;

    const platformCfg = this.configs.platform.tt;
    this.platform =
      opts.platform ??
      createTtPlatform({
        policy: this.configs.app.adPolicy,
        adUnitId: platformCfg.adUnitId.energy,
        apiBase: this.configs.app.endpoints.api,
        warn: (m) => console.warn('[platform]', m),
      });

    this.saveService = new SaveService({
      storage: this.platform.storage,
      vitality: this.configs.balance.vitality,
      createNew: () =>
        createNewSave({
          now: this.platform.time.now(),
          dayKey: this.platform.time.dayKey(),
          appVersion: this.configs.app.version,
          configVersion: this.configs.app.configVersion,
          seed: Date.now(),
        }),
      warn: (m) => console.warn('[save]', m),
    });

    const loadedSave = this.saveService.load();
    if (loadedSave.error?.includes('高于客户端')) throw new Error(loadedSave.error);
    this.save = loadedSave.save;
    this.eventRng = this.save.meta.rngFlavor;
    if (loadedSave.source === 'new') this.saveService.save(this.save, 'manual');
    this.rolloverToday();
    this.syncAlbum();
    this.runEvents('onEnterNode');
    this.track('app_start');
    this.trackNodeEnter();

    void this.platform.time.refreshOffset().then(() => this.rolloverToday());
    this.platform.device.keepScreenOn(true);
    // 广告 SDK 只在已同意隐私后预热，避免同意前产生网络请求
    if (this.hasConsent()) this.platform.ad.preload(['energy']);
  }

  now(): number {
    return this.platform.time.now() + this.demoDayOffset * DAY_MS;
  }

  dayKey(): string {
    return this.platform.time.dayKey(this.now());
  }

  getSave(): SaveV1 {
    return this.save;
  }

  getWarnings(): string[] {
    return this.warnings;
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  text(key: string, params: TextParams = {}): string {
    return renderText(
      this.configs.text,
      key,
      { child: this.save.childName, call: this.save.parentCall, name: this.save.nickname, ...params },
      this.save.gender,
    );
  }

  isTutorial(): boolean {
    return this.save.flags.tutorialDone !== true;
  }

  /** 事件引擎入口：纯函数计算 → 写档 → 入对话队列 */
  runEvents(timing: EventTiming): EventRunResult {
    const result = runEventEngine({
      save: this.save,
      config: this.configs.event,
      timing,
      dayKey: this.dayKey(),
      rngState: this.eventRng,
      limits: { vitality: this.configs.balance.vitality, energyMax: this.configs.balance.energy.max },
    });
    this.lastEventRun = result;
    if (result.triggered.length > 0) {
      this.eventRng = result.rngState;
      result.save.meta.rngFlavor = result.rngState;
      for (const hit of result.triggered) {
        if (hit.event.silentMoment) this.silentMoment = true;
        if (hit.event.dialogId) this.enqueueDialog(hit.event.dialogId);
      }
      this.apply(result.save, 'manual');
    }
    return result;
  }

  getLastEventRun(): EventRunResult | null {
    return this.lastEventRun;
  }

  private enqueueDialog(dialogId: string): void {
    const state = startDialog(this.configs.dialog, dialogId);
    if (!state) return;
    this.dialogQueue.push(state);
    if (!this.dialogState) this.dialogState = this.dialogQueue.shift() ?? null;
  }

  currentDialog(): DialogView | null {
    if (!this.dialogState) return null;
    const key = currentLineKey(this.configs.dialog, this.dialogState);
    if (!key) return null;
    const last = isLastLine(this.configs.dialog, this.dialogState);
    const choices = last
      ? availableChoices(this.configs.dialog, this.dialogState, this.save).map((c) => ({
          id: c.id,
          text: this.text(c.textKey),
        }))
      : [];
    return {
      dialogId: this.dialogState.dialogId,
      lineIndex: this.dialogState.lineIndex,
      lineKey: key,
      text: this.text(key),
      isLast: last,
      choices,
      remaining: this.dialogQueue.length,
    };
  }

  /** 对话推进：非末行 → 下一行；末行无选项 → 关闭并取下一条 */
  advanceDialog(): void {
    if (!this.dialogState) return;
    if (!isLastLine(this.configs.dialog, this.dialogState)) {
      this.dialogState = advanceLine(this.configs.dialog, this.dialogState);
      this.emit();
      return;
    }
    if (availableChoices(this.configs.dialog, this.dialogState, this.save).length > 0) return;
    this.dialogState = this.dialogQueue.shift() ?? null;
    this.emit();
  }

  chooseDialog(choiceId: string): { ok: boolean; reason?: string } {
    if (!this.dialogState) return { ok: false, reason: 'none' };
    const result = chooseDialogEngine({
      config: this.configs.dialog,
      state: this.dialogState,
      choiceId,
      save: this.save,
      limits: { vitality: this.configs.balance.vitality, energyMax: this.configs.balance.energy.max },
    });
    if (!result.ok) return { ok: false, reason: result.reason };
    this.apply(result.save, 'manual');
    this.dialogState = result.next ?? this.dialogQueue.shift() ?? null;
    this.emit();
    return { ok: true };
  }

  // ── M2 玩法：共读 / 家务 / 商店 / 相册 / 记忆锚点 ──────────────

  /** 成长面板摘要：幼儿园 7 节点进度与各系统计数 */
  growthSummary(): GrowthSummary {
    const stages = this.configs.stage.stages;
    const stage = stages.find((s) => this.save.node >= s.startNode && this.save.node <= s.endNode) ?? stages[stages.length - 1];
    return {
      node: this.save.node,
      stage: this.save.stage,
      stageName: this.text(stage?.nameKey ?? 'stage.baby'),
      nodeStart: stage?.startNode ?? 1,
      nodeEnd: stage?.endNode ?? 1,
      anchors: this.save.anchors.length,
      album: this.save.album.length,
      choresReady: this.save.pendingChores.filter((c) => choreStatus(c, this.now()) === 'ready').length,
      booksRead: Object.values(this.save.meta.bookReads).reduce((sum, n) => sum + n, 0),
    };
  }

  /** 共读书单：只列当前阶段；价格 > 0 的书需要先在商店购买 */
  bookList(): BookListItem[] {
    const cfg = this.configs.book;
    return cfg.books
      .filter((b) => b.stage === this.save.stage)
      .map((b) => {
        const reads = this.save.meta.bookReads[b.id] ?? 0;
        return {
          id: b.id,
          title: this.text(b.titleKey),
          pages: b.pages,
          price: b.price,
          owned: b.price === 0 || this.save.inventory.books.includes(b.id),
          reads,
          falloff: repeatFalloff(b, reads),
          capped: this.save.counters.readToday >= cfg.dailyCap,
        };
      });
  }

  beginBook(bookId: string): { ok: boolean; reason?: string } {
    const started = startBook(this.configs.book, this.save, bookId, this.now());
    if (!started.ok) return { ok: false, reason: started.reason };
    const book = findBook(this.configs.book, bookId);
    if (!book) return { ok: false, reason: 'unknown' };
    this.bookSession = started.session;
    this.bookDef = book;
    const reads = this.save.meta.bookReads[bookId] ?? 0;
    this.bookQuiz = quizFor(book, reads);
    this.track(EVENTS.bookStart, { book: bookId, reads, falloff: started.session.falloff });
    return { ok: true };
  }

  bookView(): BookViewState | null {
    const session = this.bookSession;
    const book = this.bookDef;
    if (!session || !book) return null;
    return {
      bookId: session.bookId,
      title: this.text(book.titleKey),
      page: session.page,
      pages: session.pages,
      done: session.done,
      explained: session.explained.includes(session.page),
      bubble: !session.done && bubbleForPage(this.configs.book, session.page, session.pages),
      knowledge: session.knowledge,
      falloff: session.falloff,
    };
  }

  /** 翻页：未满 minPageStayMs 返回 fast（UI 提示“等他看完”） */
  turnBookPage(): { ok: boolean; reason?: string; gained?: number; done?: boolean; bubble?: boolean } {
    const session = this.bookSession;
    const book = this.bookDef;
    if (!session || !book) return { ok: false, reason: 'none' };
    const out = turnPage(this.configs.book, book, session, this.now());
    if (!out.ok) return { ok: false, reason: out.reason };
    this.bookSession = out.session;
    return {
      ok: true,
      gained: out.gained,
      done: out.session.done,
      bubble: !out.session.done && bubbleForPage(this.configs.book, out.session.page, out.session.pages),
    };
  }

  explainBookPage(): { ok: boolean; reason?: string } {
    const session = this.bookSession;
    if (!session) return { ok: false, reason: 'none' };
    const out = explainPage(this.configs.book, this.save, session, this.limits());
    if (!out.ok) return { ok: false, reason: out.reason };
    this.bookSession = out.session;
    this.apply(out.save, 'manual');
    this.track(EVENTS.bookExplain, { book: session.bookId, page: session.page });
    return { ok: true };
  }

  /** 读后感结算：optionIndex 为 3 选 1 的下标；知识已在翻页时累计 */
  finishBookReading(optionIndex: number): {
    ok: boolean;
    reason?: string;
    knowledge?: number;
    correct?: boolean;
    readsBefore?: number;
  } {
    const session = this.bookSession;
    const book = this.bookDef;
    const quiz = this.bookQuiz;
    if (!session || !book || !quiz) return { ok: false, reason: 'none' };
    if (!session.done) return { ok: false, reason: 'notDone' };
    const correct = quiz.correct === optionIndex;
    const result = finishBook(this.configs.book, this.save, book, session, correct);
    this.apply(result.save, 'manual');
    this.track(EVENTS.bookFinish, {
      book: book.id,
      knowledge: result.knowledge,
      reads: result.readsBefore,
      falloff: result.falloff,
      correct,
    });
    this.bookSession = null;
    this.bookDef = null;
    this.bookQuiz = null;
    this.runEvents('onInteractionEnd');
    return { ok: true, knowledge: result.knowledge, correct, readsBefore: result.readsBefore };
  }

  bookQuizView(): BookQuizView | null {
    if (!this.bookSession?.done || !this.bookQuiz) return null;
    return { textKey: this.bookQuiz.textKey, options: quizOptions(this.bookQuiz) };
  }

  cancelBook(): void {
    this.bookSession = null;
    this.bookDef = null;
    this.bookQuiz = null;
  }

  /** 家务列表：blocked 为 null 表示可以派遣 */
  choreList(): ChoreListItem[] {
    const cfg = this.configs.chore;
    return cfg.tasks.map((task) => {
      const blocked = choreBlockReason(cfg, this.save, task);
      return {
        id: task.id,
        name: this.text(task.nameKey),
        minStage: task.minStage,
        durationMin: task.durationMin,
        coin: task.coin,
        character: task.character,
        energyCost: task.energyCost,
        count: choreCount(this.save, task.id),
        done: choreDoneCount(this.save, task.id),
        blocked,
      };
    });
  }

  pendingChores(): PendingChoreView[] {
    const now = this.now();
    return this.save.pendingChores.map((c) => {
      const task = choreDef(this.configs.chore, c.taskId);
      return {
        uid: c.uid,
        taskId: c.taskId,
        name: task ? this.text(task.nameKey) : c.taskId,
        status: choreStatus(c, now),
        remainingMs: Math.max(0, c.endAt - now),
        outcome: c.outcome,
        grantedAt: c.grantedAt,
      };
    });
  }

  dispatchChore(taskId: string): { ok: boolean; reason?: string; uid?: string; endAt?: number } {
    const result = dispatchChore({
      cfg: this.configs.chore,
      save: this.save,
      taskId,
      now: this.now(),
      rngState: this.eventRng,
    });
    if (!result.ok) return { ok: false, reason: result.reason };
    this.eventRng = result.rngState;
    result.save.meta.rngFlavor = result.rngState;
    this.apply(result.save, 'chore');
    this.track(EVENTS.choreDispatch, { task: taskId, repeat: result.chore.repeatIndex, coef: result.coef });
    return { ok: true, uid: result.chore.uid, endAt: result.chore.endAt };
  }

  claimChore(uid: string): { ok: boolean; reason?: string; coin?: number; character?: number; outcome?: string } {
    const result = claimChore(this.configs.chore, this.save, uid, this.now());
    if (!result.ok) return { ok: false, reason: result.reason };
    this.apply(pruneChores(result.save), 'chore');
    this.track(EVENTS.choreClaim, { outcome: result.outcome ?? 'none', coin: result.coin });
    this.runEvents('onInteractionEnd');
    return { ok: true, coin: result.coin, character: result.character, outcome: result.outcome ?? undefined };
  }

  finishChoreWithCandy(uid: string): { ok: boolean; reason?: string } {
    const result = finishChoreWithCandy(this.configs.chore, this.save, uid, this.now());
    if (!result.ok) return { ok: false, reason: result.reason };
    this.apply(result.save, 'chore');
    return { ok: true };
  }

  shopList(): ShopItemView[] {
    return shopEntries(this.configs.item, this.save).map((e) => ({
      id: e.item.id,
      name: this.text(e.item.nameKey),
      type: e.item.type,
      price: e.item.price,
      unlocked: e.unlocked,
      affordable: e.affordable,
      owned: e.owned,
      dayLeft: e.dayLeft,
      totalLeft: e.totalLeft,
      effects: e.item.effects,
    }));
  }

  buyItem(itemId: string): { ok: boolean; reason?: string; messageKey?: string } {
    const result = buyItem({ cfg: this.configs.item, save: this.save, itemId, limits: this.limits() });
    if (!result.ok) return { ok: false, reason: result.reason, messageKey: buyReasonKey(result.reason) };
    this.apply(result.save, 'purchase');
    this.track(EVENTS.shopBuy, { item: itemId, price: result.item.price, applied: result.applied.join(',') });
    return { ok: true };
  }

  albumList(): AlbumItemView[] {
    return albumEntries(this.save, this.configs.album).map(({ page, template }) => ({
      id: page.id,
      node: page.node,
      template: page.template,
      layout: template.layout,
      title: this.text(template.titleKey),
      body: this.text(template.bodyKey),
      footer: this.text('album.footer', { n: String(this.dayNumber()) }),
    }));
  }

  /** 相册导出：只把白名单字段交给平台层（离屏 Canvas 合成） */
  async exportAlbumPage(
    pageId: string,
  ): Promise<{ ok: boolean; reason?: string; authDenied?: boolean; bytes?: number; code?: string }> {
    const entry = albumEntries(this.save, this.configs.album).find((e) => e.page.id === pageId);
    if (!entry) return { ok: false, reason: 'unknown' };
    const payload = albumExportPayload(
      entry.page,
      this.configs.album,
      (key) => this.text(key),
      this.text('album.footer', { n: String(this.dayNumber()) }),
      this.save.childName,
    );
    if (!payload) return { ok: false, reason: 'template' };
    const result = await this.platform.share.saveAlbum(payload);
    this.track(EVENTS.albumExport, {
      template: payload.templateId,
      node: payload.node,
      layout: payload.layout,
      ok: result.ok,
    });
    return result;
  }

  anchorView(): AnchorItemView[] {
    return anchorList(this.save, 18).map((a) => ({
      id: a.id,
      type: a.type,
      label: this.text(anchorLabelKey(a.type)),
      value: a.value,
      node: a.node,
    }));
  }

  /** 崩溃上报：走 analytics 的 reportCrash（立即 flush） */
  reportCrash(message: string): void {
    const analytics = this.platform.analytics as { reportCrash?: (m: string) => void; flush?: () => void };
    if (analytics.reportCrash) analytics.reportCrash(message);
    else {
      this.track(EVENTS.crash, { message });
      analytics.flush?.();
    }
  }

  /** 调试/门禁用：把进行中的家务 endAt 拨到现在，不改变预掷结果 */
  devReadyChores(): number {
    let changed = 0;
    const next = structuredClone(this.save);
    for (const chore of next.pendingChores) {
      if (chore.grantedAt === null && chore.endAt > this.now()) {
        chore.endAt = this.now();
        changed += 1;
      }
    }
    if (changed > 0) this.apply(next, 'chore');
    return changed;
  }

  private limits(): { vitality: { min: number; cap: number }; energyMax: number } {
    return { vitality: this.configs.balance.vitality, energyMax: this.configs.balance.energy.max };
  }

  private dayNumber(): number {
    return Math.max(1, Math.floor((this.now() - this.save.createdAt) / DAY_MS) + 1);
  }

  /** 进入节点时按 album.json 规则补相册页（幂等） */
  private syncAlbum(): void {
    const result = syncAlbumPages({
      save: this.save,
      cfg: this.configs.album,
      node: this.save.node,
      rngState: this.save.meta.rngFlavor,
    });
    if (result.added.length === 0) return;
    result.save.meta.rngFlavor = result.rngState;
    this.apply(result.save, 'manual');
  }

  private trackNodeEnter(): void {
    this.track(EVENTS.nodeEnter, { node: this.save.node, stage: this.save.stage });
  }

  settleSleep(tutorial: boolean): SettleOutput {
    this.runEvents('preSettle');
    const now = this.now();
    const dayKey = this.dayKey();
    const out = settle({
      save: this.save,
      mode: 'sleep',
      now,
      dayKey,
      balance: this.configs.balance,
      stage: this.configs.stage,
      sleep: this.configs.sleep,
    });
    if (!out.ok) return out;
    if (tutorial) {
      out.save.flags.tutorialDone = true;
      out.save.meta.tutorialStep = 1;
    }
    this.silentMoment = false;
    this.apply(out.save, 'settle');
    this.syncAlbum();
    this.runEvents('onEnterNode');
    this.trackNodeEnter();
    void this.syncBackup();
    return out;
  }

  /** 切后台：强写本地档（失败保留内存态）；云端异步兜底，不阻塞 */
  handleHide(): void {
    const result = this.saveService.save(this.save, 'hide');
    if (!result.ok) console.warn('[save]', result.error);
    void this.syncBackup();
  }

  /** 切回：只补跨日与进入节点事件，不推进节点 */
  handleShow(): void {
    this.rolloverToday();
    this.runEvents('onEnterNode');
  }

  /**
   * 云端备份（§7.5）：仅当配置了 api 且已登录时执行；失败静默，不影响本地。
   * 单次 payload ≤32KB，超限直接放弃。
   */
  private async syncBackup(): Promise<void> {
    try {
      if (!this.hasConsent()) return;
      if (!this.configs.app.endpoints.api) return;
      const auth = await this.platform.auth.login();
      if (!auth.ok) return;
      const raw = this.saveService.raw();
      if (!raw || raw.length > 32 * 1024) return;
      await this.platform.cloud.backupPut(raw, this.save.updatedAt);
    } catch {
      /* 云端失败不提示、不阻塞 */
    }
  }

  outdoorStatus(): OutdoorStatus {
    return outdoorStatus(this.save, this.configs.outdoor);
  }

  outdoorVariant() {
    return variantFor(this.configs.outdoor, this.save.stage);
  }

  doOutdoor(): OutdoorResult {
    const result = applyOutdoor({ save: this.save, config: this.configs.outdoor, balance: this.configs.balance });
    if (!result.ok) return result;
    this.apply(result.save, 'manual');
    this.runEvents('onInteractionEnd');
    return result;
  }

  isSilentMoment(): boolean {
    return this.silentMoment;
  }

  hasConsent(): boolean {
    return this.platform.privacy.hasConsent();
  }

  async grantConsent(): Promise<boolean> {
    const ok = await this.platform.privacy.requestConsent();
    if (ok) {
      this.track('privacy_consent');
      this.platform.ad.preload(['energy']);
    }
    return ok;
  }

  openPolicy(): void {
    this.platform.privacy.openPolicy();
  }

  /** 埋点唯一出口：未同意隐私前一律丢弃 */
  track(event: string, params: Record<string, string | number | boolean> = {}): void {
    if (!this.platform.privacy.hasConsent()) return;
    this.platform.analytics.track(event, params);
  }

  private rolloverToday(): void {
    const next = rolloverDay(this.save, this.dayKey(), this.configs.balance.energy.max);
    if (next !== this.save) {
      this.save = next;
      this.saveService.save(next, 'manual');
      this.emit();
    }
  }

  /** 仅用于浏览器 Demo：推进一个虚拟日，方便连续验证 7 天 Buff */
  advanceDemoDay(): void {
    this.demoDayOffset += 1;
    this.rolloverToday();
  }

  getAdPlacement(): AdPlacement {
    const placement = this.configs.ad.placements.find((p) => p.id === 'energy');
    if (!placement) throw new Error('ad.json 缺少 energy 位');
    return placement;
  }

  adContext(): AdGateContext {
    const p = this.getAdPlacement();
    const ad: AdConfig = this.configs.ad;
    return {
      platform: this.platform.device.platform(),
      policy: ad.policy,
      enabled: p.enabled,
      silentMoment: this.silentMoment,
      silentBlock: p.silentBlock,
      node: this.save.node,
      minNode: p.minNode,
      dailyCap: p.dailyCap,
      adTotal: this.save.counters.adTotal,
      adById: this.save.counters.adById,
      globalDailyCap: ad.globalDailyCap,
      network: this.platform.device.network(),
      availability: this.platform.ad.availability('energy'),
      hideUntil: this.platform.ad.hideUntil('energy'),
      now: this.now(),
    };
  }

  adGate(): AdGateResult {
    return adGate('energy', this.adContext());
  }

  async showEnergyAd(): Promise<{ ok: boolean; added?: number; reason?: string }> {
    const gate = this.adGate();
    if (!gate.visible) return { ok: false, reason: gate.reason };
    const result = await this.platform.ad.show('energy');
    if (result.status !== 'rewarded') return { ok: false, reason: result.status === 'closed' ? 'notEnded' : 'error' };
    const granted = grantAdReward({
      save: this.save,
      placement: this.getAdPlacement(),
      now: this.now(),
      balance: this.configs.balance,
      globalDailyCap: this.configs.ad.globalDailyCap,
    });
    if (!granted.ok) return { ok: false, reason: granted.reason };
    this.apply(granted.save, 'manual');
    return { ok: true, added: granted.energyAdded };
  }

  setAdDemoOutcome(outcome: 'rewarded' | 'closed' | 'error'): void {
    const ad = this.platform.ad as unknown as { setDemoOutcome?: (o: 'rewarded' | 'closed' | 'error') => void };
    ad.setDemoOutcome?.(outcome);
  }

  /** 调试：从下一个可结算日开始连睡 7 天，验证“连续 7 天 Buff” */
  simulateSevenDays(): SevenDayResult {
    return this.devAdvanceDays(7);
  }

  /** 调试/门禁：连睡 n 天（每天一次结算）；到 mvpMaxNode 后节点不再增长 */
  devAdvanceDays(days: number): SevenDayResult {
    const today = this.dayKey();
    const base = this.save.lastSettleDayKey || shiftDayKey(today, -1);
    let start = shiftDayKey(base, 1);
    if (dayDiff(today, start) < 0) start = today;
    const nodeBefore = this.save.node;
    let save = this.save;
    let streak = save.meta.sleepStreak;
    for (let i = 0; i < days; i++) {
      const key = shiftDayKey(start, i);
      const now = this.now() + dayDiff(today, key) * DAY_MS;
      save = rolloverDay(save, key, this.configs.balance.energy.max);
      const out = settle({
        save,
        mode: 'sleep',
        now,
        dayKey: key,
        balance: this.configs.balance,
        stage: this.configs.stage,
        sleep: this.configs.sleep,
      });
      if (!out.ok) return { ok: false, reason: out.reason };
      save = out.save;
      // 逐日补相册：真实流程每天 settle 后都会 sync，调试跳天也要一致
      const album = syncAlbumPages({
        save,
        cfg: this.configs.album,
        node: save.node,
        rngState: save.meta.rngFlavor,
      });
      save = album.save;
      save.meta.rngFlavor = album.rngState;
      streak = out.report.sleepStreak;
    }
    this.apply(save, 'manual');
    this.trackNodeEnter();
    return {
      ok: true,
      streak,
      routine: save.buffs.some((b) => b.id === 'routine'),
      nodeDelta: save.node - nodeBefore,
    };
  }

  // ── M3 变现：唯一激励视频位（精力补充） ──────────────────

  /** 广告位状态：配置 / 门禁 / 平台可用性三层合并，UI 只按 visible 渲染 */
  adState(id: AdPlacementId = 'energy'): {
    visible: boolean;
    reason: string | null;
    configured: boolean;
    availability: string;
    dailyCap: number;
    used: number;
    minNode: number;
    node: number;
    policy: string;
    reward: number;
  } {
    const placement = this.configs.ad.placements.find((p) => p.id === id);
    const gate = this.adGateFor(id);
    return {
      visible: gate.visible,
      reason: gate.reason ?? null,
      configured: placement?.enabled ?? false,
      availability: this.platform.ad.availability(id),
      dailyCap: placement?.dailyCap ?? 0,
      used: this.save.counters.adById[id] ?? 0,
      minNode: placement?.minNode ?? 0,
      node: this.save.node,
      policy: this.configs.app.adPolicy,
      reward: placement?.reward.value ?? 0,
    };
  }

  /** 只有完播（isEnded === true）才发奖；其余状态直接返回且不计数 */
  async requestEnergyAd(): Promise<{
    ok: boolean;
    reason?: string;
    status?: string;
    code?: number;
    energyAdded?: number;
  }> {
    const id: AdPlacementId = 'energy';
    const placement = this.configs.ad.placements.find((p) => p.id === id);
    if (!placement) return { ok: false, reason: 'unsupported' };
    if (this.adInFlight) return { ok: false, reason: 'busy' };
    const gate = this.adGateFor(id);
    if (!gate.visible) {
      this.track(EVENTS.adBlocked, { reason: gate.reason ?? 'unknown' });
      return { ok: false, reason: gate.reason ?? 'policy' };
    }

    this.adInFlight = true;
    this.track(EVENTS.adAttempt, { placement: id });
    try {
      const result = await this.platform.ad.show(id);
      this.lastAdResult = { status: result.status, code: result.code ?? 0 };
      if (result.status !== 'rewarded') {
        this.track(EVENTS.adClose, { status: result.status, code: result.code ?? 0 });
        return {
          ok: false,
          reason: result.status === 'closed' ? 'notEnded' : 'error',
          status: result.status,
          code: result.code,
        };
      }
      const grant = grantAdReward({
        save: this.save,
        placement,
        now: this.now(),
        balance: this.configs.balance,
        globalDailyCap: this.configs.ad.globalDailyCap,
      });
      if (!grant.ok) return { ok: false, reason: grant.reason };
      this.apply(grant.save, 'ad');
      this.track(EVENTS.adReward, { placement: id, energy: grant.energyAdded });
      return { ok: true, energyAdded: grant.energyAdded, status: result.status };
    } finally {
      this.adInFlight = false;
    }
  }

  /** 门禁/单实例取证：H5 shim 的创建与回调注册次数 */
  adDebug(): Record<string, unknown> {
    const stats = (globalThis as { __AD_STATS__?: Record<string, number> }).__AD_STATS__ ?? {};
    return { ...stats, last: this.lastAdResult, state: this.adState('energy') };
  }

  private adGateFor(id: AdPlacementId): AdGateResult {
    const placement = this.configs.ad.placements.find((p) => p.id === id);
    const ctx: AdGateContext = {
      platform: 'tt',
      policy: this.configs.app.adPolicy,
      enabled: placement?.enabled ?? false,
      silentMoment: this.silentMoment,
      silentBlock: placement?.silentBlock ?? true,
      node: this.save.node,
      minNode: placement?.minNode ?? 999,
      dailyCap: placement?.dailyCap ?? 0,
      adTotal: this.save.counters.adTotal,
      adById: this.save.counters.adById,
      globalDailyCap: this.configs.ad.globalDailyCap,
      network: this.platform.device.network(),
      availability: this.platform.ad.availability(id),
      hideUntil: this.platform.ad.hideUntil(id),
      now: this.now(),
    };
    return adGate(id, ctx);
  }

  resetSave(): void {
    this.saveService.clearLocal();
    this.demoDayOffset = 0;
    this.dialogQueue.length = 0;
    this.dialogState = null;
    this.silentMoment = false;
    this.save = createNewSave({
      now: this.platform.time.now(),
      dayKey: this.platform.time.dayKey(),
      appVersion: this.configs.app.version,
      configVersion: this.configs.app.configVersion,
      seed: Date.now(),
    });
    this.eventRng = this.save.meta.rngFlavor;
    this.saveService.save(this.save, 'manual');
    this.syncAlbum();
    this.runEvents('onEnterNode');
    this.emit();
  }

  /**
   * 注销（M3）：清本地档/备份/同意/埋点队列/探针日志；有后端时 DELETE /account。
   * 不删除：系统相册里已保存的图片（用户自行删除）、抖音账号本身。
   */
  async deleteAccount(): Promise<{
    ok: boolean;
    cloudConfigured: boolean;
    cloudDeleted: boolean;
    localCleared: boolean;
    scope: string[];
  }> {
    const cloudConfigured = Boolean(this.configs.app.endpoints.api);
    let cloudDeleted = false;
    if (cloudConfigured) {
      const auth = await this.platform.auth.login(true);
      if (auth.ok) cloudDeleted = await this.platform.cloud.deleteAccount();
      else console.warn('[account] code=LOGIN_FAILED', auth.error ?? '');
    }
    this.track(EVENTS.accountDelete, { cloud: cloudDeleted });
    this.platform.analytics.clear?.();
    this.platform.privacy.clearConsent();
    this.platform.auth.clear();
    this.platform.storage.remove('probe_log_v1');
    this.saveService.clearLocal();
    this.demoDayOffset = 0;
    this.dialogQueue.length = 0;
    this.dialogState = null;
    this.silentMoment = false;
    this.bookSession = null;
    this.bookDef = null;
    this.bookQuiz = null;
    this.lastAdResult = null;
    this.save = createNewSave({
      now: this.platform.time.now(),
      dayKey: this.platform.time.dayKey(),
      appVersion: this.configs.app.version,
      configVersion: this.configs.app.configVersion,
      seed: Date.now(),
    });
    this.eventRng = this.save.meta.rngFlavor;
    this.saveService.save(this.save, 'manual');
    this.emit();
    return {
      ok: true,
      cloudConfigured,
      cloudDeleted,
      localCleared: true,
      scope: [
        '本地存档与备份',
        '隐私同意记录',
        '埋点缓冲与登录 token',
        '探针日志',
        '云端存档/账号（配置后端时）',
      ],
    };
  }

  private apply(next: SaveV1, reason: 'settle' | 'manual' | 'hide' | 'purchase' | 'chore' | 'ad'): void {
    this.save = next;
    const result = this.saveService.save(next, reason);
    if (!result.ok) console.warn('[save]', result.error);
    this.emit();
  }

  private emit(): void {
    this.listeners.forEach((cb) => cb());
  }
}
