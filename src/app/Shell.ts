import { Container, Ticker, DESIGN_H, DESIGN_W } from '../render';
import { ArtService } from '../render/assets/art';
import { setButtonSoundHook } from '../render/ui/Button';
import type { App } from '../app/App';
import { loadSubpackage } from '../platform/tt/subpackage';
import { InputRouter } from '../render/input/InputRouter';
import type { GestureAttempt } from '../domain/sleep/sleepJudge';
import { RenderApp } from '../render/pixi/App';
import { TextFactory } from '../render/pixi/TextFactory';
import { TextureCache } from '../render/pixi/TextureCache';
import { Transition } from '../render/ui/Transition';
import { BootScreen } from '../ui/screens/BootScreen';
import { HomeScreen } from '../ui/screens/HomeScreen';
import { SleepScreen } from '../ui/screens/SleepScreen';
import { ShareScreen, type ShareTab } from '../ui/screens/ShareScreen';
import { GrowthScreen, BookScreen, ChoreScreen, ShopScreen, AlbumScreen, AccountScreen } from '../ui/screens/GrowthScreens';
import { ART_PRELOAD } from '../ui/artKeys';
import type { SafeArea, ScreenContext, ScreenLike } from '../ui/screens/context';

export interface ShellOptions {
  canvas: HTMLCanvasElement;
  app: App;
  touchSource: import('../platform/interfaces').TouchSource;
  imageFactory: () => import('../render/pixi/TextureCache').HostImage;
  canvasFactory: () => HTMLCanvasElement;
  cssW: number;
  cssH: number;
  dpr: number;
}

/** 场景路由 + 输入分发 + 渲染根（T-01 的最小面） */
export class Shell {
  readonly render: RenderApp;
  readonly factory: TextFactory;
  readonly textures: TextureCache;
  readonly art: ArtService;
  readonly input: InputRouter;
  readonly ticker: Ticker;
  private readonly transition: Transition;
  private current: ScreenLike | null = null;
  private currentName = 'none';
  private readonly ctx: ScreenContext;

  constructor(private readonly opts: ShellOptions) {
    this.render = new RenderApp(opts.canvas);
    this.render.resize(opts.cssW, opts.cssH, opts.dpr);
    this.factory = new TextFactory(opts.canvasFactory);
    this.textures = new TextureCache(opts.imageFactory, opts.canvasFactory);
    this.art = new ArtService(this.textures, (name) => loadSubpackage(name));
    this.input = new InputRouter(this.render, opts.touchSource);
    this.ticker = this.render.app.ticker;
    this.transition = new Transition(this.ticker);

    // 按钮点击音：render 层不持有平台，由 Shell 注入一次
    setButtonSoundHook((key) => opts.app.platform.audio.playSfx(key));

    this.ctx = {
      app: opts.app,
      factory: this.factory,
      textures: this.textures,
      art: this.art,
      ticker: this.ticker,
      safeArea: this.computeSafeArea(),
      lowPerf: opts.app.platform.device.benchmark() === 'low',
      goHome: () => this.showHome(),
      goSleep: () => this.showSleep(),
      goShare: (tab) => this.showShare(tab),
      goGrowth: () => this.showGrowth(),
      goBook: () => this.showBook(),
      goChore: () => this.showChore(),
      goShop: () => this.showShop(),
      goAlbum: () => this.showAlbum(),
      goBoot: () => this.showBoot(),
      goAccount: () => this.showAccount(),
    };

    // L0 资源预加载：失败不阻断，屏幕保留色块 fallback
    this.art.preload(ART_PRELOAD);

    this.input.onDown((p) => this.current?.onDown?.(p));
    this.input.onMove((p) => {
      this.current?.onMove?.(p);
    });
    this.input.onUp((p) => this.current?.onUp?.(p));
    this.input.onGesture((g: GestureAttempt) => this.current?.onGesture?.(g));
    this.input.start();

    // 切后台：强写存档（T-02）；切回：补做跨日与事件，不推进节点
    opts.app.platform.device.onHide(() => {
      opts.app.handleHide();
      opts.app.platform.analytics.flush();
    });
    opts.app.platform.device.onShow(() => opts.app.handleShow());
  }

  /** 宿主安全区 → 设计坐标；只取正向内缩，避免 letterbox 产生负值 */
  private computeSafeArea(): SafeArea {
    const raw = this.opts.app.platform.device.safeArea();
    const top = this.render.toDesign(0, raw.top).y;
    const bottom = this.render.toDesign(0, this.opts.cssH - raw.bottom).y;
    const left = this.render.toDesign(raw.left, 0).x;
    const right = this.render.toDesign(this.opts.cssW - raw.right, 0).x;
    return {
      top: Math.max(0, Math.min(120, top)),
      bottom: Math.max(0, Math.min(120, DESIGN_H - bottom)),
      left: Math.max(0, Math.min(80, left)),
      right: Math.max(0, Math.min(80, DESIGN_W - right)),
    };
  }

  showBoot(): void {
    this.mount(new BootScreen(this.ctx) as unknown as ScreenLike, 'boot');
  }

  getApp(): App {
    return this.opts.app;
  }

  getSafeArea(): SafeArea {
    return this.ctx.safeArea;
  }

  getLowPerf(): boolean {
    return this.ctx.lowPerf;
  }

  showHome(): void {
    this.mount(new HomeScreen(this.ctx), 'home');
  }

  showSleep(): void {
    this.mount(new SleepScreen(this.ctx), 'sleep');
  }

  showShare(tab: ShareTab = 'emoji'): void {
    this.mount(new ShareScreen(this.ctx, tab), 'share');
  }

  showGrowth(): void {
    this.mount(new GrowthScreen(this.ctx), 'growth');
  }

  showBook(): void {
    this.mount(new BookScreen(this.ctx), 'book');
  }

  showChore(): void {
    this.mount(new ChoreScreen(this.ctx), 'chore');
  }

  showShop(): void {
    this.mount(new ShopScreen(this.ctx), 'shop');
  }

  showAlbum(): void {
    this.mount(new AlbumScreen(this.ctx), 'album');
  }

  showAccount(): void {
    this.mount(new AccountScreen(this.ctx), 'account');
  }

  /** 门禁取证：当前屏幕与睡眠进度 */
  debugState(): Record<string, unknown> {
    return { screen: this.currentName, ...(this.current?.debugState?.() ?? {}) };
  }

  private mount(next: ScreenLike, name: string): void {
    this.currentName = name;
    this.render.setBackground(name === 'sleep' ? 0x22242e : 0xf4ece1);
    // BGM 单轨：主界面（含成长子页）播放，哄睡让位给白噪音；切回主界面再淡入
    const audio = this.opts.app.platform.audio;
    if (name !== 'sleep' && name !== 'boot') {
      audio.stopWhiteNoise?.(200);
      audio.playBgm('home', { fadeMs: 300 });
    } else if (name === 'sleep') {
      audio.stopBgm(300);
    }
    // 先取消上一屏的转场，再销毁旧屏，避免对已销毁容器写属性
    this.transition.cancelAll();
    if (this.current) {
      this.render.root.removeChild(this.current.view as Container);
      this.current.destroy();
      (this.current.view as Container).destroy({ children: true });
    }
    this.current = next;
    this.render.root.addChild(next.view as Container);
    void this.transition.play(next.view as Container);
  }

  destroy(): void {
    this.transition.cancelAll();
    this.current?.destroy();
    this.render.destroy();
  }
}
