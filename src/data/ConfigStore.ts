import balance from '../configs/balance.json';
import stage from '../configs/stage.json';
import sleep from '../configs/sleep.json';
import book from '../configs/book.json';
import chore from '../configs/chore.json';
import item from '../configs/item.json';
import event from '../configs/event.json';
import dialog from '../configs/dialog.json';
import album from '../configs/album.json';
import outdoor from '../configs/outdoor.json';
import ad from '../configs/ad.json';
import text from '../configs/text.json';
import app from '../configs/app.json';
import platform from '../configs/platform.json';
import type { ConfigBundle, RawConfigBundle } from '../core/configTypes';
import type { PlatformId } from '../platform/interfaces';
import { validateConfigBundle } from './ConfigValidator';

export const bundledRawConfigs = {
  balance,
  stage,
  sleep,
  book,
  chore,
  item,
  event,
  dialog,
  album,
  outdoor,
  ad,
  text,
  app,
  platform,
} as unknown as RawConfigBundle;

export class ConfigValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`配置校验失败（${issues.length} 项）：\n- ${issues.join('\n- ')}`);
    this.name = 'ConfigValidationError';
  }
}

export interface ConfigLoadResult {
  bundle: ConfigBundle;
  warnings: string[];
  source: 'bundled';
}

/**
 * 启动加载包内 13 张表。校验失败即抛错（上层显示降级页并上报），
 * 不允许把半套配置带进玩法。
 */
export function loadBundledConfigs(target: PlatformId = 'tt'): ConfigLoadResult {
  const result = validateConfigBundle(bundledRawConfigs, target);
  if (!result.ok) throw new ConfigValidationError(result.errors);
  return { bundle: bundledRawConfigs, warnings: result.warnings, source: 'bundled' };
}

export function getPlacementConfig(bundle: ConfigBundle, id: string) {
  return bundle.ad.placements.find((p) => p.id === id);
}

export function getStageForNode(bundle: ConfigBundle, node: number) {
  return bundle.stage.stages.find((s) => node >= s.startNode && node <= s.endNode) ?? bundle.stage.stages[0];
}
