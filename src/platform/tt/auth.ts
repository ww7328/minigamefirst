import type { AuthService, StorageService } from '../interfaces';
import { getTT } from './tt';

const TOKEN_KEY = 'auth_token_v1';

export interface TtAuthOptions {
  storage: StorageService;
  apiBase: string;
}

/**
 * 登录只拿平台 code 换后端不透明 token；openid/session_key 永不出现在客户端。
 * M0 无后端时返回 NO_BACKEND，不阻塞离线玩法。
 */
export class TtAuthService implements AuthService {
  private cachedToken: string | null;
  private accountId: string | null = null;

  constructor(private readonly opts: TtAuthOptions) {
    this.cachedToken = opts.storage.get(TOKEN_KEY);
  }

  async login(force = false): Promise<{ ok: boolean; token?: string; accountId?: string; error?: string }> {
    if (this.cachedToken && !force) return { ok: true, token: this.cachedToken, accountId: this.accountId ?? undefined };
    if (!this.opts.apiBase) return { ok: false, error: 'NO_BACKEND' };
    const host = getTT();
    if (!host?.login) return { ok: false, error: 'NO_PLATFORM_LOGIN' };
    const code = await new Promise<string | null>((resolve) => {
      try {
        host.login({
          success: (res: { code?: string }) => resolve(res?.code ?? null),
          fail: () => resolve(null),
        });
      } catch {
        resolve(null);
      }
    });
    if (!code) return { ok: false, error: 'LOGIN_CANCELLED' };
    try {
      const res = await fetch(`${this.opts.apiBase.replace(/\/+$/, '')}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ platform: 'tt', code }),
      });
      if (!res.ok) return { ok: false, error: `HTTP_${res.status}` };
      const data = (await res.json()) as { token?: string; accountId?: string };
      if (!data.token) return { ok: false, error: 'NO_TOKEN' };
      this.cachedToken = data.token;
      this.accountId = data.accountId ?? null;
      this.opts.storage.set(TOKEN_KEY, data.token);
      return { ok: true, token: data.token, accountId: data.accountId };
    } catch {
      return { ok: false, error: 'NETWORK' };
    }
  }

  token(): string | null {
    return this.cachedToken;
  }

  clear(): void {
    this.cachedToken = null;
    this.accountId = null;
    this.opts.storage.remove(TOKEN_KEY);
  }
}
