// @ts-ignore server 侧是 .mjs，无 TS 声明；这里做真实进程内联调
import { createGameServer } from '../server/src/server.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TtCloudService } from '../src/platform/tt/cloud';

let app: { listen: (p: number, h: string) => Promise<{ port: number }>; close: () => Promise<void> };
let apiBase = '';
let token = '';

beforeAll(async () => {
  app = createGameServer({
    dbPath: ':memory:',
    secret: 'vitest-secret-0123456789',
    env: { TT_LOGIN_MOCK: '1' },
    rateLimits: { login: { windowMs: 60_000, max: 1000 } },
    log: () => undefined,
  });
  const addr = await app.listen(0, '127.0.0.1');
  apiBase = `http://127.0.0.1:${addr.port}`;
  const res = await fetch(`${apiBase}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ platform: 'tt', code: 'vitest' }),
  });
  token = ((await res.json()) as { token: string }).token;
});

afterAll(async () => {
  await app.close();
});

describe('客户端 CloudService ↔ 自建后端（T-21 联调）', () => {
  it('取时 / 备份 / 恢复 / 昵称 / 上报 / 注销 全链路走真实 HTTP', async () => {
    const cloud = new TtCloudService({ apiBase, token: () => token });

    const now = await cloud.serverTime();
    expect(now).not.toBeNull();
    expect(Math.abs((now as number) - Date.now())).toBeLessThan(5000);

    const raw = JSON.stringify({ v: 2, updatedAt: 123, node: 3 });
    expect(await cloud.backupPut(raw, 123)).toBe(true);
    const got = await cloud.backupGet();
    expect(got).toEqual({ json: raw, updatedAt: 123, schemaVersion: 2 });

    expect(await cloud.nameCheck('小满')).toBe('pass');
    expect(await cloud.nameCheck('小傻')).toBe('block');
    expect(await cloud.report([{ event: 'app_start', params: { platform: 'tt' } }], [])).toBe(true);

    expect(await cloud.deleteAccount()).toBe(true);
    expect(await cloud.backupGet()).toBeNull();
    expect(await cloud.report([], [])).toBe(false);
  });

  it('无 apiBase / 无 token 时全部安全降级，不阻塞单机', async () => {
    const offline = new TtCloudService({ apiBase: '', token: () => null });
    expect(await offline.serverTime()).toBeNull();
    expect(await offline.backupPut('{}', 1)).toBe(false);
    expect(await offline.backupGet()).toBeNull();
    expect(await offline.nameCheck('小满')).toBe('error');
    expect(await offline.report([])).toBe(false);
    expect(await offline.deleteAccount()).toBe(false);
  });
});
