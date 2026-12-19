/**
 * 抖音宿主访问点：全工程唯一读取全局 tt 的文件（架构 §4.1 规则 2）。
 * 其余 platform/tt/*.ts 只通过 getTT() 间接访问。
 */
export type AnyTT = Record<string, any>;

const scope = globalThis as unknown as { tt?: AnyTT; wx?: AnyTT };

export function getTT(): AnyTT | null {
  return typeof scope.tt === 'object' && scope.tt !== null ? scope.tt : null;
}

export function hasTT(): boolean {
  return getTT() !== null;
}

/** 浏览器预览的宿主壳：localStorage 不可用时退化为内存 Map */
const memory = new Map<string, string>();

export function webStorageGet(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
  } catch {
    /* 隐私模式/配额异常 */
  }
  return memory.get(key) ?? null;
}

export function webStorageSet(key: string, value: string): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
      return true;
    }
  } catch {
    /* fallthrough */
  }
  memory.set(key, value);
  return true;
}

export function webStorageRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
  memory.delete(key);
}
