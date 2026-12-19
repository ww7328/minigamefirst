import { DAY_MS, dayDiff, shiftDayKey } from '../core/TimeUtil';
import type { AdConfig, AdPlacement, ConfigBundle, EventTiming } from '../core/configTypes';
import type { PlatformBundle } from '../platform/interfaces';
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
    this.runEvents('onEnterNode');
    this.track('app_start');

    void this.platform.time.refreshOffset().then(() => this.rolloverToday());
    this.platform.device.keepScreenOn(true);
    this.platform.ad.preload(['energy']);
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
    this.runEvents('onEnterNode');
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
    if (ok) this.track('privacy_consent');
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
    const today = this.dayKey();
    const base = this.save.lastSettleDayKey || shiftDayKey(today, -1);
    let start = shiftDayKey(base, 1);
    if (dayDiff(today, start) < 0) start = today;
    const nodeBefore = this.save.node;
    let save = this.save;
    let streak = save.meta.sleepStreak;
    for (let i = 0; i < 7; i++) {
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
      streak = out.report.sleepStreak;
    }
    this.apply(save, 'manual');
    return {
      ok: true,
      streak,
      routine: save.buffs.some((b) => b.id === 'routine'),
      nodeDelta: save.node - nodeBefore,
    };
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
    this.runEvents('onEnterNode');
    this.emit();
  }

  private apply(next: SaveV1, reason: 'settle' | 'manual' | 'hide' | 'purchase' | 'chore'): void {
    this.save = next;
    const result = this.saveService.save(next, reason);
    if (!result.ok) console.warn('[save]', result.error);
    this.emit();
  }

  private emit(): void {
    this.listeners.forEach((cb) => cb());
  }
}
