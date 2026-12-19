#!/usr/bin/env node
/**
 * 真机验收探针门禁（H5 可覆盖部分）：
 * 启动 ?probe=1 → 跑 __PROBE__.runSelfCheck() → 校验步骤、失败码、日志落盘与回传。
 * 注意：本脚本只证明 H5 shim 路径；设备项在报告里必须标 PENDING/未验。
 * 产物：reports/m2-probe.json、reports/m2-probe-home.png
 */
import puppeteer from 'puppeteer-core';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const URL_BASE = process.env.PREVIEW_URL ?? 'http://127.0.0.1:5173/';
const OUT = path.join(ROOT, 'reports');
await mkdir(OUT, { recursive: true });

const results = [];
const evidence = {};
const push = (id, name, status, detail, data) => {
  results.push({ id, name, status, detail, data });
  console.log(`[${status}] ${id} ${name} — ${detail}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/opt/google/chrome/chrome',
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
  const logs = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    const text = m.text();
    logs.push({ type: m.type(), text });
    if (m.type() === 'error' && !text.includes('favicon')) errors.push(text);
  });

  await page.goto(`${URL_BASE}?probe=1`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 15000 });
  await sleep(300);

  const layout = await page.evaluate(() => globalThis.__M0__.layout());
  const top = layout.safeArea.top ?? 0;
  const click = async (x, y) => {
    const p = await page.evaluate((a, b) => globalThis.__M0__.toScreen(a, b), x, y);
    await page.mouse.click(p.x, p.y);
    await sleep(180);
  };
  for (let i = 0; i < 3; i++) {
    await click(375, 1058);
    await sleep(250);
  }
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 8000 });
  await sleep(400);

  const enabled = await page.evaluate(() => Boolean(globalThis.__PROBE__?.enabled));
  push('P0-01', '探针开关：?probe=1 生效，__PROBE__ 可用', enabled ? 'PASS' : 'FAIL', `enabled=${enabled}`, { enabled });

  const snap = await page.evaluate(() => globalThis.__PROBE__.runSelfCheck());
  await sleep(300);
  const st = snap.steps ?? {};
  const need = [
    'launch',
    'home_visible',
    'renderer',
    'subpackage_emoji',
    'subpackage_stage-kg',
    'subpackage_album',
    'emoji_save',
    'card_save',
    'album_page',
    'analytics_action',
    'fps',
    'textures',
  ];
  const missing = need.filter((id) => !st[id]);
  const failed = need.filter((id) => st[id]?.status === 'FAIL');
  push(
    'P0-02',
    '自检步骤齐全且无 FAIL（H5 shim 路径）',    missing.length === 0 && failed.length === 0 ? 'PASS' : 'FAIL',
    `缺失=${missing.join(',') || '无'}，失败=${failed.join(',') || '无'}`,
    st,
  );
  push(
    'P0-03',
    '保存链路：表情包 / 分享卡 / 相册页均有明确结果码',
    ['emoji_save', 'card_save', 'album_page'].every((id) => st[id]?.status === 'PASS' && st[id]?.code) ? 'PASS' : 'FAIL',
    `emoji=${st.emoji_save?.code}，card=${st.card_save?.code}，album=${st.album_page?.code}`,
    { emoji: st.emoji_save, card: st.card_save, album: st.album_page },
  );
  push(
    'P0-04',
    '分包加载记录耗时与状态码（emoji/stage-kg/album）',
    ['subpackage_emoji', 'subpackage_stage-kg', 'subpackage_album'].every((id) => st[id]?.code === 'LOAD_OK' || st[id]?.code === 'API_MISSING') ? 'PASS' : 'FAIL',
    ['emoji', 'stage-kg', 'album']
      .map((n) => `${n}:${st[`subpackage_${n}`]?.code}@${st[`subpackage_${n}`]?.ms}ms`)
      .join('，'),
    snap.subpackages,
  );
  push(
    'P0-05',
    '埋点：自检事件 flush，返回 REPORT_OK 或 REPORT_PENDING_OR_FAIL 可读码',
    st.analytics_action?.status === 'PASS' && ['REPORT_OK', 'REPORT_PENDING_OR_FAIL'].includes(st.analytics_action?.code) ? 'PASS' : 'FAIL',
    `code=${st.analytics_action?.code}，${st.analytics_action?.note}`,
    { analytics: snap.analytics, step: st.analytics_action },
  );
  push(
    'P0-06',
    'FPS 与纹理内存在自检里出数值（H5 参考值，真机需复测）',
    typeof st.fps?.note === 'string' && typeof st.textures?.note === 'string' ? 'PASS' : 'FAIL',
    `fps=${st.fps?.note}，textures=${st.textures?.note}`,
    { fps: st.fps, textures: st.textures, renderer: snap.renderer },
  );

  const logRaw = await page.evaluate(() => globalThis.__PROBE__.exportLog());
  let parsed = null;
  try {
    parsed = JSON.parse(logRaw);
  } catch {
    parsed = null;
  }
  const stored = await page.evaluate(() => globalThis.tt.getStorageSync('probe_log_v1'));
  push(
    'P0-07',
    '日志可落盘/回传：exportLog 是合法 JSON，storage 有 probe_log_v1',
    Boolean(parsed?.steps && stored && JSON.parse(stored).steps) ? 'PASS' : 'FAIL',
    `export 长度=${logRaw.length}，storage 长度=${stored?.length ?? 0}`,
    { exportBytes: logRaw.length, storageBytes: stored?.length ?? 0 },
  );

  // 拒绝授权：失败码必须可读，且不静默
  await page.evaluate(() => {
    globalThis.__ALBUM_DENY__ = true;
  });
  const beforeDeny = logs.length;
  const deniedSnap = await page.evaluate(() => globalThis.__PROBE__.runSelfCheck({ save: true }));
  await sleep(300);
  const denyStep = deniedSnap.steps?.emoji_save;
  const albumWarn = logs.slice(beforeDeny).find((l) => l.text.includes('[album] code='));
  push(
    'P0-08',
    '相册拒绝兜底：步骤 FAIL 且 code=AUTH_DENIED，控制台有可检索错误行',
    denyStep?.status === 'FAIL' && denyStep?.code === 'AUTH_DENIED' && Boolean(albumWarn) ? 'PASS' : 'FAIL',
    `step=${denyStep?.status}/${denyStep?.code}，日志=${albumWarn?.text ?? '未发现'}`,
    { denyStep, albumWarn: albumWarn?.text ?? null },
  );
  await page.evaluate(() => {
    globalThis.__ALBUM_DENY__ = false;
  });

  const upload = await page.evaluate(() => globalThis.__PROBE__.uploadLog());
  const uploadStep = await page.evaluate(() => globalThis.__PROBE__.step('upload'));
  push(
    'P0-09',
    '回传通道：未配置 /report 时明确 SKIP(no endpoint)，不假装成功',
    upload === false && uploadStep?.code === 'NO_ENDPOINT' ? 'PASS' : 'FAIL',
    `upload=${String(upload)}，code=${uploadStep?.code}，${uploadStep?.note ?? ''}`,
    uploadStep,
  );

  const manual = ['album_permission', 'bg_timer'];
  push(
    'P0-10',
    '设备项保持 PENDING（清单要求人工），不被自动判 PASS',
    manual.every((id) => st[id]?.status === 'PENDING') ? 'PASS' : 'FAIL',
    manual.map((id) => `${id}=${st[id]?.status}`).join('，'),
    { manual: manual.map((id) => st[id]) },
  );

  await page.screenshot({ path: path.join(OUT, 'm2-probe-home.png') });
  evidence.errors = errors;
  evidence.console = logs.filter((l) => l.text.startsWith('[probe]') || l.text.startsWith('[album]') || l.text.startsWith('[subpackage]')).slice(-40);
  evidence.snapshot = parsed;
  evidence.devicePending = manual;

  await writeFile(path.join(OUT, 'm2-probe.json'), JSON.stringify({ results, evidence }, null, 2), 'utf8');
  const failedResults = results.filter((r) => r.status !== 'PASS');
  console.log(`\n[m2-probe] ${results.length - failedResults.length}/${results.length} PASS`);
  if (failedResults.length) process.exitCode = 1;
} finally {
  await browser.close();
}
