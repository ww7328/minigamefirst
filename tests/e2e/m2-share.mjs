#!/usr/bin/env node
/**
 * M2 分享门禁：表情包保存 / 分享卡保存 / 授权拒绝 / 结算入口。
 * 口径：H5 预览 + tt 兼容 shim（下载模拟），抖音真机未验。
 * 产物：reports/m2-share.json、reports/m2-share-*.png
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
  await page.goto(`${URL_BASE}?share=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 15000 });
  await sleep(300);

  const toScreen = (x, y) => page.evaluate((a, b) => globalThis.__M0__.toScreen(a, b), x, y);
  const click = async (x, y) => {
    const p = await toScreen(x, y);
    await page.mouse.click(p.x, p.y);
  };
  const debug = () => page.evaluate(() => globalThis.__M0__.debug());
  const shot = (name) => page.screenshot({ path: path.join(OUT, name) });
  const saves = () => page.evaluate(() => (globalThis.__ALBUM_SAVES__ ?? []).length);
  const waitSaves = (n) =>
    page.waitForFunction((want) => (globalThis.__ALBUM_SAVES__ ?? []).length >= want, { timeout: 8000 }, n);
  const pat = async () => {
    const from = await toScreen(375, 650);
    const mid = await toScreen(375, 575);
    const to = await toScreen(375, 500);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.move(to.x, to.y);
    await sleep(700);
    await page.mouse.up();
    await sleep(450);
  };
  const answerInterrupt = async () => {
    const st = await debug();
    const idx = (st.interruptOptions ?? []).findIndex((o) => o.correct);
    if (idx < 0) return false;
    await click(375, 640 + idx * 84 + 36);
    await sleep(200);
    return true;
  };

  const layout = await page.evaluate(() => globalThis.__M0__.layout());
  const top = layout.safeArea.top ?? 0;

  for (let i = 0; i < 3; i++) {
    await click(375, 1058);
    await sleep(250);
  }
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
  await sleep(600);
  await shot('m2-share-home.png');

  // 主界面入口
  await click(225, 1184);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'share'", { timeout: 6000 });
  await sleep(600);
  await shot('m2-share-emoji.png');
  const emojiScreen = await debug();
  push(
    'M2-05',
    '主界面 → 表情包（emoji 分包贴图 + 3×3 选择）',
    emojiScreen.tab === 'emoji' && emojiScreen.selected ? 'PASS' : 'FAIL',
    `tab=${emojiScreen.tab}，选中=${emojiScreen.selected}，分享计数=${JSON.stringify(emojiScreen.shareStats)}`,
    emojiScreen,
  );

  // 保存表情包
  const before = await saves();
  await click(375, 1208);
  await waitSaves(before + 1);
  const emojiSaved = await debug();
  push(
    'M2-06',
    '表情包合成 1080×1080 并保存（shim 下载）',
    emojiSaved.lastResult?.ok === true && (await saves()) >= 1 ? 'PASS' : 'FAIL',
    `ok=${emojiSaved.lastResult?.ok}，bytes=${emojiSaved.lastResult?.bytes}，累计保存=${await saves()}，统计=${JSON.stringify(emojiSaved.shareStats)}`,
    { emojiSaved, saves: await saves() },
  );

  // 切分享卡并保存
  await click(535, top + 166);
  await sleep(500);
  await shot('m2-share-card.png');
  const cardScreen = await debug();
  const beforeCard = await saves();
  await click(375, 1208);
  await waitSaves(beforeCard + 1);
  const cardSaved = await debug();
  push(
    'M2-07',
    '分享卡合成 1080×1920 并保存（album 分包模板）',
    cardScreen.tab === 'card' && cardSaved.lastResult?.ok === true && (await saves()) >= 2 ? 'PASS' : 'FAIL',
    `tab=${cardScreen.tab}，ok=${cardSaved.lastResult?.ok}，bytes=${cardSaved.lastResult?.bytes}，累计保存=${await saves()}`,
    { cardScreen, cardSaved },
  );

  // 授权拒绝
  await page.evaluate(() => {
    globalThis.__ALBUM_DENY__ = true;
  });
  await click(375, 1208);
  await page.waitForFunction("globalThis.__M0__.debug().lastResult?.authDenied === true", { timeout: 6000 });
  const denied = await debug();
  await shot('m2-share-denied.png');
  push(
    'M2-08',
    '相册授权拒绝：给出拒绝态，不静默失败',
    denied.lastResult?.authDenied === true && denied.lastResult?.ok === false ? 'PASS' : 'FAIL',
    `authDenied=${denied.lastResult?.authDenied}，reason=${denied.lastResult?.reason}，累计保存仍为 ${await saves()}`,
    denied,
  );
  await page.evaluate(() => {
    globalThis.__ALBUM_DENY__ = false;
  });

  // 结算入口：完成一局后从结算弹窗进表情包
  await click(105, top + 64);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
  await sleep(400);
  await click(375, 955);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'sleep'", { timeout: 6000 });
  await sleep(300);
  for (let i = 0; i < 30; i++) {
    const st = await debug();
    if (st.finished) break;
    if (st.status === 'interrupted') {
      await answerInterrupt();
      continue;
    }
    await pat();
  }
  const done = await debug();
  await sleep(400);
  await shot('m2-share-settle.png');
  await click(235, 774);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'share'", { timeout: 6000 });
  const fromSettle = await debug();
  push(
    'M2-09',
    '结算弹窗 → 表情包入口可达',
    done.finished === true && fromSettle.screen === 'share' && fromSettle.tab === 'emoji' ? 'PASS' : 'FAIL',
    `sleep finished=${done.finished}，expression=${done.expression}；跳转后 screen=${fromSettle.screen}，tab=${fromSettle.tab}`,
    { done, fromSettle },
  );

  evidence.errors = errors;
  evidence.layout = layout;
  evidence.finalScreen = fromSettle.screen;
  await writeFile(path.join(OUT, 'm2-share.json'), JSON.stringify({ results, evidence }, null, 2), 'utf8');
  const failed = results.filter((r) => r.status !== 'PASS');
  console.log(`\n[m2-share] ${results.length - failed.length}/${results.length} PASS`);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
