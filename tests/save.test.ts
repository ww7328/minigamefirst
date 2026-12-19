import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { BACKUP_KEY, SAVE_KEY, SaveService, decodeEnvelope, encodeEnvelope } from '../src/data/SaveService';
import { createNewSave, normalizeSave } from '../src/data/SaveSchema';
import { runMigrations } from '../src/data/migrations';
import { MemoryStorage } from './helpers';

const { bundle } = loadBundledConfigs('tt');
const NOW = new Date(2026, 11, 18, 21).getTime();

function makeService(storage = new MemoryStorage()) {
  return new SaveService({
    storage,
    vitality: bundle.balance.vitality,
    createNew: () =>
      createNewSave({ now: NOW, dayKey: '2026-12-18', appVersion: '0.1.0', configVersion: 'test' }),
    now: () => NOW,
    warn: () => undefined,
  });
}

describe('存档服务（单键 / hash / 回读 / 迁移）', () => {
  it('写入后回读一致；连续 10 次杀进程重进无差异', () => {
    const storage = new MemoryStorage();
    const svc = makeService(storage);
    const save = svc.load().save;
    save.stats.knowledge = 123;
    save.wallet.coin = 88;
    const w = svc.save(save, 'manual');
    expect(w.ok).toBe(true);
    expect(w.bytes).toBeGreaterThan(0);

    const first = JSON.stringify(svc.load().save);
    for (let i = 0; i < 10; i++) {
      const again = makeService(storage).load();
      expect(again.source).toBe('local');
      expect(JSON.stringify(again.save)).toBe(first);
    }
  });

  it('篡改字节触发 hash 校验失败，回退 backup', () => {
    const storage = new MemoryStorage();
    const svc = makeService(storage);
    const save = svc.load().save;
    save.stats.bond = 42;
    svc.save(save, 'settle');
    storage.set(BACKUP_KEY, storage.get(SAVE_KEY)!);

    const raw = JSON.parse(storage.get(SAVE_KEY)!) as { h: string; b: string };
    raw.b = raw.b.replace('42', '9999');
    storage.set(SAVE_KEY, JSON.stringify(raw));

    const loaded = svc.load();
    expect(loaded.source).toBe('backup');
    expect(loaded.save.stats.bond).toBe(42);
  });

  it('主档与 backup 都损坏时新建存档，不崩溃', () => {
    const storage = new MemoryStorage();
    storage.set(SAVE_KEY, 'not-json');
    storage.set(BACKUP_KEY, '{"h":"deadbeef","b":"{}"}');
    const loaded = makeService(storage).load();
    expect(loaded.source).toBe('new');
    expect(loaded.save.node).toBe(1);
  });

  it('envelope 编解码与 hash 稳定', () => {
    const save = createNewSave({ now: NOW, dayKey: '2026-12-18', appVersion: 'a', configVersion: 'c' });
    const a = encodeEnvelope(save);
    const b = encodeEnvelope(save);
    expect(a.hash).toBe(b.hash);
    expect(decodeEnvelope(a.payload)?.node).toBe(1);
    expect(decodeEnvelope('{"h":"x","b":"{}"}')).toBeNull();
  });

  it('v1 → v2 迁移幂等、可重入（旧档可进入）', () => {
    const save = createNewSave({ now: NOW, dayKey: '2026-12-18', appVersion: 'a', configVersion: 'c' });
    save.meta.sleepStreak = 5;
    const raw = { ...save, v: 1 } as unknown as Record<string, unknown> & { v: number };
    delete (raw.meta as Record<string, unknown>).streakBest;
    const once = runMigrations(raw, 1, 2);
    const twice = runMigrations(once, 1, 2);
    expect(once.v).toBe(2);
    expect((once.meta as Record<string, unknown>).streakBest).toBe(5);
    expect(JSON.stringify(twice)).toBe(JSON.stringify(once));
  });

  it('normalizeSave 兜底非法 vitality / mood / energy', () => {
    const save = createNewSave({ now: NOW, dayKey: '2026-12-18', appVersion: 'a', configVersion: 'c' });
    save.stats.vitality = Number.NaN;
    save.stats.mood = 140;
    save.energy.value = -10;
    const n = normalizeSave(save, bundle.balance.vitality);
    expect(n.stats.vitality).toBe(0);
    expect(n.stats.mood).toBe(100);
    expect(n.energy.value).toBe(0);
  });
});
