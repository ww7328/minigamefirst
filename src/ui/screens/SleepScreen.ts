import { Container, Graphics, Sprite, type Texture } from '../../render';
import type { GestureAttempt } from '../../domain/sleep/sleepJudge';
import {
  answerInterrupt,
  applyGesture,
  createSleepSession,
  interruptRemainingMs,
  pauseSleep,
  resumeSleep,
  tickSleep,
  type InterruptState,
  type SleepSessionState,
} from '../../domain/sleep/sleepJudge';
import {
  breathScale,
  dreamExpired,
  particleBudget,
  spawnPatParticles,
  stepParticles,
  type Particle,
} from '../../domain/sleep/sleepFx';
import { Button } from '../../render/ui/Button';
import { Label } from '../../render/ui/Label';
import { NineSlice } from '../../render/ui/NineSlice';
import { PopupStack } from '../../render/ui/PopupStack';
import { ExpressionPortrait } from '../components/ExpressionPortrait';
import { expressionForVerdict } from '../../domain/expression/expression';
import { ART } from '../artKeys';
import { applyButtonSkin } from '../skin';
import { COLORS, LAYOUT } from '../theme';
import type { ScreenContext, ScreenLike } from './context';

const WHITE_KINDS = ['rain', 'fan', 'heartbeat'] as const;

/**
 * 哄睡表现层（T-05）：手势内核仍是 domain 纯函数，这里只做坐标/动画/文案。
 * 表现分层：呼吸（Ticker）→ 粒子/梦话（可降级）→ 进度/打断（判定相关，不降级）。
 */
export class SleepScreen implements ScreenLike {
  readonly view = new Container();
  private readonly button: Button;
  private readonly progress: Label;
  private readonly hint: Label;
  private readonly verdict: Label;
  private readonly countdown: Label;
  private readonly popups = new PopupStack(LAYOUT.width, LAYOUT.height);
  private readonly optionButtons: Button[] = [];
  private readonly face = new Graphics();
  private readonly progressBar = new Graphics();
  private readonly particleLayer = new Graphics();
  private readonly dreamLabel: Label;
  private whiteBtn: Button | null = null;
  private whiteIndex = 0;
  private charSprite: Sprite | null = null;
  private charBaseScale = 1;
  private readonly particleSprites: Sprite[] = [];
  private heartTex: Texture | null = null;
  private sparkTex: Texture | null = null;
  private destroyed = false;
  private portrait: ExpressionPortrait | null = null;
  private readonly shareButtons: Button[] = [];
  private finishButton: Button | null = null;
  private state: SleepSessionState;
  private interruptView: InterruptState | null = null;
  private particles: Particle[] = [];
  private dreamShownFor: number | null = null;
  private paused = false;
  private finished = false;
  private lastFrame = Date.now();
  private readonly lowPerf: boolean;
  private readonly benchmark: 'low' | 'mid' | 'high';
  private readonly unsubscribeHide: () => void;
  private readonly unsubscribeShow: () => void;

