import type { PlatformBundle } from '../interfaces';

export const WX_NOT_IMPLEMENTED = 'WX_NOT_IMPLEMENTED';

/** 微信版首发只占位（架构 §4.1 规则 2）：不参与抖音构建 */
export function createWxPlatform(): PlatformBundle {
  throw new Error(WX_NOT_IMPLEMENTED);
}
