/**
 * 平台 code → 平台 uid（jscode2session）。
 * 真实模式必须配置 TT_APPID / TT_APP_SECRET；本地联调用 TT_LOGIN_MOCK=1，生产环境强制拒绝 mock。
 */
const DEFAULT_URL = 'https://developer.toutiao.com/api/apps/v2/jscode2session';

export async function exchangeCode(opts) {
  const { platform, code } = opts;
  const env = opts.env ?? process.env;
  const fetchImpl = opts.fetchImpl ?? fetch;
  if (platform === 'wx') {
    return { ok: false, status: 501, code: 'PLATFORM_NOT_READY', message: '微信端首发不做，仅保留端口' };
  }
  if (platform !== 'tt') {
    return { ok: false, status: 400, code: 'UNSUPPORTED_PLATFORM', message: `未知平台：${String(platform)}` };
  }
  if (typeof code !== 'string' || code.length === 0 || code.length > 256) {
    return { ok: false, status: 400, code: 'INVALID_CODE', message: 'code 缺失或过长' };
  }

  if (env.TT_LOGIN_MOCK === '1') {
    if (env.NODE_ENV === 'production') {
      return { ok: false, status: 500, code: 'MOCK_FORBIDDEN', message: '生产环境禁止 TT_LOGIN_MOCK' };
    }
    return { ok: true, platformUid: `mock_${code}` };
  }

  const appid = env.TT_APPID;
  const secret = env.TT_APP_SECRET;
  if (!appid || !secret) {
    return { ok: false, status: 503, code: 'LOGIN_NOT_CONFIGURED', message: '服务端未配置 TT_APPID/TT_APP_SECRET' };
  }
  const url = env.TT_CODE2SESSION_URL || DEFAULT_URL;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appid, secret, code, anonymous_code: '' }),
      signal: AbortSignal.timeout(Number(env.TT_LOGIN_TIMEOUT_MS ?? 1500)),
    });
    if (!res.ok) {
      return { ok: false, status: 502, code: 'PLATFORM_HTTP', message: `jscode2session HTTP ${res.status}` };
    }
    const data = await res.json();
    if (data && data.err_no && data.err_no !== 0) {
      return { ok: false, status: 401, code: 'PLATFORM_REJECTED', message: String(data.err_tips ?? `err_no=${data.err_no}`) };
    }
    const uid = data?.data?.openid ?? data?.openid;
    if (!uid) return { ok: false, status: 502, code: 'NO_OPENID', message: '平台未返回 openid' };
    return { ok: true, platformUid: String(uid) };
  } catch (err) {
    return { ok: false, status: 504, code: 'PLATFORM_TIMEOUT', message: err instanceof Error ? err.message : String(err) };
  }
}
