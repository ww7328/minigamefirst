import type { PrivacyService, StorageService } from '../interfaces';
import { getTT } from './tt';

const CONSENT_KEY = 'privacy_consent_v1';

/** 合规启动壳在 M3 完整实现；M0 只保证“同意前无上报”这一开关存在 */
export class TtPrivacyService implements PrivacyService {
  constructor(private readonly storage: StorageService) {}

  hasConsent(): boolean {
    return this.storage.get(CONSENT_KEY) === '1';
  }

  async requestConsent(): Promise<boolean> {
    const host = getTT();
    if (!host) {
      this.storage.set(CONSENT_KEY, '1');
      return true;
    }
    if (host.requirePrivacyAuthorize) {
      const ok = await new Promise<boolean>((resolve) => {
        try {
          host.requirePrivacyAuthorize({
            success: () => resolve(true),
            fail: () => resolve(false),
          });
        } catch {
          resolve(false);
        }
      });
      if (ok) this.storage.set(CONSENT_KEY, '1');
      return ok;
    }
    return false;
  }

  openPolicy(): void {
    try {
      getTT()?.openPrivacyContract?.();
    } catch {
      /* ignore */
    }
  }

  clearConsent(): void {
    this.storage.remove(CONSENT_KEY);
  }
}
