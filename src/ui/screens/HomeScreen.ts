import { Container, Graphics, Sprite } from '../../render';
import { Button } from '../../render/ui/Button';
import { Label } from '../../render/ui/Label';
import { toHudVM } from '../../domain/hud/HudVM';
import { outdoorStatus } from '../../domain/outdoor/outdoor';
import { HudBar } from '../components/HudBar';
import { ExpressionPortrait } from '../components/ExpressionPortrait';
import { expressionFor } from '../../domain/expression/expression';
import { ART } from '../artKeys';
import { applyButtonSkin } from '../skin';
import { COLORS, LAYOUT } from '../theme';
import type { ScreenContext } from './context';

/** 主界面：房间背景 + 孩子 + HUD + 行动卡；素材未就绪时保留色块占位 */
export class HomeScreen {
  readonly view = new Container();
  readonly buttons: Button[] = [];
  private readonly hud: HudBar;
  private readonly labels: Record<string, Label> = {};
  private readonly unsubscribe: () => void;
  private toast: Label | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private portrait: ExpressionPortrait | null = null;
  private adBtn: Button | null = null;

  constructor(private readonly ctx: ScreenContext) {
    const { app, factory, safeArea, art } = ctx;
    const bg = new Graphics();
    bg.beginFill(COLORS.bg);
    bg.drawRect(0, 0, LAYOUT.width, LAYOUT.height);
    bg.endFill();
    this.view.addChild(bg);

    const stageY = 300 + safeArea.top;
    // 色块角色：美术未加载时的兜底（加载成功后隐藏）
    const stage = new Graphics();
    stage.beginFill(0xe8d6c3);
    stage.drawRoundedRect(150, stageY, 450, 470, 40);
    stage.endFill();
    this.view.addChild(stage);

    art.when(ART.bgRoomDay, (tex) => {
      if (this.destroyed) return;
      const sprite = new Sprite(tex);
      sprite.width = LAYOUT.width;
      sprite.height = LAYOUT.height;
      this.view.addChildAt(sprite, 0);
      bg.visible = false;
      stage.visible = false;
    });

    this.hud = new HudBar(ctx, {
      x: 14,
      y: 16,
      width: 722,
      topInset: safeArea.top,
      lowPerf: ctx.lowPerf,
    });
    this.view.addChild(this.hud.view);

    const body = new Graphics();
    body.beginFill(0xf3c9a8);
    body.drawCircle(375, stageY + 170, 120);
    body.endFill();
    body.beginFill(0xf7dcc4);
    body.drawRoundedRect(265, stageY + 270, 220, 170, 80);
    body.endFill();
    this.view.addChild(body);
    art.when(ART.babyIdle, (tex) => {
      if (this.destroyed) return;
      const kid = new Sprite(tex);
      kid.anchor.set(0.5, 1);
      kid.width = 280;
      kid.height = 364;
      kid.position.set(600, 900);
      this.view.addChild(kid);
      body.visible = false;
    });

    // 表情差分：主界面待机用 calm，户外成功切 laugh（真实 Spine 到位后替换整脸）
    this.portrait = new ExpressionPortrait(art, 120);
    this.portrait.position.set(600, 462);
    this.portrait.setExpression(expressionFor('idle'));
    this.view.addChild(this.portrait);

    const welcome = new Label(factory, app.text('boot.ready.title'), { size: 30, color: COLORS.sub });
    welcome.centerAt(375, stageY + 500);
    this.view.addChild(welcome);
    this.labels.welcome = welcome;
    art.when(ART.bgRoomDay, () => {
      welcome.visible = false;
    });
    const sleepBtn = new Button(factory, app.text('sleep.title'), 90, 900, {
      w: 570,
      h: 110,
      bg: COLORS.accent,
      bgPressed: COLORS.accentPressed,
      size: 36,
    });
    sleepBtn.onTap(() => ctx.goSleep());
    this.buttons.push(sleepBtn);
    this.view.addChild(sleepBtn);
    applyButtonSkin(art, sleepBtn, ART.btnPrimary, ART.btnPrimaryDown, 24);

    const outdoorBtn = new Button(factory, app.text('outdoor.baby.name'), 90, 1040, {
      w: 570,
      h: 96,
      bg: 0xb9c8a6,
      bgPressed: 0x9fb98a,
      color: COLORS.ink,
      size: 32,
    });
    outdoorBtn.onTap(() => this.doOutdoor());
    this.buttons.push(outdoorBtn);
    this.view.addChild(outdoorBtn);
    applyButtonSkin(art, outdoorBtn, ART.btnSoft, ART.btnSoftDown, 22);

    const shareEmoji = new Button(factory, app.text('home.emoji'), 90, 1152, {
      w: 270,
      h: 64,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 24,
    });
    shareEmoji.onTap(() => ctx.goShare('emoji'));
    this.buttons.push(shareEmoji);
    this.view.addChild(shareEmoji);
    applyButtonSkin(art, shareEmoji, ART.btnSoft, ART.btnSoftDown, 14);

    const shareCard = new Button(factory, app.text('home.card'), 390, 1152, {
      w: 270,
      h: 64,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 24,
    });
    shareCard.onTap(() => ctx.goShare('card'));
    this.buttons.push(shareCard);
    this.view.addChild(shareCard);
    applyButtonSkin(art, shareCard, ART.btnSoft, ART.btnSoftDown, 14);

    // M2 成长入口：共读 / 家务 / 商店 / 相册（幼儿园节点与锚点都在里面）
    const growthBtn = new Button(factory, app.text('home.growth'), 560, safeArea.top + 196, {
      w: 160,
      h: 62,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 24,
    });
    growthBtn.onTap(() => ctx.goGrowth());
    this.buttons.push(growthBtn);
    this.view.addChild(growthBtn);
    applyButtonSkin(art, growthBtn, ART.btnSoft, ART.btnSoftDown, 12);

    // M3：唯一激励视频入口（精力补充），门禁不可见时不渲染
    const adBtn = new Button(factory, app.text('ad.energy.entry'), 560, safeArea.top + 268, {
      w: 160,
      h: 58,
      bg: COLORS.accent,
      bgPressed: COLORS.accentPressed,
      color: '#fffaf2',
      size: 21,
    });
    adBtn.onTap(() => {
      void this.watchAd();
    });
    this.adBtn = adBtn;
    this.buttons.push(adBtn);
    this.view.addChild(adBtn);
    applyButtonSkin(art, adBtn, ART.btnPrimary, ART.btnPrimaryDown, 12);

    const reset = new Button(factory, app.text('home.reset'), 265, 1232, {
      w: 220,
      h: 54,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 24,
    });
    reset.onTap(() => {
      app.resetSave();
      this.showToast(app.text('boot.ready.enter'));
    });
    this.buttons.push(reset);
    this.view.addChild(reset);
    applyButtonSkin(art, reset, ART.btnSoft, ART.btnSoftDown, 12);

    this.unsubscribe = app.onChange(() => this.refresh());
    this.refresh();
  }

