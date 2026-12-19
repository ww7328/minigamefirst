/** 固定窗口限流（单实例内存实现；多实例部署时换成 Redis 计数，接口不变） */
export class RateLimiter {
  /**
   * @param {{ windowMs: number, max: number, now?: () => number }} opts
   */
  constructor(opts) {
    this.windowMs = opts.windowMs;
    this.max = opts.max;
    this.now = opts.now ?? (() => Date.now());
    this.buckets = new Map();
    this.lastSweep = this.now();
  }

  /** @returns {{ ok: boolean, remaining: number, retryAfterSec: number }} */
  take(key) {
    const now = this.now();
    if (now - this.lastSweep > this.windowMs * 4) {
      for (const [k, b] of this.buckets) if (now >= b.resetAt) this.buckets.delete(k);
      this.lastSweep = now;
    }
    const bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { ok: true, remaining: this.max - 1, retryAfterSec: 0 };
    }
    if (bucket.count >= this.max) {
      return { ok: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
    }
    bucket.count += 1;
    return { ok: true, remaining: this.max - bucket.count, retryAfterSec: 0 };
  }
}
