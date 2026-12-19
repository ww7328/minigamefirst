import type { ExpressionId } from '../../domain/expression/expression';

/**
 * 表情包 9 件套（emoji 分包）：与 12 基础表情共用同一套脸，
 * 这里只维护「导出用的夸张表情」清单与文案 key。
 */
export interface EmojiSticker {
  id: string;
  textKey: string;
  expression: ExpressionId;
  file: string;
}

export const EMOJI_STICKERS: EmojiSticker[] = [
  { id: 'smug', textKey: 'emoji.smug', expression: 'proud', file: 'subpackages/emoji/art/emoji-smug.png' },
  { id: 'guilty', textKey: 'emoji.guilty', expression: 'guilty', file: 'subpackages/emoji/art/emoji-guilty.png' },
  { id: 'fake-sleep', textKey: 'emoji.fakeSleep', expression: 'sleepy', file: 'subpackages/emoji/art/emoji-fake-sleep.png' },
  { id: 'breakdown', textKey: 'emoji.breakdown', expression: 'cry', file: 'subpackages/emoji/art/emoji-breakdown.png' },
  { id: 'stubborn', textKey: 'emoji.stubborn', expression: 'angry', file: 'subpackages/emoji/art/emoji-stubborn.png' },
  { id: 'sneaky-eat', textKey: 'emoji.sneakyEat', expression: 'proud', file: 'subpackages/emoji/art/emoji-sneaky-eat.png' },
  { id: 'perfunctory', textKey: 'emoji.perfunctory', expression: 'tired', file: 'subpackages/emoji/art/emoji-perfunctory.png' },
  { id: 'confused', textKey: 'emoji.confused', expression: 'surprised', file: 'subpackages/emoji/art/emoji-confused.png' },
  { id: 'beg', textKey: 'emoji.beg', expression: 'miss', file: 'subpackages/emoji/art/emoji-beg.png' },
];

export function findEmoji(id: string): EmojiSticker | null {
  return EMOJI_STICKERS.find((e) => e.id === id) ?? null;
}
