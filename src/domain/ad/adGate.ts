import type { AdPolicy, PlatformId } from '../../platform/interfaces';

export type AdGateReason = 'policy' | 'silent' | 'node' | 'cap' | 'error' | 'offline' | 'unsupported';

/** 由 ad.json 中的 placement 与运行时状态合并而来（纯函数入参） */
export interface AdGateContext {
  platform: PlatformId;
  policy: AdPolicy;
  enabled: boolean;
  silentMoment: boolean;
  silentBlock: boolean;
  node: number;
  minNode: number;
  dailyCap: number;
  adTotal: number;
  adById: Record<string, number>;
  globalDailyCap: number;
  network: 'online' | 'offline';
  availability: 'ready' | 'loading' | 'error' | 'unsupported';
  hideUntil: number;
  now: number;
}

export interface AdGateResult {
  visible: boolean;
  reason?: AdGateReason;
}

/**
 * 广告门禁（架构 §9.2）：短路顺序固定，返回 visible:false 时入口根本不渲染。
 * 全局 adTotal < 6 是代码防线，strict 下单位日限 2 实际不可达。
 */
export function adGate(_id: string, ctx: AdGateContext): AdGateResult {
  if (ctx.policy !== 'strict' || !ctx.enabled) return { visible: false, reason: 'policy' };
  if (ctx.silentMoment && ctx.silentBlock) return { visible: false, reason: 'silent' };
  if (ctx.network === 'offline') return { visible: false, reason: 'offline' };
  if (ctx.availability === 'unsupported') return { visible: false, reason: 'unsupported' };
  if (ctx.availability === 'error') return { visible: false, reason: 'error' };
  if (ctx.hideUntil > ctx.now) return { visible: false, reason: 'error' };
  if (ctx.node < ctx.minNode) return { visible: false, reason: 'node' };
  if ((ctx.adById[_id] ?? 0) >= ctx.dailyCap) return { visible: false, reason: 'cap' };
  if (ctx.adTotal >= ctx.globalDailyCap) return { visible: false, reason: 'cap' };
  return { visible: true };
}