  constructor(private readonly ctx: ScreenContext) {
    const { app, factory, safeArea, art } = ctx;
    const cfg = app.configs.sleep;
    this.benchmark = app.platform.device.benchmark();
    this.lowPerf = ctx.lowPerf || this.benchmark === 'low';
    this.state = createSleepSession(cfg, {
      tutorial: app.isTutorial(),
      stage: app.getSave().stage,
      now: app.now(),
      seed: Date.now() & 0xffffffff,
    });

    const bg = new Graphics();
    bg.beginFill(0x22242e);
    bg.drawRect(0, 0, LAYOUT.width, LAYOUT.height);
    bg.endFill();
    this.view.addChild(bg);

    // 夜晚房间背景：到位后替换纯色底；色块床保留作 fallback
    const bed = new Graphics();
    bed.beginFill(0x353847);
    bed.drawRoundedRect(110, 330, 530, 520, 36);
    bed.endFill();
    this.view.addChild(bed);
    art.when(ART.bgRoomSleep, (tex) => {
      if (this.destroyed) return;
      const sprite = new Sprite(tex);
      sprite.width = LAYOUT.width;
      sprite.height = LAYOUT.height;
      this.view.addChildAt(sprite, 0);
      bg.visible = false;
      bed.visible = false;
    });

    this.view.addChild(
      new Label(factory, app.text('sleep.title'), { size: 42, weight: 'bold', color: '#f6e7d8' }).centerAt(
        375,
        safeArea.top + 100,
      ),
    );
    this.hint = new Label(factory, app.text(this.state.tutorial ? 'sleep.tutorialHint' : 'sleep.hint'), {
      size: 26,
      color: '#c9b8a8',
      wordWrap: true,
      wordWrapWidth: 620,
      lineHeight: 38,
      align: 'center',
    });
    this.hint.position.set(65, safeArea.top + 160);
    this.view.addChild(this.hint);

    // 角色：睡觉贴图 + 呼吸；纹理未到位时用色块脸兜底
    this.view.addChild(this.face);
    this.view.addChild(this.particleLayer);
    this.drawFace(1);
    art.when(ART.babySleep, (tex) => {
      if (this.destroyed) return;
      const kid = new Sprite(tex);
      kid.anchor.set(0.5, 0.5);
      kid.width = 420;
      kid.height = 315;
      kid.position.set(375, 900);
      this.view.addChild(kid);
      this.face.visible = false;
      this.charSprite = kid;
      this.charBaseScale = kid.scale.x;
    });
    art.when(ART.fxHeart, (tex) => {
      this.heartTex = tex;
    });
    art.when(ART.fxSpark, (tex) => {
      this.sparkTex = tex;
    });

    this.portrait = new ExpressionPortrait(art, 108);
    this.portrait.position.set(648, 1018);
    this.portrait.setExpression('sleepy');
    this.view.addChild(this.portrait);

    this.view.addChild(this.progressBar);
    this.progress = new Label(factory, '', { size: 32, weight: 'bold', color: '#f6e7d8' }).centerAt(375, 1045);
    this.view.addChild(this.progress);
    this.verdict = new Label(factory, '', { size: 24, color: '#c9b8a8' }).centerAt(375, 1080);
    this.view.addChild(this.verdict);
    this.countdown = new Label(factory, '', { size: 24, color: '#e7b48f' }).centerAt(375, 1105);
    this.view.addChild(this.countdown);

    this.dreamLabel = new Label(factory, '', { size: 26, color: '#f0d9c4', wordWrap: true, wordWrapWidth: 420 });
    this.dreamLabel.position.set(180, 300);
    this.dreamLabel.alpha = 0;
    this.view.addChild(this.dreamLabel);

    this.button = new Button(factory, app.text('sleep.verdict.done'), 265, 1130, {
      w: 220,
      h: 64,
      bg: 0x4a4d5e,
      bgPressed: 0x60647a,
      size: 24,
    });
    this.button.onTap(() => ctx.goHome());
    this.view.addChild(this.button);

    // 白噪音：雨/风扇/心跳/关，默认雨；与 BGM 单轨互斥（Shell 已在进入本屏时淡出 BGM）
    this.whiteBtn = new Button(factory, this.whiteLabel(), 60, 296, {
      w: 222,
      h: 58,
      bg: COLORS.panel,
      bgPressed: COLORS.panelEdge,
      color: COLORS.ink,
      size: 22,
    });
    this.whiteBtn.onTap(() => this.cycleWhiteNoise());
    this.view.addChild(this.whiteBtn);
    applyButtonSkin(art, this.whiteBtn, ART.btnSoft, ART.btnSoftDown, 14);
    app.platform.audio.playWhiteNoise?.('rain', { volume: 0.45 });

    this.view.addChild(this.popups.view);
    this.refresh();

    ctx.ticker.add(this.onTick);
    // 切后台冻结打断倒计时（验收 3）；切回补回暂停时长
    this.unsubscribeHide = this.subscribeHide();
    this.unsubscribeShow = this.subscribeShow();
  }

