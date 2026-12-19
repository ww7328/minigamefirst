import type { StorageService } from '../interfaces';
import { getTT, webStorageGet, webStorageRemove, webStorageSet } from './tt';

/** tt.setStorageSync 适配；浏览器预览退化为 localStorage */
export class TtStorageService implements StorageService {
  get(key: string): string | null {
    const host = getTT();
    if (host?.getStorageSync) {
      try {
        const v = host.getStorageSync(key);
        return typeof v === 'string' && v.length > 0 ? v : null;
      } catch {
        return null;
      }
    }
    return webStorageGet(key);
  }

  set(key: string, value: string): boolean {
    const host = getTT();
    if (host?.setStorageSync) {
      try {
        host.setStorageSync(key, value);
        return true;
      } catch {
        return false;
      }
    }
    return webStorageSet(key, value);
  }

  remove(key: string): void {
    const host = getTT();
    if (host?.removeStorageSync) {
      try {
        host.removeStorageSync(key);
      } catch {
        /* ignore */
      }
      return;
    }
    webStorageRemove(key);
  }

  bytes(key: string): number {
    const v = this.get(key);
    return v ? new TextEncoder().encode(v).length : 0;
  }
}
