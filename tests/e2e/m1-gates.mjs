#!/usr/bin/env node
/**
 * M1 门禁取证（架构 v1.3 §14.5 M1：可玩一天 + T-18/T-19/T-23 + 存档/时间/结算验收）
 * 前提：npm run build:web 且预览服务已起（默认 http://127.0.0.1:5173/）
 *
 * 结论口径：
 *   PASS = 本机 Chromium + tt 兼容宿主实测通过
 *   FAIL = 实测失败（不允许静默降级）
 * 产物：reports/m1-gates.json、reports/m1-*.png
 */
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';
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

function analyzePng(buf) {
  const png = PNG.sync.read(Buffer.from(buf));
  const at = (x, y) => {
    const i = (png.width * y + x) * 4;
    return [png.data[i], png.data[i + 1], png.data[i + 2]];
  };
  const [br, bg, bb] = at(0, 0);
  let sampled = 0;
  let non = 0;
  for (let y = 0; y < png.height; y += 7) {
    for (let x = 0; x < png.width; x += 7) {
      sampled += 1;
      const [r, g, b] = at(x, y);
      if (Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb) > 24) non += 1;
    }
  }
  return { width: png.width, height: png.height, ratio: sampled ? non / sampled : 0 };
}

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

async function openPage({ lowBench = false } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !t.includes('favicon')) errors.push(t);
  });
  if (lowBench) {
    await page.evaluateOnNewDocument(() => {
      globalThis.__LOW_BENCH__ = true;
    });
  }
  await page.goto(`${URL_BASE}?m1=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 15000 });
  await sleep(400);
  return { page, errors };
}

function helpers(page) {
  const toScreen = (x, y) => page.evaluate((a, b) => globalThis.__M0__.toScreen(a, b), x, y);
  const click = async (x, y) => {
    const p = await toScreen(x, y);
    await page.mouse.click(p.x, p.y);
  };
  const drag = async (x0, y0, x1, y1, ms, steps = 12) => {
    const a = await toScreen(x0, y0);
    const b = await toScreen(x1, y1);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
      await sleep(ms / steps);
    }
    await page.mouse.up();
  };
  const debug = () => page.evaluate(() => globalThis.__M0__.debug());
  const hud = () => page.evaluate(() => globalThis.__M0__.hud());
  const layout = () => page.evaluate(() => globalThis.__M0__.layout());
  const saveRaw = () => page.evaluate(() => globalThis.__M0__.saveRaw());
  const shot = async (name) => {
    const buf = await page.screenshot({ path: path.join(OUT, name) });
    return analyzePng(buf);
  };
  const pat = async () => {
    // 与 M0 门禁同一手法：3 个采样点 + 自适应等待，保证 650–900ms 的有效时长
    const from = await toScreen(375, 650);
    const mid = await toScreen(375, 575);
    const to = await toScreen(375, 500);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const t0 = Date.now();
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.move(to.x, to.y);
    const elapsed = Date.now() - t0;
    if (elapsed < 700) await sleep(700 - elapsed);
    await page.mouse.up();
    await sleep(500);
  };
  const answerInterrupt = async () => {
    const st = await debug();
    if (st.status !== 'interrupted') return false;
    const options = st.interruptOptions;
    const idx = options.findIndex((o) => o.correct);
    if (idx < 0) throw new Error('打断弹窗没有正确选项');
    await click(375, 640 + idx * 84 + 36);
    await sleep(220);
    return true;
  };
  return { toScreen, click, drag, debug, hud, layout, saveRaw, shot, pat, answerInterrupt };
}

let mainPage;
try {
  // ================= 第一段：隐私壳 / ScrollView / HUD / 哄睡 / 结算 =================
  const { page, errors } = await openPage();
  mainPage = page;
  const h = helpers(page);

  const bootShot = await h.shot('m1-boot.png');
  const bootDebug = await h.debug();
  push('M1-01', '隐私壳启动（适龄提示 + 隐私 + 拒绝分支）', bootShot.ratio > 0.02 ? 'PASS' : 'FAIL',
    `首屏非背景像素 ${(bootShot.ratio * 100).toFixed(1)}%；screen=${bootDebug.screen}，consented=${bootDebug.consented}`,
    { bootShot, bootDebug });

  // 三屏启动：先过适龄提示，进入隐私页再测滚动
  await h.click(375, 1058);
  await sleep(250);
  const privacyDebug = await h.debug();
  push('M1-01b', '适龄提示 → 隐私政策（三屏第 2 屏）', privacyDebug.stepName === 'privacy' ? 'PASS' : 'FAIL',
    `step=${privacyDebug.step}/${privacyDebug.stepName}`, privacyDebug);

  // ScrollView：drag 隐私正文，偏移必须 >0 且不误触发同意
  const beforeScroll = (await h.debug()).scrollOffset ?? 0;
  await h.drag(375, 800, 375, 640, 500, 10);
  await sleep(200);
  const afterScroll = await h.debug();
  const scrollShot = await h.shot('m1-boot-scroll.png');
  push('M1-02', 'ScrollView：隐私正文可滚动且拖拽不误触', afterScroll.scrollOffset > beforeScroll && afterScroll.screen === 'boot' ? 'PASS' : 'FAIL',
    `滚动偏移 ${beforeScroll} → ${afterScroll.scrollOffset}px（内容高 ${afterScroll.scrollContent}），仍在启动壳`,
    { beforeScroll, afterScroll });

  // 拒绝分支
  await h.click(255, 1156);
  await sleep(250);
  const rejected = await h.debug();
  await h.shot('m1-boot-blocked.png');
  push('M1-03', '拒绝隐私不可进入', rejected.blocked === true && rejected.screen === 'boot' && rejected.consented === false ? 'PASS' : 'FAIL',
    `blocked=${rejected.blocked}，screen=${rejected.screen}，consented=${rejected.consented}`,
    rejected);

  // 隐私同意 → 用户协议 → 进入
  await h.click(375, 1058);
  await sleep(250);
  const agreementDebug = await h.debug();
  push('M1-03b', '隐私同意 → 用户协议（三屏第 3 屏）', agreementDebug.stepName === 'agreement' ? 'PASS' : 'FAIL',
    `step=${agreementDebug.step}/${agreementDebug.stepName}`, agreementDebug);
  await h.click(375, 1058);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
  await sleep(500);
  const homeShot = await h.shot('m1-home.png');
  const layout = await h.layout();
  const hud = await h.hud();
  push('M1-04', 'HUD 五维常驻 + 安全区换算', Object.keys(hud.stats).length === 5 && homeShot.ratio > 0.02 ? 'PASS' : 'FAIL',
    `五维=${Object.keys(hud.stats).join('/')}；safeArea(top=${layout.safeArea.top.toFixed(1)}, bottom=${layout.safeArea.bottom.toFixed(1)})，lowPerf=${layout.lowPerf}`,
    { hud, layout, homeShot });

  // 户外行动卡（T-18）
  await h.click(375, 1088);
  await sleep(220);
  const afterOutdoor = await h.hud();
  const outdoorDebug = await h.debug();
  const outdoorShot = await h.shot('m1-home-outdoor.png');
  push('M1-05', '户外行动卡：精力扣减 + 体魄/心情/亲密 + HUD 飘字',
    afterOutdoor.energy === 80 && afterOutdoor.stats.vitality === hud.stats.vitality + 6 && outdoorDebug.floats > 0 ? 'PASS' : 'FAIL',
    `精力 ${hud.energy}→${afterOutdoor.energy}，体魄 ${hud.stats.vitality}→${afterOutdoor.stats.vitality}，心情 ${hud.stats.mood}→${afterOutdoor.stats.mood}，飘字 ${outdoorDebug.floats} 条`,
    { afterOutdoor, outdoorDebug, outdoorShot });

  // 哄睡 A：教学局（3 下，首次进入必须走教程并结算）
  await h.click(375, 955);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'sleep'", { timeout: 6000 });
  await sleep(300);
  for (let i = 0; i < 3; i++) {
    await h.pat();
    if ((await h.debug()).status === 'interrupted') await h.answerInterrupt();
  }
  await page.waitForFunction("globalThis.__M0__.debug().finished === true", { timeout: 8000 });
  const tutorialDone = await h.debug();
  await h.shot('m1-sleep-tutorial.png');
  push('M1-06a', '教学局 3 下完成并结算', tutorialDone.finished && tutorialDone.progress === 3 ? 'PASS' : 'FAIL',
    `进度 ${tutorialDone.progress}/3，判定 ${tutorialDone.lastVerdict}`, tutorialDone);

  // 结算落盘：energy 80-15=65；亲密/心情增加
  const raw = await h.saveRaw();
  const envelope = JSON.parse(raw);
  const saved = JSON.parse(envelope.b);
  push('M1-07', '结算写档（双缓冲信封 + 数值落盘）',
    saved.energy.value === 65 && saved.stats.bond > 4 && typeof envelope.h === 'string' && envelope.h.length === 8 ? 'PASS' : 'FAIL',
    `存档 energy=${saved.energy.value}，bond=${saved.stats.bond}，mood=${saved.stats.mood}，hash=${envelope.h}，bytes=${raw.length}，tutorialDone=${saved.flags.tutorialDone}`,
    { saved: { energy: saved.energy, stats: saved.stats, node: saved.node, tutorialDone: saved.flags.tutorialDone }, hash: envelope.h });

  await h.click(375, 832);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
  await sleep(500);
  const homeAfter = await h.shot('m1-home-after.png');
  const hudFinal = await h.hud();
  push('M1-08', '结算后回主界面，HUD 刷新一致', hudFinal.energy === 65 && hudFinal.stats.bond === saved.stats.bond ? 'PASS' : 'FAIL',
    `HUD energy=${hudFinal.energy}，bond=${hudFinal.stats.bond}，与存档一致`, { hudFinal, homeAfter });

  // 哄睡 B：完整局 10 下 + 3/6/9 打断（当日已结算，结果弹窗提示 alreadySettled，不重复扣精力）
  await h.click(375, 955);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'sleep'", { timeout: 6000 });
  await sleep(300);
  let interrupts = 0;
  let pats = 0;
  const startedAt = Date.now();
  for (let i = 0; i < 26; i++) {
    const st = await h.debug();
    if (st.finished) break;
    if (st.status === 'interrupted') {
      interrupts += 1;
      const answered = await h.answerInterrupt();
      if (!answered) throw new Error(`第 ${pats} 下后处于打断但无法作答`);
      continue;
    }
    await h.pat();
    pats += 1;
  }
  const doneAt = Date.now();
  const sleepDone = await h.debug();
  const sleepShot = await h.shot('m1-sleep-done.png');
  const elapsedSec = (doneAt - startedAt) / 1000;
  push('M1-06', '哄睡完整局：10 次有效抚摸 + 3/6/9 打断',
    sleepDone.finished === true && sleepDone.progress === 10 && sleepDone.interruptsFired.join(',') === '3,6,9' && sleepDone.particles > 0 ? 'PASS' : 'FAIL',
    `${sleepDone.progress}/10，打断 ${sleepDone.interruptsFired.join('/')}，粒子峰值 ${sleepDone.particles}，低端机=${sleepDone.lowPerf}，实际拖拽 ${pats} 次，耗时 ${elapsedSec.toFixed(1)}s（含答题与截图）`,
    { sleepDone, sleepShot, elapsedSec, interrupts });

  await h.click(375, 832);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
  await sleep(400);
  const energyAfterFull = (await h.hud()).energy;
  push('M1-06b', '当日重复结算不重复扣精力', energyAfterFull === 65 ? 'PASS' : 'FAIL',
    `完整局结束后 energy=${energyAfterFull}（结算幂等 alreadySettled）`, { energyAfterFull });

  // ================= 第二段：切后台暂停倒计时 =================
  await h.click(375, 955);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'sleep'", { timeout: 6000 });
  await sleep(250);
  for (let i = 0; i < 3; i++) {
    await h.pat();
    const st = await h.debug();
    if (st.status === 'interrupted') break;
  }
  const beforeHide = await h.debug();
  const remain0 = beforeHide.interruptRemaining;
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sleep(1200);
  const duringHide = await h.debug();
  // 暂停期间截图：弹窗仍在，倒计时冻结
  await h.shot('m1-sleep-interrupt.png');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const afterShow = await h.debug();
  await sleep(100);
  await h.shot('m1-pause.png');
  push('M1-09', '切后台暂停打断倒计时，切回不扣时间',
    beforeHide.status === 'interrupted' && duringHide.status === 'interrupted' && Math.abs(afterShow.interruptRemaining - remain0) < 300 ? 'PASS' : 'FAIL',
    `暂停前剩余 ${remain0.toFixed(0)}ms；后台 1.2s 后剩余 ${duringHide.interruptRemaining.toFixed(0)}ms（status=${duringHide.status}）；切回 ${afterShow.interruptRemaining.toFixed(0)}ms`,
    { beforeHide, duringHide, afterShow });

  await h.answerInterrupt();
  await h.click(375, 1162);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });

  // ================= 第三段：刷新（模拟杀进程）后存档与同意态恢复 =================
  const beforeReload = await h.hud();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 15000 });
  await sleep(300);
  const reloadDebug = await h.debug();
  const consentKept = reloadDebug.consented === true;
  if (!consentKept) {
    for (let i = 0; i < 3; i++) {
      await h.click(375, 1058);
      await sleep(220);
    }
    await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
    await sleep(300);
  } else {
    // 已同意：启动三屏仍展示，逐屏确认后进入
    for (let i = 0; i < 3; i++) {
      await h.click(375, 1058);
      await sleep(220);
    }
    await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
    await sleep(300);
  }
  const afterReload = await h.hud();
  await h.shot('m1-reload-home.png');
  push('M1-10', '刷新（杀进程）后本地存档与同意态一致',
    afterReload.energy === beforeReload.energy && afterReload.stats.bond === beforeReload.stats.bond ? 'PASS' : 'FAIL',
    `刷新前 energy=${beforeReload.energy}/bond=${beforeReload.stats.bond}；刷新后 energy=${afterReload.energy}/bond=${afterReload.stats.bond}；同意态保留=${consentKept}`,
    { beforeReload, afterReload, consentKept });

  if (errors.length > 0) throw new Error(`运行异常：${errors.join(' | ')}`);
  await page.close();

  // ================= 第四段：低端机降级（粒子减半、判定不变） =================
  const low = await openPage({ lowBench: true });
  const lh = helpers(low.page);
  for (let i = 0; i < 3; i++) {
    await lh.click(375, 1058);
    await sleep(220);
  }
  await low.page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
  await sleep(300);
  const lowLayout = await lh.layout();
  await lh.click(375, 955);
  await low.page.waitForFunction("globalThis.__M0__.debug().screen === 'sleep'", { timeout: 6000 });
  await sleep(250);
  let lowVerdicts = [];
  let firstPatParticles = -1;
  for (let i = 0; i < 3; i++) {
    await lh.pat();
    const st = await lh.debug();
    lowVerdicts.push(st.lastVerdict);
    if (i === 0) firstPatParticles = st.particles;
    if (st.status === 'interrupted') {
      await lh.answerInterrupt();
    }
  }
  const lowState = await lh.debug();
  await lh.shot('m1-low-end.png');
  push('M1-11', '低端机：粒子降级不掉判定',
    lowLayout.lowPerf === true && lowState.lowPerf === true && lowState.progress === 3 && firstPatParticles === 5 && lowState.particles <= 10 && lowVerdicts.every((v) => v === 'ok' || v === 'interrupted') ? 'PASS' : 'FAIL',
    `lowPerf=${lowLayout.lowPerf}，首下粒子 ${firstPatParticles}（高配 10/下，低端 ×0.5），3 次有效抚摸进度 ${lowState.progress}，判定 ${lowVerdicts.join('/')}`,
    { lowLayout, lowState, lowVerdicts, firstPatParticles });
  await low.page.close();
} catch (err) {
  push('X', 'M1 门禁运行异常', 'FAIL', err instanceof Error ? err.message : String(err), { stack: err instanceof Error ? err.stack : null });
} finally {
  await browser.close();
}

const summary = {
  generatedAt: new Date().toISOString(),
  url: URL_BASE,
  engine: 'PixiJS 7.4 + Chromium(swiftshader) + tt 兼容宿主',
  results,
  evidence,
  verdict: results.every((r) => r.status === 'PASS') ? 'PASS' : 'FAIL',
};
await writeFile(path.join(OUT, 'm1-gates.json'), JSON.stringify(summary, null, 2));
console.log(`\n[m1-gates] ${summary.verdict} → reports/m1-gates.json`);
process.exit(summary.verdict === 'PASS' ? 0 : 1);
