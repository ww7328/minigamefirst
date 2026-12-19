import type { AdPlacementId, AdPolicy, AdService } from '../interfaces';
import { getTT } from './tt';

const ERROR_COOLDOWN_MS = 10 * 60 * 1000;

export interface TtAdOptions {
  policy: AdPolicy;
  adUnitId: string | undefined;
  clock?: () => number;
}

type AdResult = { status: 'rewarded' | 'closed' | 'error'; code?: number };

/**
 * 抖音激励视频单实例适配（架构 §9.1）：
 * - 同一 adUnitId 只创建一次；onClose/onError 只在创建时注册一次
 * - 只有 res.isEnded === true 才算完播
 * - 浏览器预览用 600ms 的模拟广告，便于验证门禁与发奖顺序
 */
export class TtAdService implements AdService {
  private ad: any = null;
  private created = false;
  private state: 'ready' | 'loading' | 'error' | 'unsupported' = 'loading';
  private pending: ((r: AdResult) => void) | null = null;
  private readonly hideUntilMap = new Map<string, number>();
  private readonly clock: () => number;
  private demoOutcome: 'rewarded' | 'closed' | 'error' = 'rewarded';

  constructor(private readonly opts: TtAdOptions) {
    this.clock = opts.clock ?? (() => Date.now());
  }

  policy(): AdPolicy {
    return this.opts.policy;
  }

  preload(ids: AdPlacementId[] = ['energy']): void {
    if (this.opts.policy !== 'strict') return;
    if (!ids.includes('energy')) return;
    this.ensureInstance();
    if (this.ad?.load) {
      this.state = 'loading';
      Promise.resolve(this.ad.load()).catch(() => {
        this.state = 'error';
      });
    }
  }

  availability(id: AdPlacementId): 'ready' | 'loading' | 'error' | 'unsupported' {
    if (this.hideUntilMap.get(id) && this.clock() < (this.hideUntilMap.get(id) ?? 0)) return 'error';
    if (id !== 'energy') return 'unsupported';
    return this.state;
  }

  async show(id: AdPlacementId): Promise<AdResult> {
    if (id !== 'energy') return { status: 'error', code: 1001 };
    if (!getTT()) {
      // 浏览器预览：模拟激励视频
      await new Promise((r) => setTimeout(r, 600));
      const out = this.demoOutcome;
      if (out === 'error') return { status: 'error', code: 1004 };
      return { status: out };
    }
    this.ensureInstance();
    if (!this.ad) return { status: 'error', code: 1002 };
    if (this.pending) return { status: 'error', code: 1003 };

    return new Promise<AdResult>((resolve) => {
      this.pending = resolve;
      const settle = (r: AdResult) => {
        if (!this.pending) return;
        const fn = this.pending;
        this.pending = null;
        fn(r);
      };
      this.pending = resolve;
      const timeout = setTimeout(() => settle({ status: 'closed' }), 20_000);
      const clear = (r: AdResult) => {
        clearTimeout(timeout);
        settle(r);
      };
      // 用外部注册一次的回调转发到本次 pending，避免每次 show 重复注册
      this.currentSettle = clear;
      Promise.resolve(this.ad.show()).catch(() => {
        Promise.resolve(this.ad.load())
          .then(() => this.ad.show())
          .catch((err: { errCode?: number }) => clear({ status: 'error', code: err?.errCode }));
      });
    });
  }

  hideUntil(id: AdPlacementId): number {
    return this.hideUntilMap.get(id) ?? 0;
  }

  /** 预览调试：切换模拟结果，用于验收“未看完不发奖” */
  setDemoOutcome(outcome: 'rewarded' | 'closed' | 'error'): void {
    this.demoOutcome = outcome;
  }

  private currentSettle: ((r: AdResult) => void) | null = null;

  private ensureInstance(): void {
    if (this.created) return;
    this.created = true;
    const host = getTT();
    const unit = this.opts.adUnitId;
    if (!host || !host.createRewardedVideoAd || !unit) {
      // 真机缺 adUnitId 属配置错误；浏览器预览用 ready 以便走门禁演示
      this.state = host ? 'unsupported' : 'ready';
      return;
    }
    try {
      const ad = host.createRewardedVideoAd({ adUnitId: unit });
      this.ad = ad;
      this.state = 'loading';
      ad.onLoad(() => {
        this.state = 'ready';
      });
      ad.onError((err: { errCode?: number }) => {
        this.state = 'error';
        this.hideUntilMap.set('energy', this.clock() + ERROR_COOLDOWN_MS);
        this.currentSettle?.({ status: 'error', code: err?.errCode });
      });
      ad.onClose((res: { isEnded?: boolean }) => {
        // 必须 === true；isEnded 缺失按未完播处理
        const status = res?.isEnded === true ? 'rewarded' : 'closed';
        if (status === 'rewarded') this.state = 'ready';
        this.currentSettle?.({ status });
      });
    } catch {
      this.state = 'error';
    }
  }
}
