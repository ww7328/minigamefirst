/**
 * 后端集成测试（T-21 验收）：7 端点 + token + 注销 + 限流 + 100 并发不 5xx。
 * 运行：node --test server/test
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createGameServer } from '../src/server.mjs';
import { checkName } from '../src/nameCheck.mjs';
import { sanitizeReport } from '../src/report.mjs';

let app;
let base;

before(async () => {
  app = createGameServer({
    dbPath: ':memory:',
    secret: 'test-secret-0123456789abcdef',
    env: { TT_LOGIN_MOCK: '1' },
    // 功能用例不受登录限流干扰；限流单独起实例验证
    rateLimits: { login: { windowMs: 60_000, max: 1000 } },
    log: () => undefined,
  });
  const addr = await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await app.close();
});

const post = (path, body, token) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

async function login(code = 'code-a') {
  const res = await post('/auth/login', { platform: 'tt', code });
  assert.equal(res.status, 200);
  return res.json();
}

const SAVE = JSON.stringify({ v: 2, updatedAt: 1000, node: 1, stats: { bond: 3 } });

describe('自建后端 7 端点', () => {
  it('登录 → 取时 → 备份 → 恢复 → 校验昵称 → 上报 → 注销', async () => {
    const auth = await login('flow-1');
    assert.match(auth.token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    assert.ok(auth.accountId);
    assert.ok(auth.expiresAt > Date.now());

    const time = await fetch(base + '/time');
    assert.equal(time.status, 200);
    const t = await time.json();
    assert.ok(Math.abs(t.now - Date.now()) < 5000);

    const put = await fetch(base + '/save/backup', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ json: SAVE, updatedAt: 1000 }),
    });
    assert.equal(put.status, 200);
    const putBody = await put.json();
    assert.equal(putBody.bytes, Buffer.byteLength(SAVE));

    const get = await fetch(base + '/save/backup', { headers: { authorization: `Bearer ${auth.token}` } });
    assert.equal(get.status, 200);
    assert.deepEqual(await get.json(), { json: SAVE, updatedAt: 1000, schemaVersion: 2 });

    const name = await post('/name/check', { name: '小满' }, auth.token);
    assert.equal(name.status, 200);
    assert.equal((await name.json()).result, 'pass');

    const report = await post(
      '/report',
      { events: [{ event: 'app_start', at: 1, params: { platform: 'tt', n: 1 } }], crashes: [] },
      auth.token,
    );
    assert.equal(report.status, 200);
    assert.equal((await report.json()).stored, 1);

    const del = await fetch(base + '/account', { method: 'DELETE', headers: { authorization: `Bearer ${auth.token}` } });
    assert.equal(del.status, 200);

    const afterDelete = await fetch(base + '/save/backup', { headers: { authorization: `Bearer ${auth.token}` } });
    assert.equal(afterDelete.status, 401, '注销后旧 token 必须失效');
    const reports = app.store.listReports(auth.accountId);
    assert.equal(reports.length, 1);
    assert.equal(reports[0].payload, '{"redacted":true}');
    assert.equal(reports[0].redacted, 1);
  });

  it('同平台同 uid 复用 account；注销后重登拿到空档', async () => {
    const first = await login('same-uid');
    await fetch(base + '/save/backup', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${first.token}` },
      body: JSON.stringify({ json: SAVE, updatedAt: 1 }),
    });
    await fetch(base + '/account', { method: 'DELETE', headers: { authorization: `Bearer ${first.token}` } });
    const second = await login('same-uid');
    assert.equal(second.accountId, first.accountId);
    const get = await fetch(base + '/save/backup', { headers: { authorization: `Bearer ${second.token}` } });
    assert.equal(get.status, 404);
  });

  it('鉴权：无 token / 伪造签名 / 过期 token 均 401', async () => {
    const none = await fetch(base + '/save/backup');
    assert.equal(none.status, 401);
    const fake = await fetch(base + '/save/backup', { headers: { authorization: 'Bearer a.b' } });
    assert.equal(fake.status, 401);

    const expiring = createGameServer({
      dbPath: ':memory:',
      secret: 'test-secret-0123456789abcdef',
      env: { TT_LOGIN_MOCK: '1' },
      ttlMs: -1000,
      log: () => undefined,
    });
    const addr = await expiring.listen(0, '127.0.0.1');
    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ platform: 'tt', code: 'x' }),
      });
      const body = await res.json();
      const hit = await fetch(`http://127.0.0.1:${addr.port}/save/backup`, {
        headers: { authorization: `Bearer ${body.token}` },
      });
      assert.equal(hit.status, 401);
    } finally {
      await expiring.close();
    }
  });

  it('体积与格式门禁：>32KB 413、坏 JSON 400、缺 v 400', async () => {
    const auth = await login('limits');
    const tooBig = await fetch(base + '/save/backup', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ json: 'x'.repeat(33 * 1024), updatedAt: 1 }),
    });
    assert.equal(tooBig.status, 413);

    const badJson = await fetch(base + '/save/backup', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
      body: '{oops',
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).error.code, 'INVALID_JSON');

    const noVersion = await fetch(base + '/save/backup', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ json: JSON.stringify({ node: 1 }), updatedAt: 1 }),
    });
    assert.equal(noVersion.status, 400);
    assert.equal((await noVersion.json()).error.code, 'INVALID_SAVE');
  });

  it('登录限流：第 21 次返回 429', async () => {
    const limited = createGameServer({
      dbPath: ':memory:',
      secret: 'test-secret-0123456789abcdef',
      env: { TT_LOGIN_MOCK: '1' },
      log: () => undefined,
    });
    const addr = await limited.listen(0, '127.0.0.1');
    try {
      let last = 0;
      for (let i = 0; i < 21; i++) {
        const res = await fetch(`http://127.0.0.1:${addr.port}/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ platform: 'tt', code: `burst-${i}` }),
        });
        last = res.status;
      }
      assert.equal(last, 429);
    } finally {
      await limited.close();
    }
  });

  it('100 并发 ×3 轮：无 5xx，吞吐与延迟可量化', async () => {
    const auth = await login('qps');
    await fetch(base + '/save/backup', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ json: SAVE, updatedAt: 7 }),
    });
    const rounds = 3;
    const perRound = 100;
    const started = process.hrtime.bigint();
    let ok = 0;
    const statuses = new Map();
    for (let r = 0; r < rounds; r++) {
      const batch = Array.from({ length: perRound }, () =>
        fetch(base + '/save/backup', { headers: { authorization: `Bearer ${auth.token}` } }),
      );
      const results = await Promise.all(batch);
      for (const res of results) {
        statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
        if (res.status === 200) ok += 1;
        await res.arrayBuffer();
      }
    }
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const qps = (rounds * perRound) / (ms / 1000);
    assert.equal(ok, rounds * perRound);
    assert.ok(![...statuses.keys()].some((s) => s >= 500), `不得出现 5xx：${JSON.stringify([...statuses])}`);
    assert.ok(qps >= 100, `实测 ${qps.toFixed(0)} req/s，应 ≥100`);
    console.log(`[qps] ${rounds * perRound} 次请求 ${ms.toFixed(0)}ms → ${qps.toFixed(0)} req/s`);
  });
});

describe('纯规则', () => {
  it('昵称规则：长度 / 字符集 / 违禁词 / URL', () => {
    assert.equal(checkName('小满').result, 'pass');
    assert.equal(checkName('').result, 'block');
    assert.equal(checkName('一二三四五六七八九十一二三').result, 'block');
    assert.equal(checkName('a<script>').result, 'block');
    assert.equal(checkName('小傻').reason, 'BANNED_WORD');
    assert.equal(checkName('visit www.x.com').reason, 'URL');
  });

  it('上报脱敏：中文参数与非法事件名被丢弃', () => {
    const { items, dropped } = sanitizeReport({
      events: [
        { event: 'app_start', params: { platform: 'tt', 中文: '值', name: '小满' } },
        { event: '非法事件', params: {} },
        { event: 'ok_event', params: { n: 2 } },
      ],
    });
    assert.equal(items.length, 2);
    assert.deepEqual(items[0].params, { platform: 'tt' });
    assert.equal(dropped, 3);
  });
});
