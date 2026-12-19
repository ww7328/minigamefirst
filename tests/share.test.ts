import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPRESSION_IDS,
  expressionFor,
  expressionForVerdict,
  type ExpressionCue,
} from '../src/domain/expression/expression';
import { EMOJI_STICKERS, findEmoji } from '../src/ui/share/emojiSet';
import { EMOJI_FILES } from '../src/platform/tt/album';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = JSON.parse(readFileSync(path.join(ROOT, 'src/configs/text.json'), 'utf8')) as {
  entries: Record<string, { zh: string }>;
};

describe('表情差分映射', () => {
  it('12 个表情 ID 唯一且都有映射入口', () => {
    expect(new Set(EXPRESSION_IDS).size).toBe(12);
    const cues: ExpressionCue[] = [
      'idle',
      'tap',
      'pat',
      'patDeep',
      'dream',
      'interrupt',
      'correct',
      'wrong',
      'done',
      'sleep',
      'outdoor',
      'gift',
    ];
    for (const cue of cues) expect(EXPRESSION_IDS).toContain(expressionFor(cue));
  });

  it('哄睡判定映射固定且未知判定不空白', () => {
    expect(expressionForVerdict('ok')).toBe('laugh');
    expect(expressionForVerdict('tooFast')).toBe('surprised');
    expect(expressionForVerdict('tooShort')).toBe('sad');
    expect(expressionForVerdict('tooSlow')).toBe('tired');
    expect(expressionForVerdict('tooSmall')).toBe('guilty');
    expect(expressionForVerdict('done')).toBe('smile');
    expect(EXPRESSION_IDS).toContain(expressionForVerdict('not-a-verdict'));
    expect(EXPRESSION_IDS).toContain(expressionForVerdict(null));
  });
});

describe('表情包 9 件套', () => {
  it('数量 9、ID 唯一、文案键存在', () => {
    expect(EMOJI_STICKERS).toHaveLength(9);
    expect(new Set(EMOJI_STICKERS.map((e) => e.id)).size).toBe(9);
    for (const item of EMOJI_STICKERS) {
      expect(text.entries[item.textKey]?.zh, `缺少文案 ${item.textKey}`).toBeTruthy();
      expect(EMOJI_FILES[item.id], `平台侧缺少 ${item.id}`).toBe(item.file);
    }
    expect(findEmoji('beg')?.file).toContain('emoji-beg.png');
    expect(findEmoji('nope')).toBeNull();
  });
});
