import { getTT } from './tt';

const loaded = new Set<string>();
const pending = new Map<string, Promise<boolean>>();

/**
 * 分包加载端口（T-23）：
 * 抖音需要 tt.loadSubpackage 后才能读分包内图片；H5 预览没有该 API，直接视为可用。
 * 失败返回 false，由 ArtService 记录并保留占位表现，不静默假装资源已就绪。
 */
export function loadSubpackage(name: string): Promise<boolean> {
  if (!name) return Promise.resolve(false);
  if (loaded.has(name)) return Promise.resolve(true);
  const inflight = pending.get(name);
  if (inflight) return inflight;

  const host = getTT();
  const api = host?.loadSubpackage;
  if (typeof api !== 'function') {
    loaded.add(name);
    return Promise.resolve(true);
  }

  const task = new Promise<boolean>((resolve) => {
    try {
      api.call(host, {
        name,
        success: () => {
          loaded.add(name);
          pending.delete(name);
          resolve(true);
        },
        fail: () => {
          pending.delete(name);
          resolve(false);
        },
      });
    } catch {
      pending.delete(name);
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
}
