/**
 * 表情差分状态映射（纯函数）：把玩法事件/判定映射到 12 个基础表情之一。
 * 真实 Spine 到位前，表现层用表情头像气泡呈现；映射规则本身不依赖渲染。
 */
export type ExpressionId =
  | 'smile'
  | 'laugh'
  | 'sad'
  | 'proud'
  | 'sleepy'
  | 'angry'
  | 'surprised'
  | 'cry'
  | 'guilty'
  | 'tired'
  | 'miss'
  | 'calm';

export const EXPRESSION_IDS: ExpressionId[] = [
  'smile',
  'laugh',
  'sad',
  'proud',
  'sleepy',
  'angry',
  'surprised',
  'cry',
  'guilty',
  'tired',
  'miss',
  'calm',
];

export type ExpressionCue =
  | 'idle'
  | 'tap'
  | 'pat'
  | 'patDeep'
  | 'dream'
  | 'interrupt'
  | 'correct'
  | 'wrong'
  | 'done'
  | 'sleep'
  | 'outdoor'
  | 'gift';

const CUE_TO_EXPRESSION: Record<ExpressionCue, ExpressionId> = {
  idle: 'calm',
  tap: 'smile',
  pat: 'laugh',
  patDeep: 'sleepy',
  dream: 'sleepy',
  interrupt: 'surprised',
  correct: 'proud',
  wrong: 'sad',
  done: 'smile',
  sleep: 'sleepy',
  outdoor: 'laugh',
  gift: 'miss',
};

/** 哄睡判定 → 表情；未知判定退回 calm，避免出现空白脸 */
export function expressionForVerdict(verdict: string | null | undefined): ExpressionId {
  switch (verdict) {
    case 'ok':
      return 'laugh';
    case 'tooFast':
      return 'surprised';
    case 'tooShort':
      return 'sad';
    case 'tooSlow':
      return 'tired';
    case 'notVertical':
    case 'tooSmall':
      return 'guilty';
    case 'outOfHitArea':
      return 'surprised';
    case 'interrupted':
      return 'surprised';
    case 'done':
      return 'smile';
    default:
      return 'calm';
  }
}

export function expressionFor(cue: ExpressionCue): ExpressionId {
  return CUE_TO_EXPRESSION[cue] ?? 'calm';
}
