import { Container, Graphics } from '../../render';
import type { Button } from '../../render/ui/Button';
import { Label } from '../../render/ui/Label';
import { Button as UiButton } from '../../render/ui/Button';
import { NineSlice } from '../../render/ui/NineSlice';
import { ScrollView } from '../../render/ui/ScrollView';
import { COLORS, LAYOUT } from '../theme';
import type { ScreenContext } from './context';

/**
 * 启动壳（T-15 的 M1 面）：适龄提示 → 隐私同意。
 * 拒绝隐私不可进入（停在当前页并给出提示），同意前不上报；完整三屏与实名时段在 M3。
 */
export class BootScreen {
  readonly view = new Container();
  readonly buttons: Button[] = [];
  private readonly scroll: ScrollView;
  private readonly blockHint: Label;
  private agreed = false;
  private blocked = false;

  constructor(private readonly ctx: ScreenContext) {
    const { factory, app, safeArea } = ctx;
    const top = safeArea.top;
    const bg = new Graphics();
    bg.beginFill(COLORS.bg);
    bg.drawRect(0, 0, LAYOUT.width, LAYOUT.height);
    bg.endFill();
    this.view.addChild(bg);

    const badge = new Graphics();
    badge.beginFill(COLORS.accent);
    badge.drawRoundedRect(LAYOUT.pad, top + 120, 240, 56, 28);
    badge.endFill();
    this.view.addChild(badge);
    this.view.addChild(
      new Label(factory, app.text('boot.age.badge'), { size: 26, color: '#fffaf2' }).centerAt(LAYOUT.pad + 120, top + 148),
    );

    this.view.addChild(
      new Label(factory, app.text('boot.rating.title'), { size: 44, weight: 'bold' }).centerAt(LAYOUT.width / 2, top + 250),
    );
    const rating = new Label(factory, app.text('boot.rating.body'), {
      size: 28,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 620,
      lineHeight: 44,
    });
    rating.position.set(LAYOUT.pad + 34, top + 300);
    this.view.addChild(rating);

    this.view.addChild(
      new Label(factory, app.text('boot.privacy.title'), { size: 36, weight: 'bold' }).centerAt(LAYOUT.width / 2, top + 600),
    );

    // 隐私正文放进滚动容器：长文案不溢出，拖拽不触发按钮
    const panel = new NineSlice(ctx.textures.rounded('#fffaf3', 24), 670, 300, 24);
    panel.position.set(40, top + 650);
    this.view.addChild(panel);
    const body = new Label(factory, `${app.text('boot.privacy.body')}\n${app.text('boot.privacy.dataList')}`, {
      size: 26,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 600,
      lineHeight: 40,
    });
    body.position.set(4, 4);
    this.scroll = new ScrollView(64, top + 666, 622, 268);
    this.scroll.content.addChild(body);
    this.scroll.setContentHeight(body.text.height + 12);
    this.view.addChild(this.scroll);

    const agree = new UiButton(factory, app.text('boot.privacy.agree'), 145, top + 1010, {
      w: 460,
      h: 96,
      bg: COLORS.accent,
      bgPressed: COLORS.accentPressed,
      size: 34,
    });
    agree.onTap(() => {
      void this.agree();
    });
    this.buttons.push(agree);
    this.view.addChild(agree);

    const reject = new UiButton(factory, app.text('boot.privacy.decline'), 145, top + 1124, {
      w: 220,
      h: 64,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 26,
    });
    reject.onTap(() => this.reject());
    this.buttons.push(reject);
    this.view.addChild(reject);

    const policy = new UiButton(factory, app.text('boot.privacy.policy'), 385, top + 1124, {
      w: 220,
      h: 64,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 26,
    });
    policy.onTap(() => app.openPolicy());
    this.buttons.push(policy);
    this.view.addChild(policy);

    this.blockHint = new Label(factory, '', {
      size: 24,
      color: '#b4543c',
      wordWrap: true,
      wordWrapWidth: 620,
      align: 'center',
    });
    this.blockHint.position.set(65, top + 1210);
    this.view.addChild(this.blockHint);
  }

  private async agree(): Promise<void> {
    if (this.agreed) return;
    this.agreed = true;
    const ok = await this.ctx.app.grantConsent();
    if (ok) this.ctx.goHome();
    else {
      this.agreed = false;
      this.blockHint.setContent(this.ctx.app.text('boot.blocked.body'));
    }
  }

  private reject(): void {
    this.blocked = true;
    this.blockHint.setContent(this.ctx.app.text('boot.blocked.body'));
  }

  onDown(p: { x: number; y: number }): void {
    if (this.scroll.onDown(p)) return;
    for (const b of this.buttons) {
      if (b.contains(p)) b.press();
      else b.cancel();
    }
  }

  onMove(p: { x: number; y: number }): boolean {
    return this.scroll.onMove(p);
  }

  onUp(p: { x: number; y: number }): void {
    const { scrolled } = this.scroll.onUp();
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
      consented: this.ctx.app.hasConsent(),
      blocked: this.blocked,
      agreed: this.agreed,
      scrollOffset: this.scroll.offset,
      scrollContent: this.scroll.contentHeight,
    };
  }

  destroy(): void {
    /* 静态屏，无订阅 */
  }
}
