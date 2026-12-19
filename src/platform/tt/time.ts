import { DAY_MS, dayKeyOf } from '../../core/TimeUtil';
import type { CloudService, StorageService, TimePort } from '../interfaces';

const CACHE_KEY = 'sys_time_v1';
const SEVEN_DAYS = 7 * DAY_MS;

export interface TtTimeOptions {
  storage: StorageService;
  cloud: CloudService;
  clock?: () => number;
  boundaryHour?: number;
  warn?: (msg: string) => void;
}

/**
 * 时间服务：dayKey 只调用 core/TimeUtil.dayKeyOf（C-16 唯一实现）。
 * offset 缓存只写 storage，不写存档；启动不阻塞。
 */
export class TtTimeService implements TimePort {
  private offset = 0;
  private readonly storage: StorageService;
  private readonly cloud: CloudService;
  private readonly clock: () => number;
  private readonly boundaryHour: number;
  private readonly warn: (msg: string) => void;

  constructor(opts: TtTimeOptions) {
    this.storage = opts.storage;
    this.cloud = opts.cloud;
    this.clock = opts.clock ?? (() => Date.now());
    this.boundaryHour = opts.boundaryHour ?? 6;
    this.warn = opts.warn ?? (() => undefined);
    const cached = Number(this.storage.get(CACHE_KEY) ?? 0);
    this.offset = Number.isFinite(cached) ? cached : 0;
  }

  now(): number {
    return this.clock() + this.offset;
  }

  dayKey(ts?: number): string {
    return dayKeyOf(ts ?? this.now(), this.boundaryHour);
  }

  async refreshOffset(): Promise<{ offset: number; source: 'cloud' | 'cache' | 'none' }> {
    const server = await this.cloud.serverTime().catch(() => null);
    if (server === null) {
      return { offset: this.offset, source: this.offset !== 0 ? 'cache' : 'none' };
    }
    const next = server - this.clock();
    if (Math.abs(next) > SEVEN_DAYS) {
      this.warn(`time_offset_anomaly: ${next}ms，已丢弃`);
      return { offset: this.offset, source: this.offset !== 0 ? 'cache' : 'none' };
    }
    this.offset = next;
    this.storage.set(CACHE_KEY, String(next));
    return { offset: next, source: 'cloud' };
  }

  /** 回拨保护：只有超过 60s 的回拨才算异常（架构 §6.2） */
  isRollback(now: number, lastSettleAt: number): boolean {
    return now < lastSettleAt - 60_000;
  }
}
