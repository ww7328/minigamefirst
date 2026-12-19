import { describe, expect, it } from 'vitest';
import { TtAdService } from '../src/platform/tt/ad';
import { TtStorageService } from '../src/platform/tt/storage';

describe('平台端口契约（浏览器预览降级）', () => {
  it('StorageService 读写删与字节数', () => {
    const storage = new TtStorageService();
    storage.set('k', 'hello');
    expect(storage.get('k')).toBe('hello');
    expect(storage.bytes('k')).toBe(5);
    storage.remove('k');
    expect(storage.get('k')).toBeNull();
  });

  it('AdService：strict 只暴露 energy；未完播返回 closed', async () => {
    const ad = new TtAdService({ policy: 'strict', adUnitId: 'tt-demo' });
    ad.preload(['energy']);
    expect(ad.availability('energy')).toBe('ready');
    expect(ad.availability('chore_boost' as never)).toBe('unsupported');
    expect(ad.policy()).toBe('strict');
    ad.setDemoOutcome('closed');
    await expect(ad.show('energy')).resolves.toEqual({ status: 'closed' });
    ad.setDemoOutcome('rewarded');
    await expect(ad.show('energy')).resolves.toEqual({ status: 'rewarded' });
    expect(ad.hideUntil('energy')).toBe(0);
  });
});
