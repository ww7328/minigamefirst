/** 昵称内容安全（T-21 /name/check）。本地规则先兜底，正式接入平台内容安全接口时只换这一层。 */
const BANNED = ['傻', '蠢', '死', '屎', '尿', '操', '妈的', '滚', 'fuck', 'shit', 'bitch'];
const URL_RE = /(https?:\/\/|www\.|\.com|\.cn)/i;
const ALLOWED_RE = /^[\u4e00-\u9fa5a-zA-Z0-9·_\-\s]+$/;

export function checkName(raw) {
  if (typeof raw !== 'string') return { result: 'block', reason: 'TYPE' };
  const name = raw.trim().replace(/\s+/g, ' ');
  if (URL_RE.test(name)) return { result: 'block', reason: 'URL' };
  const chars = Array.from(name);
  if (chars.length < 1 || chars.length > 12) return { result: 'block', reason: 'LENGTH' };
  if (!ALLOWED_RE.test(name)) return { result: 'block', reason: 'CHARSET' };
  const lower = name.toLowerCase();
  if (BANNED.some((w) => lower.includes(w))) return { result: 'block', reason: 'BANNED_WORD' };
  return { result: 'pass', reason: 'OK' };
}
