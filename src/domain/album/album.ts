import { nextRandom } from '../../core/Rng';
import type { AlbumConfig, AlbumRule, AlbumTemplate } from '../../core/configTypes';
import type { SaveAlbumPage, SaveV1 } from '../../data/SaveSchema';
import { evalConditions } from '../story/condEval';

/**
 * 相册（T-11）：规则来自 album.json（阶段/节点/条件/模板池），文案只存 textKey。
 * 页面生成是幂等的：同节点同模板不重复；导出时只把白名单字段交给平台层。
 */

export interface AlbumSyncInput {
  save: SaveV1;
  cfg: AlbumConfig;
  node: number;
  rngState: number;
}

export interface AlbumSyncResult {
  save: SaveV1;
  added: SaveAlbumPage[];
  rngState: number;
}

export function templateById(cfg: AlbumConfig, id: string): AlbumTemplate | null {
  return cfg.templates.find((t) => t.id === id) ?? null;
}

/** 匹配当前阶段 + 节点 + 条件的所有规则 */
export function matchingRules(cfg: AlbumConfig, save: SaveV1, node: number): AlbumRule[] {
  return cfg.rules.filter(
    (r) => r.stage === save.stage && r.node === node && evalConditions(save, r.cond).ok,
  );
}

export function syncAlbumPages(input: AlbumSyncInput): AlbumSyncResult {
  const { cfg, node } = input;
  const rules = matchingRules(cfg, input.save, node);
  if (rules.length === 0) return { save: input.save, added: [], rngState: input.rngState };

  const out = structuredClone(input.save);
  const added: SaveAlbumPage[] = [];
  let rngState = input.rngState;

  for (const rule of rules) {
    for (let i = 0; i < rule.count; i++) {
      const pool = rule.templatePool;
      if (pool.length === 0) continue;
      const step = nextRandom(rngState);
      rngState = step.state;
      const templateId = pool[Math.min(pool.length - 1, Math.floor(step.value * pool.length))] as string;
      const tpl = templateById(cfg, templateId);
      if (!tpl) continue;
      const id = `alb_${node}_${templateId}_${i}`;
      if (out.album.some((p) => p.id === id)) continue;
      out.album.push({ id, node, template: templateId, textKey: tpl.bodyKey });
      added.push({ id, node, template: templateId, textKey: tpl.bodyKey });
    }
  }
  return { save: out, added, rngState };
}

export interface AlbumEntry {
  page: SaveAlbumPage;
  template: AlbumTemplate;
}

export function albumEntries(save: SaveV1, cfg: AlbumConfig): AlbumEntry[] {
  return save.album
    .slice()
    .sort((a, b) => b.node - a.node)
    .map((page) => ({ page, template: templateById(cfg, page.template) }))
    .filter((e): e is AlbumEntry => e.template !== null);
}

/**
 * 导出载荷白名单（架构 §7.5 隐私）：只允许孩子称呼、节点、模板、渲染后的文案。
 * 明确不包含 token / openid / 设备信息 / 存档原文。
 */
export interface AlbumExportPayload {
  templateId: string;
  layout: string;
  node: number;
  title: string;
  body: string;
  footer: string;
  childName: string;
}

export function albumExportPayload(
  page: SaveAlbumPage,
  cfg: AlbumConfig,
  render: (key: string) => string,
  footer: string,
  childName: string,
): AlbumExportPayload | null {
  const tpl = templateById(cfg, page.template);
  if (!tpl) return null;
  return {
    templateId: tpl.id,
    layout: tpl.layout,
    node: page.node,
    title: render(tpl.titleKey),
    body: render(tpl.bodyKey),
    footer,
    childName,
  };
}