  private whiteLabel(): string {
    const key = this.whiteIndex >= WHITE_KINDS.length ? 'sleep.white.off' : `sleep.white.${WHITE_KINDS[this.whiteIndex]}`;
    return this.ctx.app.text('sleep.whiteNoise', { name: this.ctx.app.text(key) });
  }

  private cycleWhiteNoise(): void {
    this.whiteIndex = (this.whiteIndex + 1) % (WHITE_KINDS.length + 1);
    const audio = this.ctx.app.platform.audio;
    if (this.whiteIndex < WHITE_KINDS.length) {
      audio.playWhiteNoise?.(WHITE_KINDS[this.whiteIndex], { volume: 0.45 });
    } else {
      audio.stopWhiteNoise?.(200);
    }
    this.whiteBtn?.setText(this.whiteLabel());
  }

  private subscribeHide(): () => void {
    const device = this.ctx.app.platform.device;
    let active = true;
    device.onHide(() => {
      if (!active || this.finished) return;
      this.paused = true;
      this.state = pauseSleep(this.state, Date.now());
      if (this.state.status === 'interrupted') this.verdict.setContent(this.ctx.app.text('sleep.verdict.paused'));
    });
    return () => {
      active = false;
    };
  }

  private subscribeShow(): () => void {
    const device = this.ctx.app.platform.device;
    let active = true;
    device.onShow(() => {
      if (!active || this.finished) return;
      this.paused = false;
      this.state = resumeSleep(this.state, Date.now());
      this.lastFrame = Date.now();
    });
    return () => {
      active = false;
    };
  }

  private get hitRect() {
    const cfg = this.ctx.app.configs.sleep.hitArea;
    const box = { x: 200, y: 380, w: 350, h: 420 };
    const w = box.w * cfg.relW;
    const h = box.h * cfg.relH;
    return { x: box.x + box.w / 2 - w / 2, y: box.y + box.h * 0.55 - h / 2, w, h };
  }

  private drawFace(breath: number): void {
    if (this.charSprite) return;
    this.face.clear();
    this.face.beginFill(0xf3c9a8);
    this.face.drawCircle(375, 560 + (1 - breath) * 6, 118 * breath);
    this.face.endFill();
    this.face.beginFill(0x3a2f2b);
    this.face.drawEllipse(336, 548, 12, breath > 0.999 ? 12 : 3);
    this.face.drawEllipse(414, 548, 12, breath > 0.999 ? 12 : 3);
    this.face.endFill();
    this.face.beginFill(0x353847);
    this.face.drawRoundedRect(265, 640, 220, 180, 60);
    this.face.endFill();
  }

  private spawnParticles(): void {
    const budget = particleBudget(this.benchmark, 10, this.ctx.app.configs.sleep.perf.particleScale);
    this.particles.push(...spawnPatParticles(budget, { x: 375, y: 620 }, { x: 130, y: 120 }));
    // 上限保护：低端机同屏粒子不超过 60
    const cap = this.lowPerf ? 30 : 60;
    if (this.particles.length > cap) this.particles = this.particles.slice(-cap);
  }

  private drawParticles(): void {
    if (this.heartTex) {
      // 贴图粒子：同一批 Sprite 复用，避免每帧创建显示对象
      this.particleLayer.clear();
      while (this.particleSprites.length < this.particles.length) {
        const s = new Sprite(this.heartTex);
        s.anchor.set(0.5);
        this.particleLayer.addChild(s);
        this.particleSprites.push(s);
      }
      for (let i = 0; i < this.particleSprites.length; i++) {
        const s = this.particleSprites[i];
        const p = this.particles[i];
        if (!p) {
          s.visible = false;
          continue;
        }
        const t = p.life / p.maxLife;
        s.visible = true;
        if (this.sparkTex && i % 4 === 3) s.texture = this.sparkTex;
        else s.texture = this.heartTex;
        s.position.set(p.x, p.y);
        const size = Math.max(12, p.size * 2.6) * (0.45 + 0.55 * t);
        s.width = size;
        s.height = size;
        s.alpha = 0.2 + 0.7 * t;
        s.rotation = (1 - t) * 0.6;
      }
      return;
    }
    this.particleLayer.clear();
    if (this.particles.length === 0) return;
    for (const p of this.particles) {
      const t = p.life / p.maxLife;
      this.particleLayer.beginFill(0xf6e7d8, 0.18 + 0.5 * t);
      this.particleLayer.drawCircle(p.x, p.y, p.size * t);
      this.particleLayer.endFill();
    }
  }

