import { Application, Container } from 'pixi.js';

/** 设计分辨率（架构 §4.4：750 宽 UI，安全区叠加） */
export const DESIGN_W = 750;
export const DESIGN_H = 1334;

export interface Viewport {
  cssW: number;
  cssH: number;
  dpr: number;
}

/**
 * Pixi 渲染壳：只做 Application/Ticker、设计分辨率 letterbox 与坐标换算。
 * 不加载资源、不碰业务（T-22）。
 */
export class RenderApp {
  readonly app: Application;
  /** 逻辑根节点：子节点一律用 750×1334 设计坐标 */
  readonly root: Container;

  private view: Viewport = { cssW: DESIGN_W, cssH: DESIGN_H, dpr: 1 };
  private scale = 1;
  private ox = 0;
  private oy = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.app = new Application({
      view: canvas,
      width: DESIGN_W,
      height: DESIGN_H,
      backgroundColor: 0xf4ece1,
      antialias: true,
      resolution: 1,
      autoDensity: false,
      powerPreference: 'high-performance',
    });
    this.root = new Container();
    this.app.stage.addChild(this.root);
    this.app.ticker.start();
  }

  setBackground(color: number): void {
    this.app.renderer.background.color = color;
  }

  get rendererType(): string {
    const renderer = this.app.renderer as unknown as { type?: number };
    return renderer.type === 1 ? 'webgl' : 'canvas';
  }

  /** 屏幕尺寸变化（启动一次 + 真机 resize 再调） */
  resize(cssW: number, cssH: number, dpr = 1): void {
    this.view = { cssW, cssH, dpr };
    const adaptive = Math.min(2, Math.max(1, dpr));
    this.app.renderer.resolution = adaptive;
    this.app.renderer.resize(cssW, cssH);
    this.scale = Math.min(cssW / DESIGN_W, cssH / DESIGN_H);
    this.ox = (cssW - DESIGN_W * this.scale) / 2;
    this.oy = (cssH - DESIGN_H * this.scale) / 2;
    this.root.scale.set(this.scale);
    this.root.position.set(this.ox, this.oy);
  }

  getViewport(): Viewport {
    return this.view;
  }

  /** 宿主触摸坐标（CSS 像素）→ 设计坐标；门禁 3 用它算四角误差 */
  toDesign(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.ox) / this.scale, y: (y - this.oy) / this.scale };
  }

  toScreen(x: number, y: number): { x: number; y: number } {
    return { x: x * this.scale + this.ox, y: y * this.scale + this.oy };
  }

  destroy(): void {
    this.app.destroy(false, { children: true });
  }
}
