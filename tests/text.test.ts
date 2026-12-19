import { describe, expect, it } from 'vitest';
import { loadBundledConfigs } from '../src/data/ConfigStore';
import { renderText } from '../src/ui/TextRenderer';

const { bundle } = loadBundledConfigs('tt');
const params = { child: '小满', call: '妈妈', ta: '他', name: '满满', n: 3 };

function placeholderSet(value: string): string[] {
  return [...value.matchAll(/\{([^}]*)\}/g)].map((m) => m[1] as string).sort();
}

describe('文本渲染与性别对称（T-17）', () => {
  it('byGender 按性别选择，占位符替换', () => {
    expect(renderText(bundle.text, 'sleep.doneNote', params, 'boy')).toBe('晚安，儿子。');
    expect(renderText(bundle.text, 'sleep.doneNote', params, 'girl')).toBe('晚安，闺女。');
    expect(renderText(bundle.text, 'hud.day', { n: 7 }, 'boy')).toBe('第 7 天');
    expect(renderText(bundle.text, 'dialog.d_moon.l1', params, 'boy')).toContain('小满');
  });

  it('缺失文本键回退为键名，不抛错', () => {
    expect(renderText(bundle.text, 'not.exists', params, 'boy')).toBe('not.exists');
  });

  it('所有 byGender 条目必须同时提供男女版本且占位符一致', () => {
    const gendered = Object.entries(bundle.text.entries).filter(([, e]) => e.byGender);
    expect(gendered.length).toBeGreaterThan(0);
    for (const [key, entry] of gendered) {
      expect(entry.byGender?.boy, key).toBeTruthy();
      expect(entry.byGender?.girl, key).toBeTruthy();
      expect(placeholderSet(entry.byGender!.boy), key).toEqual(placeholderSet(entry.byGender!.girl));
    }
  });

  it('全部文本键在两种性别下都能完整渲染，不残留占位符', () => {
    for (const key of Object.keys(bundle.text.entries)) {
      for (const gender of ['boy', 'girl'] as const) {
        const out = renderText(bundle.text, key, params, gender);
        expect(out, `${key}/${gender}`).not.toMatch(/\{[a-zA-Z]+\}/);
      }
    }
  });
});
