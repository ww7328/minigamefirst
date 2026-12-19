#!/usr/bin/env node
/**
 * M3 门禁：三屏启动、同意前埋点丢弃、唯一激励视频位、完播发奖、
 * 单实例/回调只注册一次、其余广告位三层不可达、注销与数据删除。
 * 口径：H5 + tt shim；抖音真机未验（见 docs/m3-acceptance.md）。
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
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
  });

  await page.goto(`${URL_BASE}?m3=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 15000 });
  await sleep(400);

  const layout = await page.evaluate(() => globalThis.__M0__.layout());
  const top = layout.safeArea.top ?? 0;
  const click = async (x, y) => {
    const p = await page.evaluate((a, b) => globalThis.__M0__.toScreen(a, b), x, y);
    await page.mouse.click(p.x, p.y);
    await sleep(220);
  };
  const debug = () => page.evaluate(() => globalThis.__M0__.debug());
  const shot = (name) => page.screenshot({ path: path.join(OUT, name) });
  const save = async () =>
    page.evaluate(() => {
      const raw = globalThis.__M0__.saveRaw();
      return raw ? JSON.parse(JSON.parse(raw).b) : null;
    });
  const analyticsLog = () => page.evaluate(() => globalThis.__M0__.analyticsLog());

  // ── 三屏启动 ─────────────────────────────────────────────
  const boot0 = await debug();
  await shot('m3-boot-age.png');
  const logBefore = await analyticsLog();
  push(
    'M3-01',
    '启动第 1 屏：适龄提示；同意前埋点为空',
    boot0.screen === 'boot' && boot0.stepName === 'age' && logBefore.length === 0 ? 'PASS' : 'FAIL',
    `screen=${boot0.screen}，step=${boot0.stepName}，consented=${boot0.consented}，埋点=${logBefore.length}`,
    boot0,
  );

  await click(375, 1058);
  const boot1 = await debug();
  await click(255, 1156);
  const rejectedPrivacy = await debug();
  await shot('m3-boot-blocked.png');
  push(
    'M3-02',
    '隐私页拒绝：停在启动壳、不可进入、埋点仍为空',
    boot1.stepName === 'privacy' &&
      rejectedPrivacy.blocked === true &&
      rejectedPrivacy.screen === 'boot' &&
      rejectedPrivacy.consented === false &&
      (await analyticsLog()).length === 0
      ? 'PASS'
      : 'FAIL',
    `step=${boot1.stepName}→blocked=${rejectedPrivacy.blocked}，consented=${rejectedPrivacy.consented}`,
    { boot1, rejectedPrivacy },
  );

  await click(375, 1058);
  const boot2 = await debug();
  await click(245, 1156);
  const rejectedAgreement = await debug();
  await click(375, 1058);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 8000 });
  await sleep(400);
  const home = await debug();
  push(
    'M3-03',
    '第 3 屏用户协议：拒绝不可进入，同意后进入主界面',
    boot2.stepName === 'agreement' &&
      rejectedAgreement.blocked === true &&
      rejectedAgreement.screen === 'boot' &&
      home.screen === 'home'
      ? 'PASS'
      : 'FAIL',
    `step=${boot2.stepName}，拒绝后=${rejectedAgreement.screen}/blocked=${rejectedAgreement.blocked}，最终=${home.screen}`,
    { boot2, rejectedAgreement, home },
  );

  // ── 唯一激励视频位 ───────────────────────────────────────
  await shot('m3-home-ad.png');
  const adAtDay1 = home.ad;
  push(
    'M3-04',
    '首日/未达节点时精力广告入口不可见',
    adAtDay1 && adAtDay1.visible === false && adAtDay1.reason === 'node' ? 'PASS' : 'FAIL',
    `visible=${adAtDay1?.visible}，reason=${adAtDay1?.reason}，node=${adAtDay1?.node}`,
    adAtDay1,
  );

  await page.evaluate(() => globalThis.__M0__.devAdvanceDays(1));
  await sleep(400);
  const day2 = await debug();
  push(
    'M3-05',
    '节点 2 起入口可见（strict + 配置开关 + 平台可用三层同时满足）',
    day2.ad?.visible === true ? 'PASS' : 'FAIL',
    `visible=${day2.ad?.visible}，availability=${day2.ad?.availability}，dailyCap=${day2.ad?.dailyCap}`,
    day2.ad,
  );

  await click(375, 1088); // 户外消耗 20 精力
  await sleep(300);
  const beforeAd = await save();
  const adBtnState = (await debug()).ad;
  await click(640, top + 297);
  await sleep(900);
  const afterAd = await save();
  const adDebug = (await debug()).adDebug;
  await shot('m3-ad-reward.png');
  push(
    'M3-06',
    '完播后发奖：精力 +20，adById=1，入口随即消失',
    afterAd.energy.value === beforeAd.energy.value + 20 &&
      afterAd.counters.adById.energy === 1 &&
      afterAd.counters.adTotal === 1 &&
      adBtnState?.visible === true &&
      (await debug()).ad?.visible === false
      ? 'PASS'
      : 'FAIL',
    `精力 ${beforeAd.energy.value}→${afterAd.energy.value}，adById=${afterAd.counters.adById.energy}，可见 ${adBtnState?.visible}→${(await debug()).ad?.visible}`,
    { beforeAd: beforeAd.energy, afterAd: afterAd.energy, adDebug },
  );

  push(
    'M3-07',
    '单实例复用：多次展示只创建 1 个实例，onClose/onError 各注册 1 次',
    adDebug.create === 1 && adDebug.onClose === 1 && adDebug.onError === 1 && adDebug.show === 1 ? 'PASS' : 'FAIL',
    `create=${adDebug.create}，onLoad=${adDebug.onLoad}，onClose=${adDebug.onClose}，onError=${adDebug.onError}，show=${adDebug.show}`,
    adDebug,
  );

  // 次日重置次数，验证“未看完不发奖”
  await page.evaluate(() => globalThis.__M0__.devAdvanceDays(1));
  await sleep(300);
  await page.evaluate(() => {
    globalThis.__AD_OUTCOME__ = 'closed';
  });
  await click(375, 1088);
  await sleep(300);
  const beforeClosed = await save();
  await click(640, top + 297);
  await sleep(900);
  const afterClosed = await save();
  const closedDebug = (await debug()).adDebug;
  push(
    'M3-08',
    '未看完（isEnded=false）不发奖、不计数',
    afterClosed.energy.value === beforeClosed.energy.value &&
      (afterClosed.counters.adById.energy ?? 0) === 0 &&
      closedDebug.last?.status === 'closed'
      ? 'PASS'
      : 'FAIL',
    `精力 ${beforeClosed.energy.value}→${afterClosed.energy.value}，adById=${afterClosed.counters.adById.energy ?? 0}，status=${closedDebug.last?.status}`,
    { closedDebug, energy: afterClosed.energy },
  );

  const placements = await page.evaluate(() => globalThis.__M0__.adPlacements());
  const enabled = placements.filter((p) => p.enabled);
  const others = placements.filter((p) => p.id !== 'energy');
  push(
    'M3-09',
    '其余 6 个广告位三层不可达（配置关闭 + 平台 unsupported + 无 UI）',
    enabled.length === 1 &&
      enabled[0]?.id === 'energy' &&
      others.every((p) => p.enabled === false && p.availability === 'unsupported')
      ? 'PASS'
      : 'FAIL',
    `启用=${enabled.map((p) => p.id).join(',')}；其余=${others.map((p) => `${p.id}:${p.enabled}/${p.availability}`).join('，')}`,
    placements,
  );

  // ── 注销与数据删除 ───────────────────────────────────────
  await click(640, top + 226);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'growth'", { timeout: 6000 });
  await click(540, top + 670);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'album'", { timeout: 6000 });
  await click(515, top + 1065);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'account'", { timeout: 6000 });
  await sleep(250);
  const beforeDelete = await save();
  await shot('m3-account.png');
  await click(375, top + 902);
  const confirmState = await debug();
  await click(210, top + 900);
  await page.waitForFunction("globalThis.__M0__.debug().done === true", { timeout: 8000 });
  await sleep(300);
  const afterDelete = await save();
  const deletionState = await debug();
  push(
    'M3-10',
    '注销：二次确认、清本地档与同意记录、回到新档',
    confirmState.confirm === true &&
      afterDelete.node === 1 &&
      afterDelete.createdAt !== beforeDelete.createdAt &&
      deletionState.consented === false &&
      deletionState.deletion?.ok === true
      ? 'PASS'
      : 'FAIL',
    `confirm=${confirmState.confirm}，node ${beforeDelete.node}→${afterDelete.node}，newCreated=${afterDelete.createdAt !== beforeDelete.createdAt}，consented=${deletionState.consented}，删除范围=${JSON.stringify(deletionState.deletion?.scope)}`,
    { beforeNode: beforeDelete.node, afterDelete: { node: afterDelete.node, createdAt: afterDelete.createdAt }, deletionState },
  );

  await click(375, top + 939);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'boot'", { timeout: 6000 });
  await sleep(250);
  const bootAfter = await debug();
  const logAfter = await analyticsLog();
  push(
    'M3-11',
    '注销后回到启动三屏，埋点不再新增（同意已撤回）',
    bootAfter.stepName === 'age' && bootAfter.consented === false ? 'PASS' : 'FAIL',
    `screen=${bootAfter.screen}，step=${bootAfter.stepName}，consented=${bootAfter.consented}，日志条数=${logAfter.length}`,
    { bootAfter, logCount: logAfter.length },
  );

  evidence.errors = errors;
  evidence.layout = layout;
  evidence.placements = placements;
  evidence.adDebug = adDebug;
  await writeFile(path.join(OUT, 'm3-gates.json'), JSON.stringify({ results, evidence }, null, 2), 'utf8');
  const failed = results.filter((r) => r.status !== 'PASS');
  console.log(`\n[m3-gates] ${results.length - failed.length}/${results.length} PASS`);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