  private doOutdoor(): void {
    const { app } = this.ctx;
    const status = outdoorStatus(app.getSave(), app.configs.outdoor);
    if (!status.ok) {
      const key =
        status.reason === 'cap' ? 'outdoor.cap' : status.reason === 'energy' ? 'outdoor.noEnergy' : 'outdoor.locked';
      this.showToast(app.text(key));
      this.portrait?.setExpression(expressionFor('wrong'));
      return;
    }
    const result = app.doOutdoor();
    if (result.ok) {
      this.showToast(app.text('outdoor.result', { n: String(result.outcome.vitality) }));
      app.platform.audio.playSfx('chime');
      this.portrait?.setExpression(expressionFor('outdoor'));
    }
  }

  private async watchAd(): Promise<void> {
    const { app } = this.ctx;
    const result = await app.requestEnergyAd();
    if (result.ok) {
      this.showToast(app.text('ad.energy.reward'));
      app.platform.audio.playSfx('chime');
      return;
    }
    const key =
      result.reason === 'notEnded'
        ? 'ad.energy.notEnded'
        : result.reason === 'cap'
          ? 'ad.energy.hidden.cap'
          : result.reason === 'node'
            ? 'ad.energy.hidden.node'
            : result.reason === 'silent'
              ? 'ad.energy.hidden.silent'
              : result.reason === 'offline'
                ? 'ad.energy.hidden.offline'
                : 'ad.energy.hidden.error';
    this.showToast(app.text(key));
    this.refresh();
  }

  private showToast(text: string): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.toast) {
      this.view.removeChild(this.toast);
      this.toast.destroy({ children: true });
    }
    const l = new Label(this.ctx.factory, text, { size: 28, color: COLORS.sub });
    l.centerAt(375, 860);
    this.toast = l;
    this.view.addChild(l);
    this.toastTimer = setTimeout(() => {
      if (!this.toast) return;
      this.view.removeChild(this.toast);
      this.toast.destroy({ children: true });
      this.toast = null;
    }, 2200);
  }

  refresh(): void {
    const { app } = this.ctx;
    this.hud.update();
    const vm = toHudVM(app.getSave(), app.configs.balance);
    const sleepBtn = this.buttons[0];
    sleepBtn?.setEnabled(vm.energy.v >= app.configs.sleep.cost.energy);
    const outdoorBtn = this.buttons[1];
    outdoorBtn?.setEnabled(outdoorStatus(app.getSave(), app.configs.outdoor).ok);
    if (this.adBtn) {
      const ad = app.adState('energy');
      this.adBtn.visible = ad.visible;
      this.adBtn.setEnabled(ad.visible);
    }
  }

  hitButton(p: { x: number; y: number }): Button | null {
    return this.buttons.find((b) => b.visible && b.contains(p)) ?? null;
  }

  onDown(p: { x: number; y: number }): void {
    for (const b of this.buttons) {
      if (b.visible && b.contains(p)) b.press();
      else b.cancel();
    }
  }

  onUp(p: { x: number; y: number }): void {
    for (const b of this.buttons) {
      if (b.visible && b.contains(p)) b.release();
      else b.cancel();
    }
  }

  debugState(): Record<string, unknown> {
    return {
      hud: this.hud.vm,
      floats: this.hud.floatCount,
      energy: this.ctx.app.getSave().energy.value,
      node: this.ctx.app.getSave().node,
      stats: this.ctx.app.getSave().stats,
      art: this.ctx.art.stats,
      ad: this.ctx.app.adState('energy'),
      adDebug: this.ctx.app.adDebug(),
    };
  }

  destroy(): void {
    this.destroyed = true;
    this.unsubscribe();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.hud.destroy();
  }
}