  private readonly onTick = (): void => {
    const now = Date.now();
    const dt = Math.min(120, now - this.lastFrame);
    this.lastFrame = now;
    if (this.finished) return;

    const breath = breathScale(now, this.lowPerf);
    if (this.charSprite) {
      const k = this.charBaseScale * (0.985 + (breath - 0.97) * 0.5);
      this.charSprite.scale.set(k);
      this.charSprite.y = 900 + (1 - breath) * 10;
    } else {
      this.drawFace(breath);
    }
    this.particles = stepParticles(this.particles, dt);
    this.drawParticles();

    if (this.state.dream && this.dreamShownFor !== this.state.dream.at) {
      this.dreamShownFor = this.state.dream.at;
      this.dreamLabel.setContent(this.ctx.app.text(this.state.dream.textKey));
      this.dreamLabel.alpha = 1;
      this.portrait?.setExpression('sleepy');
      this.ctx.app.platform.audio.playSfx('dream');
    }
    if (this.state.dream && dreamExpired(this.state.dream.at, now, this.ctx.app.configs.sleep.dreamTalk.durationMs)) {
      this.dreamLabel.alpha = 0;
    }

    if (this.state.status === 'interrupted' && this.state.interrupt) {
      const remain = interruptRemainingMs(this.state, now);
      const total = this.state.interrupt.timeoutMs;
      this.countdown.setContent(this.ctx.app.text('sleep.countdown', { n: (remain / 1000).toFixed(1) }));
      this.countdown.text.alpha = remain < total * 0.35 ? 0.55 + 0.45 * Math.sin(now / 90) : 1;
      if (!this.paused) {
        const res = tickSleep(this.state, now, this.ctx.app.configs.sleep);
        if (res.outcome === 'timeout') {
          this.state = res.state;
          this.closeInterrupt();
          this.ctx.app.platform.audio.playSfx('wrong');
          this.refresh();
        }
      }
    }
  };

  onGesture(g: GestureAttempt): void {
    if (this.popups.isOpen || this.finished || this.paused) return;
    const cfg = this.ctx.app.configs.sleep;
    const characterHeight = 420;
    const res = applyGesture(this.state, g, cfg, this.hitRect, characterHeight);
    this.state = res.state;
    if (res.result.ok) {
      this.ctx.app.platform.audio.playSfx('pat');
      this.spawnParticles();
    } else {
      this.ctx.app.platform.audio.playSfx('wrong');
    }
    this.portrait?.setExpression(expressionForVerdict(this.state.lastVerdict));
    this.refresh();
    if (this.state.status === 'done') this.finish();
    else if (this.state.status === 'interrupted') this.openInterrupt();
  }

  private openInterrupt(): void {
    const it = this.state.interrupt;
    if (!it) return;
    this.interruptView = it;
    const panel = new Container();
    const bg = new NineSlice(this.ctx.textures.rounded('#fffaf3', 28), 600, 470, 28);
    bg.position.set(75, 430);
    panel.addChild(bg);
    const prompt = new Label(this.ctx.factory, this.ctx.app.text(it.promptKey), {
      size: 30,
      wordWrap: true,
      wordWrapWidth: 520,
      lineHeight: 44,
    });
    prompt.position.set(115, 470);
    panel.addChild(prompt);

    this.optionButtons.length = 0;
    it.options.forEach((opt, i) => {
      const btn = new Button(this.ctx.factory, this.ctx.app.text(opt.textKey), 135, 640 + i * 84, {
        w: 480,
        h: 72,
        bg: COLORS.accent,
        bgPressed: COLORS.accentPressed,
        size: 28,
      });
      btn.onTap(() => this.answer(opt.id));
      this.optionButtons.push(btn);
      panel.addChild(btn);
    });
    this.popups.push(panel);
    this.portrait?.setExpression('surprised');
    this.ctx.app.platform.audio.playSfx('interrupt');
  }

