/**
 * 埋点参数规约（T-14）：事件名与参数键只允许 ASCII；字符串值里的非 ASCII 字符
 * 统一编码成 `_<码点>`，保证上报到第三方与自建接口时不出现中文。
 */

const ASCII_EVENT = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const ASCII_KEY = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

/** 中文等非 ASCII 字符 → `_4e2d`；其余控制字符 → `_` */
export function asciiToken(input: string, max = 64): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0;
    if (code > 0x20 && code < 0x7f) out += ch;
    else out += `_${code.toString(16)}`;
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

export function sanitizeEventName(raw: string): string | null {
  const name = String(raw ?? '').trim();
  if (!ASCII_EVENT.test(name)) return null;
  return name;
}

export function sanitizeParams(
  params: Record<string, string | number | boolean> | undefined,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!params) return out;
  for (const [key, value] of Object.entries(params)) {
    if (!ASCII_KEY.test(key)) continue;
    if (typeof value === 'number') {
      if (Number.isFinite(value)) out[key] = value;
      continue;
    }
    if (typeof value === 'boolean') {
      out[key] = value;
      continue;
    }
    if (typeof value === 'string') out[key] = asciiToken(value);
  }
  return out;
}

/** 常用事件名：集中在这里，避免调用侧拼错（参数值仍由调用方传） */
export const EVENTS = {
  appStart: 'app_start',
  privacyConsent: 'privacy_consent',
  nodeEnter: 'node_enter',
  bookStart: 'book_start',
  bookExplain: 'book_explain',
  bookFinish: 'book_finish',
  choreDispatch: 'chore_dispatch',
  choreClaim: 'chore_claim',
  shopBuy: 'shop_buy',
  albumExport: 'album_export',
  anchorAdd: 'anchor_add',
  adAttempt: 'ad_attempt',
  adClose: 'ad_close',
  adReward: 'ad_reward',
  adBlocked: 'ad_blocked',
  accountDelete: 'account_delete',
  crash: 'crash',
} as const;
