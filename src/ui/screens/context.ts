import type { Container, Ticker } from '../../render';
import type { App } from '../../app/App';
import type { ArtService } from '../../render/assets/art';
import type { TextFactory } from '../../render/pixi/TextFactory';
import type { TextureCache } from '../../render/pixi/TextureCache';

export interface SafeArea {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ScreenContext {
  app: App;
  factory: TextFactory;
  textures: TextureCache;
  /** 美术资源（异步到位，未加载时用色块兜底） */
  art: ArtService;
  ticker: Ticker;
  /** 设计坐标（750×1334）下的安全区，由 Shell 从宿主换算 */
  safeArea: SafeArea;
  /** 低端机标记：只允许降表现，不允许改判定 */
  lowPerf: boolean;
  goHome: () => void;
  goSleep: () => void;
  /** 表情包 / 分享卡入口（结算与主界面共用） */
  goShare: (tab: 'emoji' | 'card') => void;
  /** M2 玩法路由：成长面板 → 共读 / 家务 / 商店 / 相册 */
  goGrowth: () => void;
  goBook: () => void;
  goChore: () => void;
  goShop: () => void;
  goAlbum: () => void;
  /** 注销后回到启动三屏 */
  goBoot: () => void;
  goAccount: () => void;
}

/** 所有屏幕的最小契约：输入由 Shell 统一分发，屏幕自己不监听宿主 */
export interface ScreenLike {
  readonly view: Container;
  onDown?(p: { x: number; y: number }): void;
  onMove?(p: { x: number; y: number }): boolean;
  onUp?(p: { x: number; y: number }): void;
  onGesture?(g: import('../../domain/sleep/sleepJudge').GestureAttempt): void;
  debugState?(): Record<string, unknown>;
  destroy(): void;
}
