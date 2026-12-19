#!/usr/bin/env node
/**
 * 提审素材生成（可复跑）：icon / splash / 商店截图 / 封面。
 * - icon.png 512×512、splash.png 1080×1920：放到仓库根，build 会打进包内根路径（app.json 引用）
 * - 截图 1080×1920：真实 H5 运行态截屏（主界面/哄睡/共读/表情包），另出 750×1334 版本
 * - 封面 1080×1920：首页实拍 + 排版，不伪造游戏内画面
 * 产物：store/**、icon.png、splash.png、store/manifest.json
 */
import puppeteer from 'puppeteer-core';
import { mkdir, copyFile, writeFile, readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORE = path.join(ROOT, 'store');
const SHOTS = path.join(STORE, 'screenshots');
const URL_BASE = process.env.PREVIEW_URL ?? 'http://127.0.0.1:5173/';
const CHROME = process.env.CHROME_PATH ?? '/opt/google/chrome/chrome';
const FONT = '"Noto Serif CJK SC","Noto Serif CJK","Songti SC",serif';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir(SHOTS, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--allow-file-access-from-files',
  ],
});

const fileUrl = (p) => pathToFileURL(p).href;
const dataUrl = async (p) =>
  `data:${p.endsWith('.png') ? 'image/png' : 'image/jpeg'};base64,${(await readFile(p)).toString('base64')}`;
const roomData = await dataUrl(path.join(ROOT, 'assets/art/bg/baby-room-day.jpg'));

/** 渲染一段 HTML 到固定尺寸 PNG（字体就绪后再截） */
async function renderHtml(html, out, width, height, dpr = 1) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: dpr });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await sleep(150);
  await page.screenshot({ path: out });
  await page.close();
  await ctx.close();
}

const BOWL = `
  <div class="table"></div>
  <div class="bowl"></div>
  <div class="rice"></div>
  <div class="steam s1"></div><div class="steam s2"></div>
  <div class="chop c1"></div><div class="chop c2"></div>
`;

const iconHtml = `<!doctype html><meta charset="utf-8">
<style>
html,body{margin:0;width:512px;height:512px;overflow:hidden;background:#f6ead8;font-family:${FONT}}
.stage{position:absolute;inset:0;background:linear-gradient(#faf1e3,#f1dfc8)}
.sun{position:absolute;left:352px;top:50px;width:96px;height:96px;border-radius:50%;background:#f6b45f;box-shadow:0 0 0 16px rgba(246,180,95,.16)}
.hill{position:absolute;left:-60px;bottom:96px;width:640px;height:210px;border-radius:50%;background:#b9c8a6}
.hill2{position:absolute;left:180px;bottom:80px;width:560px;height:200px;border-radius:50%;background:#a8b992}
.table{position:absolute;left:0;right:0;bottom:0;height:150px;background:#d9a978;box-shadow:inset 0 8px 0 rgba(122,84,54,.18)}
.bowl{position:absolute;left:126px;bottom:158px;width:260px;height:134px;background:#fffaf2;border:8px solid #6b4f3a;border-top:none;border-radius:0 0 140px 140px}
.rice{position:absolute;left:146px;bottom:252px;width:220px;height:74px;background:#fff6e4;border:8px solid #6b4f3a;border-radius:50% 50% 42% 42%}
.steam{position:absolute;width:12px;height:52px;border-radius:50%;border-left:8px solid rgba(107,79,58,.42)}
.steam.s1{left:206px;bottom:342px;transform:rotate(12deg)}
.steam.s2{left:270px;bottom:352px;height:42px;transform:rotate(-14deg)}
.chop{position:absolute;width:8px;height:150px;background:#8a5a3b;border-radius:4px}
.chop.c1{left:356px;bottom:258px;transform:rotate(24deg)}
.chop.c2{left:378px;bottom:252px;height:170px;transform:rotate(18deg)}
.title{position:absolute;left:0;right:0;bottom:34px;text-align:center;font-size:56px;font-weight:700;color:#fff6e4;letter-spacing:4px}
.tag{position:absolute;left:0;right:0;bottom:112px;text-align:center;font-size:20px;color:#fff1da;letter-spacing:6px}
</style>
<div class="stage"><div class="sun"></div><div class="hill"></div><div class="hill2"></div></div>
${BOWL}
<div class="tag">绘本陪伴</div><div class="title">回家吃饭</div>`;

