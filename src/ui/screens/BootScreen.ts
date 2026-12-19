import { Container, Graphics } from '../../render';
import type { Button } from '../../render/ui/Button';
import { Label } from '../../render/ui/Label';
import { Button as UiButton } from '../../render/ui/Button';
import { NineSlice } from '../../render/ui/NineSlice';
import { ScrollView } from '../../render/ui/ScrollView';
import { COLORS, LAYOUT } from '../theme';
import type { ScreenContext } from './context';

/**
 * 启动三屏（M3 / T-15）：适龄提示 → 隐私政策 → 用户协议。
 * 拒绝任一步都不可进入；同意前 AnalyticsService 一律丢弃（App.track 内已守卫）。
 * 文案为产品占位，正式协议/政策需法务确认后替换。
 */
export class BootScreen {
  readonly view = new Container();
  readonly buttons: Button[] = [];
  private readonly content = new Container();
  private scroll: ScrollView | null = null;
  private blockHint: Label | null = null;
  private step = 0;
  private agreed = false;
  private blocked = false;

  constructor(private readonly ctx: ScreenContext) {
    const bg = new Graphics();
    bg.beginFill(COLORS.bg);
    bg.drawRect(0, 0, LAYOUT.width, LAYOUT.height);
    bg.endFill();
    this.view.addChild(bg);
    this.view.addChild(this.content);
    this.render();
  }

  private render(): void {
    const { factory, app, safeArea } = this.ctx;
    const top = safeArea.top;
    for (const b of this.buttons) b.destroy({ children: true });
    this.buttons.length = 0;
    for (const child of this.content.removeChildren()) child.destroy({ children: true });
    this.scroll = null;

    const badge = new Graphics();
    badge.beginFill(COLORS.accent);
    badge.drawRoundedRect(LAYOUT.pad, top + 96, 240, 56, 28);
    badge.endFill();
    this.content.addChild(badge);
    this.content.addChild(
      new Label(factory, app.text('boot.age.badge'), { size: 26, color: '#fffaf2' }).centerAt(
        LAYOUT.pad + 120,
        top + 124,
      ),
    );
    const stepLabel = new Label(factory, `${this.step + 1}/3`, { size: 24, color: COLORS.sub });
    stepLabel.centerAt(LAYOUT.width - 70, top + 124);
    this.content.addChild(stepLabel);

    if (this.step === 0) this.renderAge(top);
    else if (this.step === 1) this.renderPrivacy(top);
    else this.renderAgreement(top);

    this.blockHint = new Label(factory, '', {
      size: 24,
      color: '#b4543c',
      wordWrap: true,
      wordWrapWidth: 620,
      align: 'center',
    });
    this.blockHint.position.set(65, top + 1200);
    this.content.addChild(this.blockHint);
    if (this.blocked) this.blockHint.setContent(app.text('boot.blocked.body'));
  }

  private readonly primaryY = 1010;
  private readonly secondaryY = 1124;

  private primary(textKey: string, onTap: () => void): void {
    const b = new UiButton(this.ctx.factory, this.ctx.app.text(textKey), 145, this.ctx.safeArea.top + this.primaryY, {
      w: 460,
      h: 96,
      bg: COLORS.accent,
      bgPressed: COLORS.accentPressed,
      size: 34,
    });
    b.onTap(onTap);
    this.buttons.push(b);
    this.content.addChild(b);
  }

  private secondary(textKey: string, x: number, w: number, onTap: () => void): void {
    const b = new UiButton(this.ctx.factory, this.ctx.app.text(textKey), x, this.ctx.safeArea.top + this.secondaryY, {
      w,
      h: 64,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 25,
    });
    b.onTap(onTap);
    this.buttons.push(b);
    this.content.addChild(b);
  }

  private renderAge(top: number): void {
    const { factory, app } = this.ctx;
    this.content.addChild(
      new Label(factory, app.text('boot.rating.kicker'), { size: 28, color: COLORS.sub }).centerAt(
        LAYOUT.width / 2,
        top + 210,
      ),
    );
    this.content.addChild(
      new Label(factory, app.text('boot.rating.title'), { size: 46, weight: 'bold' }).centerAt(
        LAYOUT.width / 2,
        top + 280,
      ),
    );
    const body = new Label(factory, app.text('boot.rating.body'), {
      size: 30,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 620,
      lineHeight: 48,
    });
    body.position.set(LAYOUT.pad + 34, top + 360);
    this.content.addChild(body);
    const tips = new Label(factory, app.text('boot.rating.tips'), {
      size: 24,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 600,
      lineHeight: 38,
    });
    tips.position.set(LAYOUT.pad + 34, top + 620);
    this.content.addChild(tips);
    this.primary('boot.age.continue', () => {
      this.blocked = false;
      this.step = 1;
      this.render();
    });
  }

