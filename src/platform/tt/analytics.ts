import type { AnalyticsService, CloudService } from '../interfaces';
import { EVENTS, sanitizeEventName, sanitizeParams } from '../../domain/analytics/analyticsPolicy';
import { getTT } from './tt';

/**
 * 埋点（T-14）：缓冲 20 条或 10s 批量上报；参数统一走 analyticsPolicy 清洗
 * （事件名/键只允许 ASCII，中文值编码为 _码点），并补 platform 维度。
 * 崩溃：走 reportCrash，立刻入队并 flush，不等 10s。
 */
export class TtAnalyticsService implements AnalyticsService {
  private queue: Array<{ event: string; params: Record<string, string | number | boolean>; at: number }> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dropped = 0;
  private lastReport: { at: number; count: number; ok: boolean } | null = null;

  constructor(
    private readonly cloud: CloudService,
    private readonly clock: () => number = () => Date.now(),
  ) {}

  track(event: string, params: Record<string, string | number | boolean> = {}): void {
    const name = sanitizeEventName(event);
    if (!name) {
      this.dropped += 1;
      return;
    }
    const clean = { ...sanitizeParams(params), platform: 'tt' };
    this.queue.push({ event: name, params: clean, at: this.clock() });
    const host = getTT();
    if (host?.reportAnalytics) {
      try {
        host.reportAnalytics(name, clean);
      } catch {
        /* 失败静默：自建通道仍然保留 */
      }
    }
    if (this.queue.length >= 20) this.flush();
    else if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), 10_000);
    }
  }

  /** 崩溃上报：不等批量窗口，直接入队并发送 */
  reportCrash(message: string, extra: Record<string, string | number | boolean> = {}): void {
    this.track(EVENTS.crash, { message, ...extra });
    this.flush();
  }

  pending(): number {
    return this.queue.length;
  }

  stats(): Record<string, number> {
    return {
      pending: this.queue.length,
      dropped: this.dropped,
      lastCount: this.lastReport?.count ?? 0,
      lastOk: this.lastReport ? (this.lastReport.ok ? 1 : 0) : -1,
    };
  }

  lastReportInfo(): { at: number; count: number; ok: boolean } | null {
    return this.lastReport;
  }

  /** 注销：丢弃缓冲，不发送 */
  clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.queue = [];
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.queue.length === 0) return;
    const batch = this.queue.splice(0, this.queue.length);
    void this.cloud
      .report(batch)
      .then((ok) => {
        this.lastReport = { at: this.clock(), count: batch.length, ok };
        if (!ok) console.warn(`[analytics] code=REPORT_FAIL count=${batch.length}`);
      })
      .catch((err) => {
        this.lastReport = { at: this.clock(), count: batch.length, ok: false };
        console.warn(`[analytics] code=REPORT_ERROR count=${batch.length} msg=${String(err)}`);
      });
  }
}
