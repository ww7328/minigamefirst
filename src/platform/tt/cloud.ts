import type { CloudService } from '../interfaces';

export interface TtCloudOptions {
  apiBase: string;
  token: () => string | null;
  timeoutMs?: number;
}

/** 自建后端 7 端点客户端；无 apiBase 时全部安全降级（不阻塞单机） */
export class TtCloudService implements CloudService {
  private readonly apiBase: string;
  private readonly token: () => string | null;
  private readonly timeoutMs: number;

  constructor(opts: TtCloudOptions) {
    this.apiBase = opts.apiBase.replace(/\/+$/, '');
    this.token = opts.token;
    this.timeoutMs = opts.timeoutMs ?? 1500;
  }

  async serverTime(): Promise<number | null> {
    if (!this.apiBase) return null;
    try {
      const res = await this.request('GET', '/time');
      if (!res.ok) return null;
      const data = (await res.json()) as { now?: number };
      return typeof data.now === 'number' ? data.now : null;
    } catch {
      return null;
    }
  }

  async backupPut(json: string, updatedAt: number): Promise<boolean> {
    if (!this.apiBase) return false;
    try {
      const res = await this.request('PUT', '/save/backup', { json, updatedAt });
      return res.ok;
    } catch {
      return false;
    }
  }

  async backupGet(): Promise<{ json: string; updatedAt: number } | null> {
    if (!this.apiBase) return null;
    try {
      const res = await this.request('GET', '/save/backup');
      if (!res.ok) return null;
      return (await res.json()) as { json: string; updatedAt: number };
    } catch {
      return null;
    }
  }

  async deleteAccount(): Promise<boolean> {
    if (!this.apiBase) return false;
    try {
      const res = await this.request('DELETE', '/account');
      return res.ok;
    } catch {
      return false;
    }
  }

  async nameCheck(name: string): Promise<'pass' | 'block' | 'error'> {
    if (!this.apiBase) return 'error';
    try {
      const res = await this.request('POST', '/name/check', { name });
      if (!res.ok) return 'error';
      const data = (await res.json()) as { result?: string };
      return data.result === 'pass' ? 'pass' : data.result === 'block' ? 'block' : 'error';
    } catch {
      return 'error';
    }
  }

  async report(events: unknown[], crashes?: unknown[]): Promise<boolean> {
    if (!this.apiBase) return false;
    try {
      const res = await this.request('POST', '/report', { events, crashes: crashes ?? [] });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async request(method: string, path: string, body?: unknown): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const token = this.token();
    try {
      return await fetch(this.apiBase + path, {
        method,
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