const splashHtml = `<!doctype html><meta charset="utf-8">
<style>
html,body{margin:0;width:1080px;height:1920px;overflow:hidden;font-family:${FONT}}
.bg{position:absolute;inset:0;background:url('${roomData}') center/cover}
.shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(35,26,20,.20),rgba(35,26,20,.10) 40%,rgba(35,26,20,.62))}
.logo{position:absolute;left:50%;top:250px;transform:translateX(-50%);width:210px;height:210px;border-radius:50%;background:rgba(255,250,242,.94);box-shadow:0 18px 50px rgba(60,40,28,.25)}
.logo .sun{position:absolute;left:132px;top:28px;width:56px;height:56px;border-radius:50%;background:#f6b45f}
.logo .hill{position:absolute;left:24px;bottom:42px;width:170px;height:64px;border-radius:50%;background:#b9c8a6}
.logo .table{position:absolute;left:44px;bottom:44px;width:130px;height:14px;background:#d9a978;border-radius:7px}
.logo .bowl{position:absolute;left:64px;bottom:56px;width:92px;height:46px;background:#fffaf2;border:6px solid #6b4f3a;border-top:none;border-radius:0 0 52px 52px}
.logo .rice{position:absolute;left:70px;bottom:96px;width:80px;height:26px;background:#fff6e4;border:6px solid #6b4f3a;border-radius:50%}
.title{position:absolute;left:0;right:0;top:860px;text-align:center;font-size:116px;font-weight:700;color:#fff8ec;letter-spacing:10px;text-shadow:0 10px 30px rgba(30,20,14,.45)}
.sub{position:absolute;left:0;right:0;top:1040px;text-align:center;font-size:40px;color:#ffe9cf;letter-spacing:8px;text-shadow:0 6px 18px rgba(30,20,14,.45)}
.line{position:absolute;left:50%;top:1140px;transform:translateX(-50%);width:180px;height:3px;background:rgba(255,240,220,.65)}
.bottom{position:absolute;left:0;right:0;bottom:180px;text-align:center;font-size:30px;color:#f7e4cd;letter-spacing:6px;text-shadow:0 4px 14px rgba(30,20,14,.5)}
</style>
<div class="bg"></div><div class="shade"></div>
<div class="logo"><div class="sun"></div><div class="hill"></div><div class="table"></div><div class="bowl"></div><div class="rice"></div></div>
<div class="title">回家吃饭</div><div class="sub">把每一天，过成想回去的地方</div><div class="line"></div>
<div class="bottom">哄睡 · 共读 · 相册 · 抖音小游戏</div>`;

const coverHtml = (bg) => `<!doctype html><meta charset="utf-8">
<style>
html,body{margin:0;width:1080px;height:1920px;overflow:hidden;font-family:${FONT}}
.bg{position:absolute;inset:0;background:url('${bg}') center/cover;filter:blur(14px) brightness(.78);transform:scale(1.08)}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(40,28,20,.92) 0%,rgba(40,28,20,.74) 52%,rgba(40,28,20,.42) 100%)}
.title{position:absolute;left:92px;top:600px;font-size:132px;font-weight:700;color:#fff8ec;letter-spacing:8px}
.sub{position:absolute;left:96px;top:800px;font-size:42px;color:#ffe6c8;letter-spacing:5px}
.rule{position:absolute;left:100px;top:900px;width:160px;height:4px;background:#f2b25f}
.item{position:absolute;left:100px;font-size:34px;color:#f6e7d6;letter-spacing:3px}
.i1{top:1010px}.i2{top:1090px}.i3{top:1170px}
.badge{position:absolute;left:100px;bottom:220px;padding:16px 28px;border:2px solid rgba(255,240,220,.55);border-radius:999px;font-size:26px;color:#ffe9cf;letter-spacing:4px}
.mark{position:absolute;right:90px;bottom:200px;width:150px;height:150px;border-radius:50%;background:rgba(255,250,242,.92)}
.mark .sun{position:absolute;left:96px;top:18px;width:38px;height:38px;border-radius:50%;background:#f6b45f}
.mark .bowl{position:absolute;left:40px;bottom:36px;width:70px;height:36px;background:#fffaf2;border:5px solid #6b4f3a;border-top:none;border-radius:0 0 40px 40px}
.mark .rice{position:absolute;left:45px;bottom:68px;width:60px;height:20px;background:#fff6e4;border:5px solid #6b4f3a;border-radius:50%}
</style>
<div class="bg"></div><div class="shade"></div>
<div class="title">回家吃饭</div><div class="sub">绘本底 · 表情包魂 的育儿陪伴</div><div class="rule"></div>
<div class="item i1">· 触摸哄睡，白天与夜晚都有回应</div>
<div class="item i2">· 共读、家务与记忆锚点，慢慢长大</div>
<div class="item i3">· 1080P 相册，把今天留下来</div>
<div class="badge">抖音小游戏 · 适龄 8+</div>
<div class="mark"><div class="sun"></div><div class="bowl"></div><div class="rice"></div></div>`;

