/**
 * 平台端口定义（架构 §5.1）——domain 只依赖这里的类型，不依赖 tt / wx。
 * 只允许 type-only 依赖存档类型，运行时不产生耦合。
 */
import type { SaveV1 } from '../data/SaveSchema';

export type PlatformId = 'tt' | 'wx';
export type Gender = 'boy' | 'girl';
export type StageId = 'baby' | 'kindergarten';
export type AdPolicy = 'strict' | 'full';
/** strict 下唯一可达；其余 6 位仅存在于配置 */
export type AdPlacementId = 'energy';

export interface SaveWriteMeta {
  ok: boolean;
  ms: number;
  bytes: number;
  error?: string;
}

/** 宿主触摸点（原始坐标，未归一化） */
export interface HostTouchPoint {
  id: number;
  x: number;
  y: number;
  t: number;
}

/** 触摸源端口：render/input 只依赖它，不认识 tt.*（§4.1 规则 2） */
export interface TouchSource {
  onStart(cb: (p: HostTouchPoint) => void): void;
  onMove(cb: (p: HostTouchPoint) => void): void;
  onEnd(cb: (p: HostTouchPoint) => void): void;
  onCancel(cb: (p: HostTouchPoint) => void): void;
}

export interface TimePort {
  now(): number;
  dayKey(ts?: number): string;
  refreshOffset(): Promise<{ offset: number; source: 'cloud' | 'cache' | 'none' }>;
  isRollback(now: number, lastSettleAt: number): boolean;
}

export interface AdService {
  policy(): AdPolicy;
  preload(ids?: AdPlacementId[]): void;
  availability(id: AdPlacementId): 'ready' | 'loading' | 'error' | 'unsupported';
  show(id: AdPlacementId): Promise<{ status: 'rewarded' | 'closed' | 'error'; code?: number }>;
  hideUntil(id: AdPlacementId): number;
}

export interface AudioService {
  playSfx(key: string, opts?: { volume?: number }): void;
  playBgm(key: string, opts?: { fadeMs?: number }): void;
  stopBgm(fadeMs?: number): void;
  /** 白噪音（哄睡）：实现方按需提供；未提供时调用方必须能降级 */
  playWhiteNoise?(kind: WhiteNoiseKind, opts?: { fadeMs?: number; volume?: number }): void;
  stopWhiteNoise?(fadeMs?: number): void;
  setVibration(on: boolean): void;
  vibrate(): void;
}

export type WhiteNoiseKind = 'rain' | 'fan' | 'heartbeat';

export interface AlbumSharePayload {
  templateId: string;
  layout: string;
  node: number;
  title: string;
  body: string;
  footer: string;
  childName: string;
}

export interface ShareService {
  saveCard(
    save: SaveV1,
    templateId: string,
    opts?: { title?: string; body?: string; footer?: string; emojiFile?: string },
  ): Promise<{ ok: boolean; path?: string; authDenied?: boolean; reason?: string; bytes?: number; code?: string }>;
  /** 相册页导出：版式参数化（polaroid / wide），字段已由 domain 白名单裁剪 */
  saveAlbum(payload: AlbumSharePayload): Promise<{ ok: boolean; path?: string; authDenied?: boolean; reason?: string; bytes?: number; code?: string }>;
  saveEmoji(
    gender: Gender,
    emojiId: string,
    opts?: { caption?: string; file?: string },
  ): Promise<{ ok: boolean; path?: string; authDenied?: boolean; reason?: string; bytes?: number; code?: string }>;
  share(payload: { title: string; imageUrl?: string; query?: string; channel?: 'video' | 'image' }): void;
}

export interface DeviceService {
  platform(): PlatformId;
  safeArea(): { top: number; bottom: number; left: number; right: number };
  benchmark(): 'low' | 'mid' | 'high';
  network(): 'online' | 'offline';
  onShow(cb: () => void): void;
  onHide(cb: () => void): void;
  keepScreenOn(on: boolean): void;
  vibrate(): void;
}

export interface PrivacyService {
  hasConsent(): boolean;
  requestConsent(): Promise<boolean>;
  openPolicy(): void;
  /** 注销/撤回：清除同意记录，之后埋点重新丢弃 */
  clearConsent(): void;
}

export interface AuthService {
  login(force?: boolean): Promise<{ ok: boolean; token?: string; accountId?: string; error?: string }>;
  token(): string | null;
  clear(): void;
}

export interface StorageService {
  get(key: string): string | null;
  set(key: string, value: string): boolean;
  remove(key: string): void;
  bytes(key: string): number;
}

export interface CloudService {
  serverTime(): Promise<number | null>;
  backupPut(json: string, updatedAt: number): Promise<boolean>;
  backupGet(): Promise<{ json: string; updatedAt: number } | null>;
  /** 注销：DELETE /account（删云端存档 + 埋点脱敏 + token 失效） */
  deleteAccount(): Promise<boolean>;
  nameCheck(name: string): Promise<'pass' | 'block' | 'error'>;
  report(events: unknown[], crashes?: unknown[]): Promise<boolean>;
}

export interface ComplianceService {
  status(): Promise<'ok' | 'restricted' | 'unknown'>;
  guard(): Promise<boolean>;
}

export interface AnalyticsService {
  track(event: string, params?: Record<string, string | number | boolean>): void;
  flush(): void;
  /** 崩溃上报：立即入队并发送（不等 10s 批量窗口） */
  reportCrash?(message: string, extra?: Record<string, string | number | boolean>): void;
  pending?(): number;
  /** 注销：丢弃未发送队列，不再上报 */
  clear?(): void;
}

/** 应用侧聚合，便于 DI 与平台契约测试 */
export interface PlatformBundle {
  platform: PlatformId;
  storage: StorageService;
  time: TimePort;
  ad: AdService;
  audio: AudioService;
  share: ShareService;
  device: DeviceService;
  privacy: PrivacyService;
  auth: AuthService;
  cloud: CloudService;
  compliance: ComplianceService;
  analytics: AnalyticsService;
}