  private answer(optionId: string): void {
    if (!this.interruptView) return;
    const res = answerInterrupt(this.state, optionId, Date.now(), this.ctx.app.configs.sleep);
    this.state = res.state;
    this.closeInterrupt();
    this.ctx.app.platform.audio.playSfx(res.outcome === 'correct' ? 'correct' : 'wrong');
    this.portrait?.setExpression(res.outcome === 'correct' ? 'proud' : 'sad');
    this.verdict.setContent(
      this.ctx.app.text(
        res.outcome === 'correct' ? 'sleep.correct' : res.outcome === 'timeout' ? 'sleep.timeout' : 'sleep.recovered',
      ),
    );
    this.refresh();
    if (this.state.status === 'done') this.finish();
  }

  private closeInterrupt(): void {
    this.interruptView = null;
    this.popups.clear();
    this.optionButtons.length = 0;
    this.countdown.setContent('');
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    const out = this.ctx.app.settleSleep(this.state.tutorial);
    this.ctx.app.platform.audio.playSfx('done');
    this.ctx.app.platform.audio.stopWhiteNoise?.(400);
    this.portrait?.setExpression('smile');
    const panel = new Container();
    const bg = new NineSlice(this.ctx.textures.rounded('#fffaf3', 28), 600, 560, 28);
    bg.position.set(75, 420);
    panel.addChild(bg);
    panel.addChild(
      new Label(this.ctx.factory, this.ctx.app.text('sleep.doneTitle'), { size: 40, weight: 'bold' }).centerAt(375, 478),
    );
    const note = new Label(this.ctx.factory, this.ctx.app.text('sleep.doneNote'), {
      size: 28,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 500,
      lineHeight: 42,
      align: 'center',
    });
    note.position.set(125, 520);
    panel.addChild(note);
    const detail = out.ok
      ? `${this.ctx.app.text('sleep.finish.outro')}\n亲密 ${out.report.bondDelta >= 0 ? '+' : ''}${out.report.bondDelta} · 心情 ${out.report.moodDelta >= 0 ? '+' : ''}${out.report.moodDelta}`
      : this.ctx.app.text(out.reason === 'alreadySettled' ? 'sleep.alreadySettled' : 'sleep.doneNote');
    const line = new Label(this.ctx.factory, detail, {
      size: 24,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 500,
      lineHeight: 38,
    });
    line.position.set(125, 636);
    panel.addChild(line);
    const toEmoji = new Button(this.ctx.factory, this.ctx.app.text('sleep.shareEmoji'), 135, 742, {
      w: 200,
      h: 64,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 24,
    });
    toEmoji.onTap(() => this.ctx.goShare('emoji'));
    const toCard = new Button(this.ctx.factory, this.ctx.app.text('sleep.shareCard'), 355, 742, {
      w: 200,
      h: 64,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 24,
    });
    toCard.onTap(() => this.ctx.goShare('card'));
    this.shareButtons.push(toEmoji, toCard);
    panel.addChild(toEmoji, toCard);

    const back = new Button(this.ctx.factory, this.ctx.app.text('boot.ready.enter'), 165, 810, {
      w: 420,
      h: 84,
      bg: COLORS.accent,
      bgPressed: COLORS.accentPressed,
      size: 30,
    });
    back.onTap(() => this.ctx.goHome());
    this.finishButton = back;
    panel.addChild(back);
    this.popups.push(panel);
  }

