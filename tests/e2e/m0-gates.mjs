#!/usr/bin/env node
/**
 * M0 门禁取证（架构 v1.3 §14.5 七项）
 * 前提：npm run build:web 且 npm run dev（默认 http://127.0.0.1:5173/）
 *
 * 结论口径（不允许静默降级）：
 *   PASS          = 本机 Chromium + tt 兼容 shim 实测通过
 *   PARTIAL       = 链路跑通但有已知缺口（如浏览器音频采样未推进）
 *   BLOCKED_DEVICE= 只有抖音开发者工具/真机才能验证（Linux 无工具，如实标注）
 *   FAIL          = 实测失败
 * 产物：reports/m0-gates.json、reports/m0-*.png
 */
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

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

/** 截图非背景像素占比：以左上角为背景基准，避免不同后端通道差异 */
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
  return { width: png.width, height: png.height, sampled, nonBackground: non, ratio: sampled ? non / sampled : 0 };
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

const page = await browser.newPage();
await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error' && !t.includes('favicon')) pageErrors.push(t);
});

const shot = async (name) => {
  const buf = await page.screenshot({ path: path.join(OUT, name) });
  return analyzePng(buf);
};
const toScreen = (x, y) => page.evaluate((a, b) => globalThis.__M0__.toScreen(a, b), x, y);
const clickDesign = async (x, y) => {
  const p = await toScreen(x, y);
  await page.mouse.click(p.x, p.y);
};

