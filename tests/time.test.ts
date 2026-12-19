import { describe, expect, it } from 'vitest';
import { dayDiff, dayKeyOf, shiftDayKey } from '../src/core/TimeUtil';
import { TtTimeService } from '../src/platform/tt/time';
import { MemoryStorage, fakeCloud } from './helpers';

function at(y: number, mo: number, d: number, h: number, mi = 0): number {
  return new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
}

describe('时间服务（06:00 日界 / offset / 回拨）', () => {
  it('05:59 与 06:00 分属不同 dayKey', () => {
    expect(dayKeyOf(at(2026, 12, 18, 5, 59))).toBe('2026-12-17');
    expect(dayKeyOf(at(2026, 12, 18, 6, 0))).toBe('2026-12-18');
    expect(dayKeyOf(at(2026, 12, 18, 23, 59))).toBe('2026-12-18');
  });

  it('±1 天：dayKey 与 dayDiff 正确', () => {
    const key = dayKeyOf(at(2026, 12, 18, 12));
    expect(shiftDayKey(key, 1)).toBe('2026-12-19');
    expect(shiftDayKey(key, -1)).toBe('2026-12-17');
    expect(dayDiff('2026-12-17', '2026-12-18')).toBe(1);
    expect(dayDiff('2026-12-18', '2026-12-18')).toBe(0);
  });

  it('云端取时：offset 生效并写缓存；断网启动沿用缓存 offset', async () => {
    const storage = new MemoryStorage();
    let local = at(2026, 12, 18, 12);
    const svc = new TtTimeService({ storage, cloud: fakeCloud(local + 5000), clock: () => local });
    const refreshed = await svc.refreshOffset();
    expect(refreshed).toMatchObject({ offset: 5000, source: 'cloud' });
    expect(svc.now()).toBe(local + 5000);

    local += 60_000;
    const offline = new TtTimeService({ storage, cloud: fakeCloud(null), clock: () => local });
    expect(offline.now()).toBe(local + 5000);
    const r2 = await offline.refreshOffset();
    expect(r2.source).toBe('cache');
  });

  it('offset 异常（>7 天）被丢弃并保留原值', async () => {
    const storage = new MemoryStorage();
    const warnings: string[] = [];
    const local = at(2026, 12, 18, 12);
    const svc = new TtTimeService({
      storage,
      cloud: fakeCloud(local + 8 * 86_400_000),
      clock: () => local,
      warn: (m) => warnings.push(m),
    });
    const r = await svc.refreshOffset();
    expect(r.offset).toBe(0);
    expect(warnings.join()).toContain('time_offset_anomaly');
  });

  it('回拨保护：只有超过 60s 的回拨才算异常', () => {
    const svc = new TtTimeService({ storage: new MemoryStorage(), cloud: fakeCloud(null), clock: () => 0 });
    expect(svc.isRollback(1000, 100_000)).toBe(true);
    expect(svc.isRollback(50_000, 100_000)).toBe(false);
  });

  it('结算拒绝回拨（pure）', async () => {
    const { settle } = await import('../src/domain/settle/settle');
    const { loadBundledConfigs } = await import('../src/data/ConfigStore');
    const { createNewSave } = await import('../src/data/SaveSchema');
    const { bundle } = loadBundledConfigs('tt');
    const now = at(2026, 12, 18, 21);
    const save = createNewSave({ now, dayKey: '2026-12-18', appVersion: 'x', configVersion: 'x' });
    const out = settle({
      save,
      mode: 'sleep',
      now: now - 120_000,
      dayKey: '2026-12-18',
      balance: bundle.balance,
      stage: bundle.stage,
      sleep: bundle.sleep,
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('rollback');
  });
});
