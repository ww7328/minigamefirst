import type { Gender } from '../platform/interfaces';
import type { TextConfig } from '../core/configTypes';

export interface TextParams {
  child?: string;
  call?: string;
  ta?: string;
  name?: string;
  n?: number | string;
}

const GENDER_FIELDS = ['boy', 'girl'] as const;

/**
 * 文本渲染：优先按性别取 byGender，再替换占位符白名单。
 * 占位符只允许 {child}{call}{ta}{name}{n}（配置校验器同样拦截非法占位符）。
 */
export function renderText(
  text: TextConfig,
  key: string,
  params: TextParams = {},
  gender: Gender = 'boy',
): string {
  const entry = text.entries[key];
  if (!entry) return key;
  let raw = entry.zh;
  if (entry.byGender && GENDER_FIELDS.includes(gender)) raw = entry.byGender[gender];
  return raw.replace(/\{([a-zA-Z]+)\}/g, (whole, name: string) => {
    const v = params[name as keyof TextParams];
    return v === undefined ? whole : String(v);
  });
}
