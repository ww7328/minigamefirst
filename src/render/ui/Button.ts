import { Container, Graphics, Texture } from 'pixi.js';
import type { Rect, Point } from '../input/HitArea';
import { inRect } from '../input/HitArea';
import { Label } from './Label';
import { NineSlice } from './NineSlice';
import type { TextFactory } from '../pixi/TextFactory';

export interface ButtonStyle {
  w: number;
  h: number;
  radius?: number;
  bg?: number;
  bgPressed?: number;
  color?: string;
  size?: number;
  /** 贴图皮肤（九宫格）：提供后替代纯色圆角矩形 */
  skin?: Texture;
  skinPressed?: Texture;
  skinInset?: number;
}

export type ButtonSoundHook = (key: string) => void;
let soundHook: ButtonSoundHook | null = null;

/** 由 Shell 注入一次：按钮点击统一走 AudioService（render 层不认识平台） */
export function setButtonSoundHook(fn: ButtonSoundHook | null): void {
  soundHook = fn;
}

/** 按钮：矩形命中 + 按下反馈；不使用 Pixi EventSystem（T-23） */
export class Button extends Container {
  readonly rect: Rect;
  private readonly bg: Graphics;
  private readonly label: Label;
  private readonly style: ButtonStyle;
  private pressed = false;
  private enabled = true;
  private handler: (() => void) | null = null;
  private skinNormal: NineSlice | null = null;
  private skinPressed: NineSlice | null = null;

  constructor(factory: TextFactory, text: string, x: number, y: number, style: ButtonStyle) {
    super();
    this.style = style;
    this.rect = { x, y, w: style.w, h: style.h };
    this.bg = new Graphics();
    this.addChild(this.bg);
    this.label = new Label(factory, text, {
      size: style.size ?? 30,
      color: style.color ?? '#fffaf2',
      align: 'center',
    });
    this.addChild(this.label);
    this.label.text.anchor.set(0.5);
    this.label.position.set(style.w / 2, style.h / 2);
    this.draw(false);
    this.position.set(x, y);
    if (style.skin) this.ensureSkin();
  }

  /** 贴图异步到位后替换纯色底（保留 fallback，不阻塞首屏） */
  setSkin(normal: Texture, pressed?: Texture, inset = 28): void {
    this.style.skin = normal;
    this.style.skinPressed = pressed;
    this.style.skinInset = inset;
    this.ensureSkin();
  }

  private ensureSkin(): void {
    if (!this.style.skin || this.skinNormal) {
      if (this.skinNormal) this.skinNormal.visible = !this.pressed;
      if (this.skinPressed) this.skinPressed.visible = this.pressed;
      return;
    }
    const inset = this.style.skinInset ?? 28;
    this.skinNormal = new NineSlice(this.style.skin, this.style.w, this.style.h, inset);
    this.addChildAt(this.skinNormal, 0);
    if (this.style.skinPressed) {
      this.skinPressed = new NineSlice(this.style.skinPressed, this.style.w, this.style.h, inset);
      this.skinPressed.visible = false;
      this.addChildAt(this.skinPressed, 1);
    }
    this.bg.visible = false;
    this.draw(this.pressed);
  }

  private draw(pressed: boolean): void {
    if (this.skinNormal) {
      this.skinNormal.visible = !pressed;
      if (this.skinPressed) this.skinPressed.visible = pressed;
      this.alpha = this.enabled ? 1 : 0.55;
      return;
    }
    const r = this.style.radius ?? this.style.h / 2;
    const color = pressed ? (this.style.bgPressed ?? 0xc98d6b) : (this.style.bg ?? 0xd9a27c);
    this.bg.clear();
    this.bg.beginFill(this.enabled ? color : 0xcbbfb5, 1);
    this.bg.drawRoundedRect(0, 0, this.style.w, this.style.h, r);
    this.bg.endFill();
  }

  setText(text: string): void {
    this.label.setContent(text);
  }

  /** 换肤时同步文字颜色（深底用浅字，浅底用深字） */
  setLabelColor(color: string): void {
    this.label.text.style.fill = color;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.draw(false);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  onTap(cb: () => void): void {
    this.handler = cb;
  }

  contains(p: Point): boolean {
    return this.enabled && inRect(p, this.rect);
  }

  press(): void {
    if (!this.enabled) return;
    this.pressed = true;
    this.draw(true);
  }

  release(): void {
    if (!this.pressed) return;
    this.pressed = false;
    this.draw(false);
    soundHook?.('tap');
    this.handler?.();
  }

  /** 手势结束后若落在按钮外，不触发点击 */
  cancel(): void {
    if (!this.pressed) return;
    this.pressed = false;
    this.draw(false);
  }
}
