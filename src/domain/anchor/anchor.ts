import type { SaveAnchor, SaveV1 } from '../../data/SaveSchema';

/**
 * 记忆锚点（T-10）：架构定义 9 类，MVP 只产出 5 类。
 * 规则：同 id 去重；上限 18 条；超出时按「优先级最低 → 最早」淘汰。
 * 锚点是长期记忆，不参与数值结算，只用于相册/回看。
 */

export const ANCHOR_CAP = 18;

export interface AnchorTypeDef {
  id: string;
  labelKey: string;
  priority: number;
  /** MVP 是否产出；false 的类型只保留配置位 */
  mvp: boolean;
}

export const ANCHOR_TYPES: AnchorTypeDef[] = [
  { id: 'first_night', labelKey: 'anchor.first_night', priority: 100, mvp: true },
  { id: 'first_word', labelKey: 'anchor.first_word', priority: 92, mvp: true },
  { id: 'first_step', labelKey: 'anchor.first_step', priority: 88, mvp: true },
  { id: 'first_smile', labelKey: 'anchor.first_smile', priority: 84, mvp: true },
  { id: 'first_book', labelKey: 'anchor.first_book', priority: 76, mvp: true },
  { id: 'first_share', labelKey: 'anchor.first_share', priority: 64, mvp: false },
  { id: 'first_school', labelKey: 'anchor.first_school', priority: 56, mvp: false },
  { id: 'first_friend', labelKey: 'anchor.first_friend', priority: 48, mvp: false },
  { id: 'first_dream', labelKey: 'anchor.first_dream', priority: 40, mvp: false },
];

const TYPE_MAP = new Map(ANCHOR_TYPES.map((t) => [t.id, t]));

export function anchorTypeDef(type: string): AnchorTypeDef | null {
  return TYPE_MAP.get(type) ?? null;
}

export function anchorLabelKey(type: string): string {
  return TYPE_MAP.get(type)?.labelKey ?? 'anchor.unknown';
}

export interface AddAnchorInput {
  id: string;
  type: string;
  value?: string;
  node: number;
}

export interface AddAnchorResult {
  save: SaveV1;
  added: boolean;
  evicted: string[];
  reason?: 'unknownType' | 'mvpOff' | 'duplicate';
}

function priorityOf(anchor: SaveAnchor): number {
  return TYPE_MAP.get(anchor.type)?.priority ?? 0;
}

/** 写锚点：纯函数，不修改入参 */
export function addAnchor(save: SaveV1, input: AddAnchorInput): AddAnchorResult {
  const def = TYPE_MAP.get(input.type);
  if (!def) return { save, added: false, evicted: [], reason: 'unknownType' };
  if (!def.mvp) return { save, added: false, evicted: [], reason: 'mvpOff' };
  if (save.anchors.some((a) => a.id === input.id)) {
    return { save, added: false, evicted: [], reason: 'duplicate' };
  }

  const out = structuredClone(save);
  out.anchors.push({
    id: input.id,
    type: input.type,
    value: input.value ?? '',
    node: input.node,
  });

  const evicted: string[] = [];
  while (out.anchors.length > ANCHOR_CAP) {
    let worst = 0;
    for (let i = 1; i < out.anchors.length; i++) {
      const a = out.anchors[i] as SaveAnchor;
      const b = out.anchors[worst] as SaveAnchor;
      const pa = priorityOf(a);
      const pb = priorityOf(b);
      if (pa < pb || (pa === pb && a.node < b.node)) worst = i;
    }
    const [removed] = out.anchors.splice(worst, 1);
    if (removed) evicted.push(removed.id);
  }

  return { save: out, added: true, evicted };
}

/** 相册/回看视图：按节点倒序，最多返回 n 条 */
export function anchorList(save: SaveV1, n = 6): SaveAnchor[] {
  return save.anchors
    .slice()
    .sort((a, b) => b.node - a.node)
    .slice(0, n);
}