  private renderPrivacy(top: number): void {
    const { factory, app } = this.ctx;
    this.content.addChild(
      new Label(factory, app.text('boot.privacy.title'), { size: 38, weight: 'bold' }).centerAt(
        LAYOUT.width / 2,
        top + 210,
      ),
    );
    this.content.addChild(
      new Label(factory, app.text('boot.privacy.body'), { size: 26, color: COLORS.sub }).centerAt(
        LAYOUT.width / 2,
        top + 258,
      ),
    );
    const panel = new NineSlice(this.ctx.textures.rounded('#fffaf3', 24), 670, 560, 24);
    panel.position.set(40, top + 300);
    this.content.addChild(panel);
    const body = new Label(factory, `${app.text('boot.privacy.dataList')}\n${app.text('boot.privacy.policyBody')}\n${app.text('boot.privacy.sdk')}`, {
      size: 26,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 600,
      lineHeight: 40,
    });
    body.position.set(4, 4);
    this.scroll = new ScrollView(64, top + 316, 622, 528);
    this.scroll.content.addChild(body);
    this.scroll.setContentHeight(body.text.height + 12);
    this.content.addChild(this.scroll);

    this.primary('boot.privacy.agree', () => {
      this.blocked = false;
      this.step = 2;
      this.render();
    });
    this.secondary('boot.privacy.decline', 145, 220, () => this.reject());
    this.secondary('boot.privacy.policy', 385, 220, () => app.openPolicy());
  }

  private renderAgreement(top: number): void {
    const { factory, app } = this.ctx;
    this.content.addChild(
      new Label(factory, app.text('boot.agreement.title'), { size: 38, weight: 'bold' }).centerAt(
        LAYOUT.width / 2,
        top + 210,
      ),
    );
    const panel = new NineSlice(this.ctx.textures.rounded('#fffaf3', 24), 670, 680, 24);
    panel.position.set(40, top + 250);
    this.content.addChild(panel);
    const body = new Label(factory, app.text('boot.agreement.body'), {
      size: 26,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 600,
      lineHeight: 40,
    });
    body.position.set(4, 4);
    this.scroll = new ScrollView(64, top + 266, 622, 648);
    this.scroll.content.addChild(body);
    this.scroll.setContentHeight(body.text.height + 12);
    this.content.addChild(this.scroll);

    this.primary('boot.agreement.agree', () => {
      void this.agree();
    });
    this.secondary('boot.agreement.decline', 145, 200, () => this.reject());
    this.secondary('boot.agreement.back', 365, 240, () => {
      this.blocked = false;
      this.step = 1;
      this.render();
    });
  }

  private async agree(): Promise<void> {
    if (this.agreed) return;
    this.agreed = true;
    const ok = await this.ctx.app.grantConsent();
    if (ok) this.ctx.goHome();
    else {
      this.agreed = false;
      this.blocked = true;
      this.blockHint?.setContent(this.ctx.app.text('boot.blocked.body'));
    }
  }

  private reject(): void {
    this.blocked = true;
    const hint = this.ctx.app.text('boot.blocked.body');
    this.blockHint?.setContent(hint);
    if (!this.blockHint) {
      const l = new Label(this.ctx.factory, hint, { size: 24, color: '#b4543c' });
      l.centerAt(LAYOUT.width / 2, this.ctx.safeArea.top + 1240);
      this.content.addChild(l);
      this.blockHint = l;
    }
  }

  onDown(p: { x: number; y: number }): void {
    if (this.scroll?.onDown(p)) return;
    for (const b of this.buttons) {
      if (b.contains(p)) b.press();
      else b.cancel();
    }
  }

  onMove(p: { x: number; y: number }): boolean {
    return this.scroll?.onMove(p) ?? false;
  }

  onUp(p: { x: number; y: number }): void {
    const scrolled = this.scroll?.onUp().scrolled ?? false;
    if (scrolled) {
      for (const b of this.buttons) b.cancel();
      return;
    }
    for (const b of this.buttons) {
      if (b.contains(p)) b.release();
      else b.cancel();
    }
  }

  debugState(): Record<string, unknown> {
    return {
      screen: 'boot',
      step: this.step,
      stepName: ['age', 'privacy', 'agreement'][this.step] ?? 'unknown',
      consented: this.ctx.app.hasConsent(),
      blocked: this.blocked,
      agreed: this.agreed,
      scrollOffset: this.scroll?.offset ?? 0,
      scrollContent: this.scroll?.contentHeight ?? 0,
    };
  }

  destroy(): void {
    /* 静态屏，无订阅 */
  }
}