/** 真实运行态截屏：走正常三屏启动，不注入假画面 */
async function captureGame() {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 540, height: 960, deviceScaleFactor: 2 });
  const boot = async () => {
    await page.goto(URL_BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction('globalThis.__M0__ && globalThis.__M0__.ready === true', { timeout: 20000 });
    await sleep(300);
    const layout = await page.evaluate(() => globalThis.__M0__.layout());
    const top = layout.safeArea.top ?? 0;
    const click = async (x, y) => {
      const p = await page.evaluate((a, b) => globalThis.__M0__.toScreen(a, b), x, y);
      await page.mouse.click(p.x, p.y);
      await sleep(220);
    };
    await click(375, 1058); // 适龄：继续
    await click(375, 1058); // 隐私：同意
    await click(375, 1058); // 协议：同意并进入
    await page.waitForFunction("globalThis.__M0__.debug().screen === 'home'", { timeout: 8000 });
    await sleep(700);
    return { click, top };
  };

  let { click } = await boot();
  await page.screenshot({ path: path.join(SHOTS, '01-home-1080x1920.png') });
  await click(375, 955); // 哄睡
  await sleep(1200);
  await page.screenshot({ path: path.join(SHOTS, '02-sleep-1080x1920.png') });

  ({ click } = await boot());
  await click(640, 226 + (await page.evaluate(() => globalThis.__M0__.layout().safeArea.top ?? 0)));
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'growth'", { timeout: 8000 });
  await sleep(300);
  await click(210, 370 + (await page.evaluate(() => globalThis.__M0__.layout().safeArea.top ?? 0)));
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'book'", { timeout: 8000 });
  await sleep(300);
  await click(585, 242 + (await page.evaluate(() => globalThis.__M0__.layout().safeArea.top ?? 0)));
  await sleep(1700);
  // 翻两页，让气泡与累计知识出现在截图里
  await click(550, 999 + (await page.evaluate(() => globalThis.__M0__.layout().safeArea.top ?? 0)));
  await sleep(1650);
  await click(550, 999 + (await page.evaluate(() => globalThis.__M0__.layout().safeArea.top ?? 0)));
  await sleep(500);
  await page.screenshot({ path: path.join(SHOTS, '03-book-1080x1920.png') });

  ({ click } = await boot());
  await click(225, 1184); // 表情包
  await page.waitForFunction("globalThis.__M0__.debug().screen === 'share'", { timeout: 8000 });
  await sleep(900);
  await page.screenshot({ path: path.join(SHOTS, '04-emoji-1080x1920.png') });

  await ctx.close();
}

const mm = (p) => {
  const b = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', p]).toString().trim();
  return { width: Number(b.split('x')[0]), height: Number(b.split('x')[1]) };
};

await renderHtml(iconHtml, path.join(STORE, 'icon-512.png'), 512, 512);
await renderHtml(iconHtml, path.join(STORE, 'icon-1024.png'), 512, 512, 2);
await renderHtml(splashHtml, path.join(STORE, 'splash-1080x1920.png'), 1080, 1920);
// 根路径图标：build 前置依赖（app.json 引用），先落地再打包
await copyFile(path.join(STORE, 'icon-512.png'), path.join(ROOT, 'icon.png'));
await copyFile(path.join(STORE, 'splash-1080x1920.png'), path.join(ROOT, 'splash.png'));

if (process.argv.includes('--only-brand')) {
  console.log('[store] 仅生成 icon/splash（引导构建用）');
  await browser.close();
  process.exit(0);
}

await captureGame();
await renderHtml(
  coverHtml(await dataUrl(path.join(SHOTS, '01-home-1080x1920.png'))),
  path.join(STORE, 'cover-1080x1920.png'),
  1080,
  1920,
);

// 750×1334 备用尺寸（平台/后台对尺寸有不同要求时直接取用）
for (const name of ['01-home', '02-sleep', '03-book', '04-emoji']) {
  const src = path.join(SHOTS, `${name}-1080x1920.png`);
  const dst = path.join(SHOTS, `${name}-750x1334.png`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', 'scale=750:1334:flags=lanczos', dst]);
}

// 根路径图标已在前面写入（build 依赖）
const files = [];
for (const rel of [
  'icon-512.png',
  'icon-1024.png',
  'splash-1080x1920.png',
  'cover-1080x1920.png',
  ...['01-home', '02-sleep', '03-book', '04-emoji'].flatMap((n) => [`screenshots/${n}-1080x1920.png`, `screenshots/${n}-750x1334.png`]),
]) {
  const abs = path.join(STORE, rel);
  const buf = await readFile(abs);
  files.push({ path: `store/${rel}`, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), ...mm(abs) });
}

await writeFile(
  path.join(STORE, 'manifest.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), source: 'H5 预览实拍 + 程序化排版', files }, null, 2),
);
console.log(`[store] ${files.length} 个文件`);
for (const f of files) console.log(`  ${f.path} ${f.width}x${f.height} ${(f.bytes / 1024).toFixed(1)}KB`);

await browser.close();
