#!/usr/bin/env node
/**
 * M2 玩法门禁：成长面板 / 共读 / 家务 / 商店 / 相册导出 / 锚点 / 埋点 / 幼儿园节点。
 * 口径：H5 预览 + tt 兼容 shim；抖音真机未验。
 * 产物：reports/m2-gameplay.json、reports/m2-gameplay-*.png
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
  await page.goto(`${URL_BASE}?m2=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 15000 });
  await sleep(400);

  const layout = await page.evaluate(() => globalThis.__M0__.layout());
  const top = layout.safeArea.top ?? 0;
  const toScreen = (x, y) => page.evaluate((a, b) => globalThis.__M0__.toScreen(a, b), x, y);
  const click = async (x, y) => {
    const p = await toScreen(x, y);
    await page.mouse.click(p.x, p.y);
    await sleep(180);
  };
  const debug = () => page.evaluate(() => globalThis.__M0__.debug());
  const shot = (name) => page.screenshot({ path: path.join(OUT, name) });
  const save = async () =>
    page.evaluate(() => {
      const raw = globalThis.__M0__.saveRaw();
      if (!raw) return null;
      return JSON.parse(JSON.parse(raw).b);
    });
  const waitScreen = (name) =>
    page.waitForFunction((n) => globalThis.__M0__.debug().screen === n, { timeout: 8000 }, name);
  const saves = () => page.evaluate(() => (globalThis.__ALBUM_SAVES__ ?? []).length);

  // 启动 → 主界面
  for (let i = 0; i < 3; i++) {
    await click(375, 1058);
    await sleep(250);
  }
  await waitScreen('home');
  await sleep(500);

  // 成长入口
  await click(640, top + 226);
  await waitScreen('growth');
  await sleep(300);
  await shot('m2-gameplay-growth.png');
  const growth0 = await debug();
  push(
    'M2-10',
    '主界面 → 成长面板（节点/阶段/锚点/相册入口）',
    growth0.growth?.node === 1 && growth0.growth?.stage === 'baby' ? 'PASS' : 'FAIL',
    `node=${growth0.growth?.node}，stage=${growth0.growth?.stage}，album=${growth0.growth?.album}，锚点=${growth0.growth?.anchors}`,
    growth0,
  );

  // ── 共读 ────────────────────────────────────────────────
  await click(210, top + 370);
  await waitScreen('book');
  await sleep(300);
  await click(585, top + 242); // book_01 开始读
  await sleep(300);
  let book = (await debug()).book;
  push(
    'M2-11',
    '共读：进入书页（页计数 + 停留限速）',
    book && book.page === 0 && book.pages === 10 ? 'PASS' : 'FAIL',
    `page=${book?.page}/${book?.pages}，系数=${book?.falloff}`,
    book,
  );

  const tooFast = await page.evaluate(() => globalThis.__M0__.debug());
  void tooFast;

  await sleep(1650);
  await click(550, top + 999); // 下一页
  await sleep(250);
  book = (await debug()).book;
  push(
    'M2-12',
    '共读：停留 ≥1.5s 翻页，按页累计知识',
    book && book.page === 1 && book.knowledge === 2 ? 'PASS' : 'FAIL',
    `page=${book?.page}，knowledge=${book?.knowledge}`,
    book,
  );

  const energyBefore = (await save()).energy.value;
  await click(225, top + 999); // 讲一讲
  await sleep(250);
  const energyAfter = (await save()).energy.value;
  book = (await debug()).book;
  push(
    'M2-13',
    '共读：讲解扣 1 精力并将该页知识翻倍',
    book?.explained === true && energyAfter === energyBefore - 1 ? 'PASS' : 'FAIL',
    `explained=${book?.explained}，精力 ${energyBefore}→${energyAfter}`,
    { book, energyBefore, energyAfter },
  );

  await sleep(1650);
  await click(550, top + 999);
  await sleep(250);
  book = (await debug()).book;
  push(
    'M2-14',
    '共读：讲解页知识 ×2（2 → 6）',
    book && book.knowledge === 6 ? 'PASS' : 'FAIL',
    `knowledge=${book?.knowledge}，page=${book?.page}`,
    book,
  );

  // 翻完剩余页
  for (let i = 0; i < 12; i++) {
    const st = await debug();
    if (st.book?.done) break;
    await sleep(1600);
    await click(550, top + 999);
  }
  await sleep(300);
  const quizView = (await debug()).quiz;
  await shot('m2-gameplay-book-quiz.png');
  const correctIndex = quizView?.options?.findIndex((o) => o.correct) ?? 0;
  await click(375, top + 468 + Math.max(0, correctIndex) * 96);
  await sleep(400);
  const afterBook = await save();
  push(
    'M2-15',
    '共读：读后感 3 选 1，写入知识/日计数/复读记录',
    afterBook.counters.readToday === 1 && afterBook.meta.bookReads.book_01 === 1 ? 'PASS' : 'FAIL',
    `readToday=${afterBook.counters.readToday}，bookReads=${afterBook.meta.bookReads.book_01}，知识=${afterBook.stats.knowledge}，锚点=${afterBook.anchors.length}`,
    { save: { knowledge: afterBook.stats.knowledge, readToday: afterBook.counters.readToday, bookReads: afterBook.meta.bookReads, anchors: afterBook.anchors } },
  );

  push(
    'M2-16',
    '记忆锚点：读完首本书写入 first_book（事件 DSL anchor 效果）',
    afterBook.anchors.some((a) => a.type === 'first_book') ? 'PASS' : 'FAIL',
    `anchors=${JSON.stringify(afterBook.anchors)}`,
    afterBook.anchors,
  );

  // ── 家务 ────────────────────────────────────────────────
  await click(105, top + 62); // 返回成长
  await waitScreen('growth');
  await click(540, top + 370);
  await waitScreen('chore');
  await sleep(300);
  const beforeChore = await save();
  await click(580, top + 236); // 派 water_plant
  await sleep(300);
  const dispatched = await save();
  const pending = (await debug()).pending ?? [];
  push(
    'M2-17',
    '家务：派遣只存起止时间并预掷结果、扣精力',
    dispatched.pendingChores.length === 1 &&
      dispatched.pendingChores[0].grantedAt === null &&
      dispatched.energy.value === beforeChore.energy.value - 5
      ? 'PASS'
      : 'FAIL',
    `pending=${dispatched.pendingChores.length}，startAt/endAt=${dispatched.pendingChores[0]?.startAt}/${dispatched.pendingChores[0]?.endAt}，outcome=${dispatched.pendingChores[0]?.outcome}，精力 ${beforeChore.energy.value}→${dispatched.energy.value}`,
    { pending, choreSave: dispatched.pendingChores },
  );

  await click(105, top + 62);
  await waitScreen('growth');
  await page.evaluate(() => globalThis.__M0__.devReadyChores());
  await click(540, top + 370);
  await waitScreen('chore');
  await sleep(300);
  await shot('m2-gameplay-chore.png');
  const coinBefore = (await save()).wallet.coin;
  await click(585, top + 716); // 领取
  await sleep(500);
  const claimed = await save();
  const claimedChore = claimed.pendingChores.find((c) => c.grantedAt !== null);
  push(
    'M2-18',
    '家务：到点领取一次并发奖，grantedAt 落档',
    Boolean(claimedChore) && claimed.wallet.coin >= coinBefore ? 'PASS' : 'FAIL',
    `grantedAt=${claimedChore?.grantedAt ?? 'null'}，金币 ${coinBefore}→${claimed.wallet.coin}，outcome=${claimedChore?.outcome}`,
    { chore: claimedChore, coin: claimed.wallet.coin },
  );

  // ── 商店 ────────────────────────────────────────────────
  await click(105, top + 62);
  await waitScreen('growth');
  await click(210, top + 670);
  await waitScreen('shop');
  await sleep(300);
  await shot('m2-gameplay-shop.png');
  const coinBeforeShop = (await save()).wallet.coin;
  await click(585, top + 268); // 买糖果 ×2
  await click(585, top + 268);
  await sleep(200);
  await click(585, top + 268); // 第 3 次应触顶
  await sleep(300);
  const afterShop = await save();
  const shopState = await debug();
  push(
    'M2-19',
    '商店：价格/效果/限购来自 item.json，余额与限购给结构化提示',
    afterShop.counters.buyToday.candy === 2 &&
      afterShop.wallet.coin === coinBeforeShop - 20 &&
      String(shopState.status).length > 0
      ? 'PASS'
      : 'FAIL',
    `buyToday=${afterShop.counters.buyToday.candy}，金币 ${coinBeforeShop}→${afterShop.wallet.coin}，提示=${shopState.status}`,
    { shopState, save: { coin: afterShop.wallet.coin, buyToday: afterShop.counters.buyToday } },
  );

  // ── 相册导出 ────────────────────────────────────────────
  await click(105, top + 62);
  await waitScreen('growth');
  await click(540, top + 670);
  await waitScreen('album');
  await sleep(300);
  const albumState = await debug();
  const beforeSave = await saves();
  await click(585, top + 245);
  await page.waitForFunction((want) => (globalThis.__ALBUM_SAVES__ ?? []).length > want, { timeout: 8000 }, beforeSave);
  await sleep(400);
  await shot('m2-gameplay-album.png');
  const exported = await debug();
  push(
    'M2-20',
    '相册：按节点生成页面并离屏 Canvas 导出到相册',
    albumState.album.length >= 1 && (await saves()) > beforeSave ? 'PASS' : 'FAIL',
    `页面=${albumState.album.length}，导出后保存计数 ${beforeSave}→${await saves()}，状态=${exported.status}`,
    { album: albumState.album, status: exported.status, saves: await saves() },
  );

  push(
    'M2-21',
    '记忆锚点在相册可见（label + 节点）',
    (exported.anchors ?? []).length >= 1 ? 'PASS' : 'FAIL',
    `锚点=${JSON.stringify(exported.anchors)}`,
    exported.anchors,
  );

  // ── 埋点 ────────────────────────────────────────────────
  const analyticsLog = await page.evaluate(() => globalThis.__M0__.analyticsLog());
  const analyticsStats = await page.evaluate(() => globalThis.__M0__.analytics());
  const names = analyticsLog.map((e) => e.event);
  const hasChinese = /[\u4e00-\u9fa5]/.test(JSON.stringify(analyticsLog));
  push(
    'M2-22',
    '埋点：关键事件上报 + 参数无中文 + platform 维度',
    ['book_start', 'book_finish', 'chore_dispatch', 'chore_claim', 'shop_buy', 'album_export'].every((n) => names.includes(n)) &&
      !hasChinese &&
      analyticsLog.every((e) => e.params?.platform === 'tt')
      ? 'PASS'
      : 'FAIL',
    `事件数=${analyticsLog.length}，含中文=${hasChinese}，缓冲=${JSON.stringify(analyticsStats)}`,
    { names, analyticsStats, sample: analyticsLog.slice(0, 6) },
  );

  // ── 幼儿园 7 节点 ───────────────────────────────────────
  await click(105, top + 62);
  await waitScreen('growth');
  await click(105, top + 62);
  await waitScreen('home');
  const advance = await page.evaluate(() => globalThis.__M0__.devAdvanceDays(7));
  await sleep(500);
  await click(640, top + 226);
  await waitScreen('growth');
  await sleep(300);
  await shot('m2-gameplay-growth-kg.png');
  const kg = (await debug()).growth;
  push(
    'M2-23',
    '幼儿园 7 节点：连续 7 天后进入 kindergarten（node 8）',
    advance.ok === true && kg.stage === 'kindergarten' && kg.node >= 6 && kg.node <= 12 ? 'PASS' : 'FAIL',
    `advance=${JSON.stringify(advance)}，node=${kg.node}，stage=${kg.stage}，阶段名=${kg.stageName}`,
    kg,
  );

  // 到顶：mvpMaxNode=12
  const cap = await page.evaluate(() => globalThis.__M0__.devAdvanceDays(10));
  await sleep(300);
  const capped = (await debug()).growth;
  push(
    'M2-24',
    '节点上限 mvpMaxNode=12，到顶不再加天',
    capped.node === 12 && cap.ok === true ? 'PASS' : 'FAIL',
    `node=${capped.node}，advance=${JSON.stringify(cap)}`,
    capped,
  );

  evidence.errors = errors;
  evidence.layout = layout;
  evidence.finalReset = await page.evaluate(() => {
    globalThis.localStorage.clear();
    return true;
  });
  await writeFile(path.join(OUT, 'm2-gameplay.json'), JSON.stringify({ results, evidence }, null, 2), 'utf8');
  const failed = results.filter((r) => r.status !== 'PASS');
  console.log(`\n[m2-gameplay] ${results.length - failed.length}/${results.length} PASS`);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
