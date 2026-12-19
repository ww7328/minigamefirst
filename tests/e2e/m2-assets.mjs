#!/usr/bin/env node
/**
 * M2 素材门禁：证明「美术贴图真的渲染、音频文件真的被请求」。
 * 前提：npm run build:web 且预览服务已起（默认 http://127.0.0.1:5173/）。
 * 口径：只认本机 Chromium 实测；真机结论仍未闭环（见 docs/art-audio-assets.md）。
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
  let colors = new Set();
  for (let y = 0; y < png.height; y += 7) {
    for (let x = 0; x < png.width; x += 7) {
      sampled += 1;
      const [r, g, b] = at(x, y);
      if (Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb) > 24) non += 1;
      colors.add(`${r >> 4},${g >> 4},${b >> 4}`);
    }
  }
  return { width: png.width, height: png.height, ratio: sampled ? non / sampled : 0, colors: colors.size };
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

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !t.includes('favicon')) errors.push(t);
  });
  await page.goto(`${URL_BASE}?m2=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 15000 });
  await sleep(300);

  const toScreen = (x, y) => page.evaluate((a, b) => globalThis.__M0__.toScreen(a, b), x, y);
  const click = async (x, y) => {
    const p = await toScreen(x, y);
    await page.mouse.click(p.x, p.y);
  };
  const shot = async (name) => {
    const buf = await page.screenshot({ path: path.join(OUT, name) });
    return analyzePng(buf);
  };
  const resources = async () =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => new URL(e.name).pathname)
        .filter((p) => /\.(png|jpg|jpeg|mp3)$/i.test(p)),
    );

  // 进入主界面
  for (let i = 0; i < 3; i++) {
    await click(375, 1058);
    await sleep(250);
  }
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 6000 });
  await sleep(900);
  const homeShot = await shot('m2-home-art.png');
  const home = await page.evaluate(() => globalThis.__M0__.debug());
  const homeRes = await resources();
  const homeArt = homeRes.filter((p) => p.includes('/assets/art/'));
  push(
    'M2-01',
    '主界面：房间背景 + 婴儿角色贴图替换色块',
    home.art?.loaded >= 4 && homeArt.length >= 3 && homeShot.ratio > 0.02 && homeShot.colors > 12 ? 'PASS' : 'FAIL',
    `art loaded=${home.art?.loaded} failed=${home.art?.failed}；图片请求 ${homeArt.length} 个；首屏非背景 ${(homeShot.ratio * 100).toFixed(1)}%，色阶 ${homeShot.colors}`,
    { home, homeArt, homeShot },
  );

  // 进入哄睡
  await click(375, 955);
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'sleep'", { timeout: 6000 });
  await sleep(900);
  const sleepShot = await shot('m2-sleep-art.png');
  const sleepDebug = await page.evaluate(() => globalThis.__M0__.debug());
  const sleepRes = await resources();
  const audioRes = sleepRes.filter((p) => p.endsWith('.mp3'));
  push(
    'M2-02',
    '哄睡：夜晚房间 + 睡觉角色 + 白噪音默认雨',
    sleepDebug.artLoaded === true && sleepDebug.whiteNoise === 'rain' && sleepShot.colors > 12 ? 'PASS' : 'FAIL',
    `artLoaded=${sleepDebug.artLoaded}，白噪音=${sleepDebug.whiteNoise}，色阶 ${sleepShot.colors}`,
    { sleepDebug, sleepShot },
  );

  push(
    'M2-03',
    '音频文件真实请求（BGM / 白噪音 / 按钮音）',
    audioRes.some((p) => p.includes('bgm/home-loop.mp3')) &&
      audioRes.some((p) => p.includes('white/rain.mp3')) &&
      audioRes.some((p) => p.includes('sfx/tap.mp3'))
      ? 'PASS'
      : 'FAIL',
    `已请求 ${audioRes.length} 个 mp3：${audioRes.map((p) => p.split('/').pop()).join(', ')}`,
    { audioRes },
  );

  // 粒子：拍一下应生成贴图粒子
  const from = await toScreen(375, 650);
  const mid = await toScreen(375, 570);
  const to = await toScreen(375, 495);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.move(to.x, to.y);
  await sleep(720);
  await page.mouse.up();
  await sleep(120);
  const patDebug = await page.evaluate(() => globalThis.__M0__.debug());
  const patShot = await shot('m2-sleep-pat.png');
  push(
    'M2-04',
    '哄睡反馈：轻拍音效 + 心形粒子',
    patDebug.particles > 0 && patShot.colors > 12 ? 'PASS' : 'FAIL',
    `粒子 ${patDebug.particles} 个，判定 ${patDebug.lastVerdict}，色阶 ${patShot.colors}`,
    { patDebug, patShot },
  );

  evidence.errors = errors;
  evidence.finalScreen = patDebug.screen;
  await writeFile(path.join(OUT, 'm2-assets.json'), JSON.stringify({ results, evidence }, null, 2), 'utf8');
  const failed = results.filter((r) => r.status !== 'PASS');
  console.log(`\n[m2-assets] ${results.length - failed.length}/${results.length} PASS`);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
