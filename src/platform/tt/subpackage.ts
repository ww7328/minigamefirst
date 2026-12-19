import { getTT } from './tt';

const loaded = new Set<string>();
const pending = new Map<string, Promise<boolean>>();

export type SubpackageCode = 'LOAD_OK' | 'LOAD_FAIL' | 'API_MISSING' | 'EMPTY_NAME';

export interface SubpackageRecord {
  name: string;
  ok: boolean;
  code: SubpackageCode;
  ms: number;
  at: number;
}

/** 分包加载账本：真机验收探针读取首次下载耗时与失败码 */
const records = new Map<string, SubpackageRecord>();

export function subpackageSnapshot(): Record<string, SubpackageRecord> {
  const out: Record<string, SubpackageRecord> = {};
  for (const [name, rec] of records) out[name] = rec;
  return out;
}

function record(name: string, ok: boolean, code: SubpackageCode, startedAt: number): void {
  const rec: SubpackageRecord = { name, ok, code, ms: Date.now() - startedAt, at: Date.now() };
  records.set(name, rec);
  const line = `[subpackage] name=${name} code=${code} ms=${rec.ms}`;
  if (ok) console.info(line);
  else console.warn(line);
}

/**
 * 分包加载端口（T-23）：
 * 抖音需要 tt.loadSubpackage 后才能读分包内图片；H5 预览没有该 API，直接视为可用。
 * 失败返回 false，由 ArtService 记录并保留占位表现，不静默假装资源已就绪。
 */
export function loadSubpackage(name: string): Promise<boolean> {
  if (!name) {
    record('', false, 'EMPTY_NAME', Date.now());
    return Promise.resolve(false);
  }
  if (loaded.has(name)) return Promise.resolve(true);
  const inflight = pending.get(name);
  if (inflight) return inflight;

  const host = getTT();
  const api = host?.loadSubpackage;
  if (typeof api !== 'function') {
    loaded.add(name);
    record(name, true, 'API_MISSING', Date.now());
    return Promise.resolve(true);
  }

  const startedAt = Date.now();
  const task = new Promise<boolean>((resolve) => {
    try {
      api.call(host, {
        name,
        success: () => {
          loaded.add(name);
          pending.delete(name);
          record(name, true, 'LOAD_OK', startedAt);
          resolve(true);
        },
        fail: (err: unknown) => {
          pending.delete(name);
          const msg = (err as { errMsg?: string })?.errMsg ?? '';
          record(name, false, 'LOAD_FAIL', startedAt);
          console.warn(`[subpackage] ${name} 下载失败：${msg || 'unknown'}`);
          resolve(false);
        },
      });
    } catch (err) {
      pending.delete(name);
      record(name, false, 'LOAD_FAIL', startedAt);
      console.warn(`[subpackage] ${name} 调用异常：${String(err)}`);
      resolve(false);
    }
  });
  pending.set(name, task);
  return task;
}

/** 测试/门禁用：清空缓存（不触碰宿主） */
export function resetSubpackageCache(): void {
  loaded.clear();
  pending.clear();
  records.clear();
}