  private refresh(): void {
    const need = this.state.need;
    this.progress.setContent(`${this.ctx.app.text('sleep.progress', { n: String(this.state.progress) })}  (${this.state.progress}/${need})`);
    const keyMap: Record<string, string> = {
      ok: 'sleep.verdict.ok',
      tooFast: 'sleep.verdict.tooFast',
      tooShort: 'sleep.verdict.tooShort',
      tooSlow: 'sleep.verdict.tooSlow',
      notVertical: 'sleep.verdict.notVertical',
      tooSmall: 'sleep.verdict.tooSmall',
      outOfHitArea: 'sleep.verdict.outOfHitArea',
      interrupted: 'sleep.verdict.interrupted',
      done: 'sleep.verdict.done',
    };
    const v = this.state.lastVerdict;
    if (v) this.verdict.setContent(this.ctx.app.text(keyMap[v] ?? 'sleep.hint'));

    // 进度条：10 格（教程 3 格），纯图形不参与判定
    const total = this.state.need;
    const segW = 56;
    const gap = 8;
    const startX = (LAYOUT.width - (segW * total + gap * (total - 1))) / 2;
    this.progressBar.clear();
    for (let i = 0; i < total; i++) {
      this.progressBar.beginFill(i < this.state.progress ? COLORS.accent : 0x3d4052, 0.9);
      this.progressBar.drawRoundedRect(startX + i * (segW + gap), 1010, segW, 14, 7);
      this.progressBar.endFill();
    }
  }

  onDown(p: { x: number; y: number }): void {
    if (this.popups.isOpen) {
      this.button.cancel();
      for (const b of this.optionButtons) b.contains(p) ? b.press() : b.cancel();
      if (this.finishButton) this.finishButton.contains(p) ? this.finishButton.press() : this.finishButton.cancel();
      for (const b of this.shareButtons) b.contains(p) ? b.press() : b.cancel();
      return;
    }
    this.button.contains(p) ? this.button.press() : this.button.cancel();
  }

  onUp(p: { x: number; y: number }): void {
    if (this.popups.isOpen) {
      for (const b of this.optionButtons) b.contains(p) ? b.release() : b.cancel();
      if (this.finishButton) this.finishButton.contains(p) ? this.finishButton.release() : this.finishButton.cancel();
      for (const b of this.shareButtons) b.contains(p) ? b.release() : b.cancel();
      return;
    }
    if (this.button.contains(p)) this.button.release();
    else this.button.cancel();
    for (const b of this.optionButtons) {
      if (b.contains(p)) b.release();
      else b.cancel();
    }
  }

  debugState(): Record<string, unknown> {
    return {
      progress: this.state.progress,
      need: this.state.need,
      status: this.state.status,
      interruptsFired: this.state.milestonesFired,
      lastVerdict: this.state.lastVerdict,
      lastLog: this.state.logs[this.state.logs.length - 1] ?? null,
      popup: this.popups.depth,
      interruptOptions: this.state.interrupt?.options.map((o) => ({ id: o.id, correct: o.correct })) ?? [],
      finished: this.finished,
      paused: this.paused,
      particles: this.particles.length,
      lowPerf: this.lowPerf,
      dream: this.state.dream?.textKey ?? null,
      decisions: this.state.decisions.length,
      interruptRemaining: this.state.interrupt ? interruptRemainingMs(this.state, Date.now()) : 0,
      art: this.ctx.art.stats,
      artLoaded: this.charSprite !== null,
      whiteNoise: this.whiteIndex >= WHITE_KINDS.length ? 'off' : WHITE_KINDS[this.whiteIndex],
      expression: this.portrait?.expression ?? null,
    };
  }

  destroy(): void {
    this.destroyed = true;
    this.ctx.app.platform.audio.stopWhiteNoise?.(150);
    this.ctx.ticker.remove(this.onTick);
    this.unsubscribeHide();
    this.unsubscribeShow();
  }
}