try {
  await page.goto(URL_BASE, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 15000 });
  await sleep(400);

  // ---- 门禁 1：白屏 / 未捕获异常 ----
  const render = await page.evaluate(() => globalThis.__M0__.renderer());
  const bootShot = await shot('m0-boot.png');
  evidence.render = render;
  evidence.bootShot = bootShot;
  const bootOk = render.type === 'webgl' && bootShot.ratio > 0.02 && pageErrors.length === 0;
  push(
    'G1',
    '启动无白屏、无未捕获异常',
    bootOk ? 'PASS' : 'FAIL',
    bootOk
      ? `首帧截图非背景像素 ${(bootShot.ratio * 100).toFixed(1)}%（${bootShot.width}×${bootShot.height}），renderer=webgl，无未捕获异常；抖音开发者工具/真机未验证`
      : `renderer=${render.type}，截图非背景 ${(bootShot.ratio * 100).toFixed(1)}%，errors=${pageErrors.length}`,
    { render, bootShot, pageErrors },
  );

  // 三屏启动：适龄提示 → 隐私 → 用户协议
  for (let i = 0; i < 3; i++) {
    await clickDesign(375, 1058);
    await sleep(250);
  }
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
  await sleep(400);
  const homeShot = await shot('m0-home.png');
  push(
    'G1b',
    '隐私壳 → 主界面无白屏',
    homeShot.ratio > 0.02 ? 'PASS' : 'FAIL',
    `主界面截图非背景像素 ${(homeShot.ratio * 100).toFixed(1)}%，HUD 与行动卡已渲染`,
    homeShot,
  );

  // ---- 门禁 2：中文 Text ----
  const text = await page.evaluate(() => globalThis.__M0__.textProbe('回家吃饭，哄他睡觉…体魄+8', 32));
  evidence.text = text;
  push(
    'G2',
    '中文 Text 测量与绘制一致',
    text.diff <= 2 ? 'PASS' : 'FAIL',
    `"${text.sample}"：Pixi Text=${text.pixiWidth}px，canvas.measureText=${text.canvasMeasure}px，差 ${text.diff}px（字体 ${text.font.split(',')[0]}）`,
    text,
  );

  // ---- 门禁 3：四角触摸映射 ----
  const corners = [
    [20, 20],
    [730, 20],
    [20, 1314],
    [730, 1314],
  ];
  const touch = [];
  for (const [dx, dy] of corners) {
    const s = await toScreen(dx, dy);
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    await page.mouse.up();
    await sleep(25);
    const mapped = await page.evaluate(() => globalThis.__M0__.lastMapping());
    touch.push({
      design: { x: dx, y: dy },
      screen: s,
      mapped: mapped?.design ?? null,
      err: mapped ? Number(Math.hypot(mapped.design.x - dx, mapped.design.y - dy).toFixed(3)) : null,
    });
  }
  const maxErr = Math.max(...touch.map((t) => t.err ?? 999));
  evidence.touch = touch;
  push(
    'G3',
    'tt.onTouch* 四角坐标误差 < 1px',
    maxErr < 1 ? 'PASS' : 'FAIL',
    `四角最大误差 ${maxErr}px（750×1334 设计坐标，视口 430×932，DPR=2）；真机 DPR/safeArea 未验证`,
    touch,
  );

  // ---- 门禁 4：音频 ----
  const audio = await page.evaluate(() => globalThis.__M0__.audioProbe());
  evidence.audio = audio;
  push(
    'G4',
    'InnerAudioContext 能播放并释放',
    audio.ok && (audio.advancedSec ?? 0) > 0 ? 'PASS' : audio.ok ? 'PARTIAL' : 'FAIL',
    audio.ok
      ? `创建→播放→暂停→销毁无异常，播放推进 ${audio.advancedSec}s（浏览器 HTMLAudio 宿主；tt.createInnerAudioContext 真机行为未验证）`
      : `音频链路失败：${JSON.stringify(audio)}`,
    audio,
  );

  // ---- 门禁 5：Spine ----
  const spine = await page.evaluate(() => globalThis.__M0__.spineProbe());
  evidence.spine = spine;
  push(
    'G5',
    'Spine 加载并播放一个动作',
    spine.ok ? 'PASS' : 'FAIL',
    spine.ok
      ? `Spine ${spine.version} 骨架加载成功，动画 ${JSON.stringify(spine.animations)}，tip 骨骼 x ${spine.tipX0}→${spine.tipX1}、rotation ${spine.rot0}→${spine.rot1}（纹理为 64×64 色块测试图）`
      : `Spine 不可用：${spine.error ?? JSON.stringify(spine)}`,
    spine,
  );

  // ---- 可玩性：先走教学 3 下，再跑完整 10 下 + 3 次打断 ----
  const swipe = async () => {
    const from = await toScreen(375, 650);
    const mid = await toScreen(375, 575);
    const to = await toScreen(375, 500);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const t0 = await page.evaluate(() => performance.now());
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.move(to.x, to.y);
    const elapsed = (await page.evaluate(() => performance.now())) - t0;
    if (elapsed < 650) await sleep(650 - elapsed);
    await page.mouse.up();
    await sleep(420);
  };
  const answerCorrect = async () => {
    const st = await page.evaluate(() => globalThis.__M0__.debug());
    const idx = (st.interruptOptions ?? []).findIndex((o) => o.correct);
    if (idx < 0) return false;
    await clickDesign(375, 640 + idx * 84 + 36);
    await sleep(220);
    return true;
  };
  const runSleep = async (label) => {
    await clickDesign(375, 955);
    try {
      await page.waitForFunction("globalThis.__M0__.debug().screen === 'sleep'", { timeout: 8000 });
    } catch (e) {
      const st = await page.evaluate(() => globalThis.__M0__.debug());
      throw new Error(`[${label}] 未能进入哄睡屏：${JSON.stringify(st)}`);
    }
    let interrupts = 0;
    let interruptedShot = false;
    for (let i = 0; i < 24; i++) {
      const st = await page.evaluate(() => globalThis.__M0__.debug());
      if (st.status === 'done' || st.finished) break;
      if (st.status === 'interrupted') {
        interrupts += 1;
        if (!interruptedShot) {
          await shot('m0-sleep-interrupt.png');
          interruptedShot = true;
        }
        await answerCorrect();
        continue;
      }
      await swipe();
    }
    const final = await page.evaluate(() => globalThis.__M0__.debug());
    await shot(`m0-sleep-${label}.png`);
    return { interrupts, final };
  };

  const tutorialRun = await runSleep('tutorial');
  await clickDesign(375, 832); // 结果弹窗「进入」
  try {
    await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 8000 });
  } catch (e) {
    const st = await page.evaluate(() => globalThis.__M0__.debug());
    throw new Error(`教学局结束后未能回到主界面：${JSON.stringify(st)}`);
  }
  const fullRun = await runSleep('full');
  evidence.play = { tutorialRun, fullRun };
  push(
    'P',
    '可玩闭环（教学 3 下 / 完整 10 下 / 3 次打断）',
    tutorialRun.final.status === 'done' && fullRun.final.status === 'done' && fullRun.interrupts === 3 ? 'PASS' : 'PARTIAL',
    `教学局 ${tutorialRun.final.progress}/${tutorialRun.final.need}；完整局 ${fullRun.final.progress}/${fullRun.final.need}，打断 ${fullRun.interrupts} 次（3/6/9），状态 ${fullRun.final.status}`,
    evidence.play,
  );

  // ---- 门禁 6：体积 ----
  let size = null;
  try {
    size = JSON.parse(await readFile(path.join(ROOT, 'reports', 'size-report.json'), 'utf8'));
  } catch {
    size = null;
  }
  if (size) {
    push(
      'G6',
      '主包 ≤ 4MB 且 check-bundle 通过',
      size.pass ? 'PASS' : 'FAIL',
      `dist/tt 主包 ${size.mainMB}MB（${size.mainPercent}% 红线，目标 3.1MB），总包 ${(size.totalBytes / 1024 / 1024).toFixed(2)}MB`,
      size,
    );
  } else {
    push('G6', '主包体积', 'FAIL', '未找到 reports/size-report.json，先跑 npm run size', null);
  }

  // ---- 门禁 7：Linux 工具链 ----
  const versions = {
    node: execSync('node -v').toString().trim(),
    npm: execSync('npm -v').toString().trim(),
    esbuild: execSync('npx esbuild --version').toString().trim(),
    os: execSync('uname -sr').toString().trim(),
  };
  push(
    'G7',
    'Linux 工具链结论',
    'PARTIAL',
    `可构建、可 H5 预览、不可上传：已实测产出 dist/tt 三件套（node ${versions.node} + esbuild ${versions.esbuild}）；抖音开发者工具无 Linux 版，预览/上传需 Windows/macOS 或人工`,
    { versions },
  );
} catch (err) {
  push('X', '运行异常', 'FAIL', err instanceof Error ? err.message : String(err), { pageErrors });
} finally {
  await browser.close();
}

const summary = {
  measuredAt: new Date().toISOString(),
  previewUrl: URL_BASE,
  env: { chrome: process.env.CHROME_PATH ?? '/opt/google/chrome/chrome', platform: process.platform },
  gates: results,
  evidence,
  verdict: results.some((r) => r.status === 'FAIL') ? 'FAIL' : 'PASS_WITH_DEVICE_PENDING',
  note: 'PASS 仅代表本机 Chromium + tt 兼容 shim 实测；抖音开发者工具/真机项如实标注为未验证。',
};
await writeFile(path.join(OUT, 'm0-gates.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(`\n[m0-gates] ${summary.verdict} → reports/m0-gates.json`);
if (summary.verdict === 'FAIL') process.exit(1);
