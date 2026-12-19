/** 时间工具：dayKey 的唯一实现（架构 §6.2 / C-16） */

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/**
 * 日界：本地 06:00。中国无夏令时，直接用本地日期，不引入时区库。
 * dayKey(ts) = 本地日期(ts - 6h)
 */
export function dayKeyOf(ts: number, boundaryHour = 6): string {
  const d = new Date(ts - boundaryHour * HOUR_MS);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 把 dayKey 转成可比较的“天序号”（按 UTC 解析，避免受本地时区二次偏移） */
export function dayIndexOf(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return Number.NaN;
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** b - a，单位天；任一非法返回 NaN */
export function dayDiff(a: string, b: string): number {
  return dayIndexOf(b) - dayIndexOf(a);
}

/** 在 dayKey 上加减天数 */
export function shiftDayKey(dayKey: string, delta: number): string {
  const idx = dayIndexOf(dayKey);
  if (Number.isNaN(idx)) return dayKey;
  const d = new Date((idx + delta) * DAY_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 某个 dayKey 当天（本地）指定小时的毫秒时间戳，用于 Buff 到期 */
export function hourOfDayKey(dayKey: string, hour: number): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0, 0).getTime();
}

/** 把毫秒格式化成日志用 hh:mm:ss.SSS */
export function hms(ts: number): string {
  const d = new Date(ts);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}
