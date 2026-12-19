/**
 * 不透明 token：HMAC-SHA256 签名 + 服务端只存哈希（架构 §7.2 / T-21）。
 * 客户端永不接触 openid；token 里只有 accountId 与时间戳。
 */
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const DEFAULT_TTL_MS = 30 * 24 * 3600 * 1000;

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export class TokenService {
  /**
   * @param {{ secret: string, store: import('./store.mjs').Store, ttlMs?: number, now?: () => number }} opts
   */
  constructor(opts) {
    if (!opts.secret || opts.secret.length < 16) throw new Error('TOKEN_SECRET 至少 16 字符');
    this.secret = opts.secret;
    this.store = opts.store;
    this.ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
    this.now = opts.now ?? (() => Date.now());
  }

  issue(accountId, now = this.now()) {
    const payload = Buffer.from(JSON.stringify({ aid: accountId, iat: now, exp: now + this.ttlMs })).toString('base64url');
    const sig = createHmac('sha256', this.secret).update(payload).digest('base64url');
    const token = `${payload}.${sig}`;
    this.store.saveToken(hashToken(token), accountId, now, now + this.ttlMs);
    return { token, expiresAt: now + this.ttlMs };
  }

  /** @returns {{ accountId: string, expiresAt: number } | null} */
  verify(token, now = this.now()) {
    if (typeof token !== 'string' || token.length > 2048) return null;
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const payload = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expect = createHmac('sha256', this.secret).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expect);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    let body;
    try {
      body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
    if (!body || typeof body.aid !== 'string' || typeof body.exp !== 'number') return null;
    if (body.exp <= now) return null;
    const row = this.store.getToken(hashToken(token));
    if (!row || row.revoked === 1) return null;
    return { accountId: body.aid, expiresAt: body.exp };
  }
}
