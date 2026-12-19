import type { DeviceService, PlatformId } from '../interfaces';
import { getTT } from './tt';

let probe: HTMLDivElement | null = null;

/** 读取浏览器 CSS safe-area（仅预览用；抖音侧必须用 tt.getSystemInfoSync().safeArea） */
function envPx(side: 'top' | 'bottom' | 'left' | 'right'): number {
  if (typeof document === 'undefined') return 0;
  if (!probe) {
    probe = document.createElement('div');
    probe.id = '__safe_probe';
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;';
    document.body.appendChild(probe);
  }
  const prop = side === 'top' ? 'paddingTop' : side === 'bottom' ? 'paddingBottom' : side === 'left' ? 'paddingLeft' : 'paddingRight';
  probe.style.paddingTop = '0px';
  probe.style.paddingBottom = '0px';
  probe.style.paddingLeft = '0px';
  probe.style.paddingRight = '0px';
  probe.style[prop] = `env(safe-area-inset-${side})`;
  const raw = getComputedStyle(probe)[prop];
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : 0;
}

export class TtDeviceService implements DeviceService {
  private hostOnline = true;
  private readonly shown = new Set<() => void>();
  private readonly hidden = new Set<() => void>();

  constructor() {
    const host = getTT();
    if (host?.onNetworkStatusChange) {
      host.onNetworkStatusChange((res: { isConnected?: boolean }) => {
        this.hostOnline = res?.isConnected !== false;
      });
      host.getNetworkType?.({
        success: (res: { networkType?: string }) => {
          this.hostOnline = res?.networkType !== 'none';
        },
      });
    }
    if (host?.onShow) host.onShow(() => this.shown.forEach((cb) => cb()));
    if (host?.onHide) host.onHide(() => this.hidden.forEach((cb) => cb()));
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.hidden.forEach((cb) => cb());
        else this.shown.forEach((cb) => cb());
      });
    }
  }

  platform(): PlatformId {
    return 'tt';
  }

  safeArea(): { top: number; bottom: number; left: number; right: number } {
    const host = getTT();
    try {
      const info = host?.getSystemInfoSync?.();
      if (info?.safeArea) {
        return {
          top: Number(info.safeArea.top) || 0,
          bottom: info.screenHeight ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0,
          left: Number(info.safeArea.left) || 0,
          right: info.screenWidth ? Math.max(0, info.screenWidth - info.safeArea.right) : 0,
        };
      }
    } catch {
      /* 真机低版本可能抛错 */
    }
    return { top: envPx('top'), bottom: envPx('bottom'), left: envPx('left'), right: envPx('right') };
  }

  benchmark(): 'low' | 'mid' | 'high' {
    const host = getTT();
    try {
      const level = Number(host?.getSystemInfoSync?.()?.benchmarkLevel ?? 0);
      if (level >= 20) return 'high';
      if (level > 0) return level < 10 ? 'low' : 'mid';
    } catch {
      /* ignore */
    }
    if (typeof navigator !== 'undefined') {
      const cores = navigator.hardwareConcurrency ?? 4;
      if (cores >= 8) return 'high';
      if (cores <= 2) return 'low';
    }
    return 'mid';
  }

  network(): 'online' | 'offline' {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
    return this.hostOnline ? 'online' : 'offline';
  }

  onShow(cb: () => void): void {
    this.shown.add(cb);
  }

  onHide(cb: () => void): void {
    this.hidden.add(cb);
  }

  keepScreenOn(on: boolean): void {
    try {
      getTT()?.setKeepScreenOn?.({ keepScreenOn: on });
    } catch {
      /* 失败静默 */
    }
  }

  vibrate(): void {
    const host = getTT();
    if (host?.vibrateShort) {
      try {
        host.vibrateShort({ type: 'light' });
        return;
      } catch {
        /* fallthrough */
      }
    }
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(12);
  }
}
