import type { AnalyticsService, CloudService } from '../interfaces';
import { getTT } from './tt';

/** 埋点：缓冲 20 条或 10s 批量上报；参数禁止中文（调用侧保证） */
export class TtAnalyticsService implements AnalyticsService {
  private queue: Array<{ event: string; params: Record<string, string | number | boolean>; at: number }> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly cloud: CloudService,
    private readonly clock: () => number = () => Date.now(),
  ) {}

  track(event: string, params: Record<string, string | number | boolean> = {}): void {
    this.queue.push({ event, params: { ...params, platform: 'tt' }, at: this.clock() });
    const host = getTT();
    if (host?.reportAnalytics && !/[^\x00-\x7F]/.test(event)) {
      try {
        host.reportAnalytics(event, params);
      } catch {
        /* 失败静默 */
      }
    }
    if (this.queue.length >= 20) this.flush();
    else if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), 10_000);
    }
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.queue.length === 0) return;
    const batch = this.queue.splice(0, this.queue.length);
    void this.cloud.report(batch);
  }
}
