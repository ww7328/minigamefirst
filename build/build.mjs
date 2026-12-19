#!/usr/bin/env node
/**
 * 构建流水线（T-24）：esbuild 单文件 + 资源清单 + 抖音三件套 / H5 壳。
 * 用法：node build/build.mjs --target tt|web --mode release|dev
 * 不在产物里造假：所有体积、哈希、清单都来自本次真实构建。
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BUILD_TIME = new Date().toISOString();

const args = process.argv.slice(2);
const getArg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const target = getArg('target', 'tt');
const mode = getArg('mode', 'release');
const appid = process.env.TT_APPID || 'tt-m0-placeholder';
const outRoot = path.join(DIST, target);

if (!['tt', 'web'].includes(target)) throw new Error(`未知 target：${target}`);

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function bundle(entry, outfile, format) {
  const result = await build({
    entryPoints: [path.join(ROOT, entry)],
    outfile,
    bundle: true,
    minify: mode === 'release',
    sourcemap: mode === 'dev' ? 'inline' : false,
    format,
    globalName: format === 'iife' ? undefined : 'HomeForDinner',
    target: ['es2017'],
    platform: 'browser',
    legalComments: 'none',
    define: {
      __BUILD_TIME__: JSON.stringify(BUILD_TIME),
      'process.env.NODE_ENV': JSON.stringify(mode === 'release' ? 'production' : 'development'),
      global: 'globalThis',
    },
    logLevel: 'warning',
    metafile: true,
  });
  return result;
}

/** 资源分组：主包放 L0/L1，分包放幼儿园/表情/相册（架构 §10.2） */
const ART_GROUPS = [
  { dir: 'stage-kg', pkg: 'stage-kg', root: 'subpackages/stage-kg/art' },
  { dir: 'emoji', pkg: 'emoji', root: 'subpackages/emoji/art' },
  { dir: 'album', pkg: 'album', root: 'subpackages/album/art' },
];

function routeArt(rel) {  for (const g of ART_GROUPS) {
    if (rel === g.dir || rel.startsWith(`${g.dir}/`)) {
      return { pkg: g.pkg, dst: `${g.root}/${rel.slice(g.dir.length + 1)}` };
    }
  }
  return { pkg: 'main', dst: `assets/art/${rel}` };
}

/** 资源清单：真实文件 + sha256；主包与分包各自写 assets.json，运行时不猜路径 */
async function buildAssets(outRoot) {
  const assetRoot = path.join(outRoot, 'assets');
  await rm(assetRoot, { recursive: true, force: true });
  await rm(path.join(outRoot, 'subpackages'), { recursive: true, force: true });
  const byPkg = new Map([['main', []]]);

  const addFile = async (from, dst, pkg) => {
    const to = path.join(outRoot, dst);
    await mkdir(path.dirname(to), { recursive: true });
    await copyFile(from, to);
    const buf = await readFile(from);
    const entry = { path: dst, bytes: buf.length, sha256: sha256(buf), bundle: pkg };
    if (!byPkg.has(pkg)) byPkg.set(pkg, []);
    byPkg.get(pkg).push(entry);
  };

  // 配置表：主包
  const configSrc = path.join(ROOT, 'src', 'configs');
  for (const file of await readdir(configSrc)) {
    await addFile(path.join(configSrc, file), `assets/configs/${file}`, 'main');
  }

  // 美术：按分组落到主包/分包
  const artSrc = path.join(ROOT, 'assets', 'art');
  if (await exists(artSrc)) {
    for (const file of await walk(artSrc)) {
      const rel = path.relative(artSrc, file).split(path.sep).join('/');
      if (rel.endsWith('.svg')) continue; // 调试源文件不进包
      const { pkg, dst } = routeArt(rel);
      await addFile(file, dst, pkg);
    }
  }

  // 音频：BGM/音效/白噪音全部主包（§10.1 预算 0.2MB，实际见体积报告）
  const audioSrc = path.join(ROOT, 'assets', 'audio');
  if (await exists(audioSrc)) {
    for (const file of await walk(audioSrc)) {
      const rel = path.relative(audioSrc, file).split(path.sep).join('/');
      if (rel.startsWith('.tmp/')) continue;
      await addFile(file, `assets/audio/${rel}`, 'main');
    }
  }

  // 主包清单
  const main = byPkg.get('main') ?? [];
  await writeFile(path.join(assetRoot, 'assets.json'), JSON.stringify({ version: 'm2', generatedAt: BUILD_TIME, entries: main }, null, 2));

  // 分包清单：写到各自 root 下
  const subpackages = [
    { name: 'common', root: 'subpackages/common/' },
    { name: 'stage-kg', root: 'subpackages/stage-kg/' },
    { name: 'emoji', root: 'subpackages/emoji/' },
    { name: 'album', root: 'subpackages/album/' },
    { name: 'ending', root: 'subpackages/ending/' },
  ];
  for (const sub of subpackages) {
    const dir = path.join(outRoot, sub.root);
    await mkdir(dir, { recursive: true });
    const entries = byPkg.get(sub.name) ?? [];
    await writeFile(path.join(dir, 'assets.json'), JSON.stringify({ version: 'm2', generatedAt: BUILD_TIME, entries }, null, 2));
  }

  const all = [...byPkg.values()].flat();
  await writeFile(
    path.join(ROOT, 'build', 'manifests', 'assets.json'),
    JSON.stringify({ version: 'm2', generatedAt: BUILD_TIME, entries: all }, null, 2),
  );
  await writeFile(
    path.join(ROOT, 'build', 'manifests', 'subpackages.json'),
    JSON.stringify(
      {
        main: 'assets/',
        subpackages: subpackages.map((s) => ({ ...s, files: (byPkg.get(s.name) ?? []).length, bytes: (byPkg.get(s.name) ?? []).reduce((n, e) => n + e.bytes, 0) })),
      },
      null,
      2,
    ),
  );
  return { entries: all, subpackages };
}

/** app.json 与图标随包落地：包内根路径可读，避免提审时“引用了但文件不存在” */
async function copyPlatformAssets(outRoot) {
  await copyFile(path.join(ROOT, 'src', 'configs', 'app.json'), path.join(outRoot, 'app.json'));
  for (const file of ['icon.png', 'splash.png']) {
    const src = path.join(ROOT, file);
    if (!(await exists(src))) throw new Error(`缺少 ${file}：先运行 npm run store:assets 生成提审素材`);
    await copyFile(src, path.join(outRoot, file));
  }
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function buildTt() {
  await rm(outRoot, { recursive: true, force: true });
  await mkdir(outRoot, { recursive: true });

  // 平台入口与商店图标：app.json 引用根路径，必须随包存在
  await copyPlatformAssets(outRoot);

  const outfile = path.join(outRoot, 'game.js');
  const result = await bundle('src/boot.ts', outfile, 'iife');
  const jsSize = (await stat(outfile)).size;

  const assetResult = await buildAssets(outRoot);
  const entries = assetResult.entries;

  // 分包：只放资源，JS 全在主包（§4.3）；目录与 assets.json 由 buildAssets 生成
  const subpackages = assetResult.subpackages;

  const manifest = {
    version: 'm2',
    generatedAt: BUILD_TIME,
    entries,
  };
  await writeFile(
    path.join(ROOT, 'build', 'manifests', 'assets.json'),
    JSON.stringify({ version: 'm2', generatedAt: BUILD_TIME, entries }, null, 2),
  );

  const gameJson = {
    deviceOrientation: 'portrait',
    showStatusBar: false,
    networkTimeout: { request: 6000, connectSocket: 6000, uploadFile: 6000, downloadFile: 6000 },
    subpackages,
    // 抖音小游戏基础库字段：由构建脚本从清单生成，不手写业务字段
    workers: undefined,
  };
  await writeFile(path.join(outRoot, 'game.json'), JSON.stringify(gameJson, null, 2));

  const projectConfig = {
    appid,
    projectname: 'home-for-dinner',
    setting: {
      urlCheck: false,
      es6: true,
      minified: mode === 'release',
      postcss: false,
      autoAudits: false,
      compileHotReLoad: false,
    },
    compileType: 'game',
    libVersion: '3.0.0',
    condition: {},
  };
  await writeFile(path.join(outRoot, 'project.config.json'), JSON.stringify(projectConfig, null, 2));

  // 产物元信息：体积门禁与验收报告直接读它
  await writeFile(
    path.join(outRoot, 'build-meta.json'),
    JSON.stringify(
      {
        target,
        mode,
        builtAt: BUILD_TIME,
        gameJsBytes: jsSize,
        assetsBytes: entries.reduce((s, e) => s + e.bytes, 0),
        entryBytes: result.metafile.outputs[Object.keys(result.metafile.outputs)[0]]?.bytes ?? jsSize,
        appid,
      },
      null,
      2,
    ),
  );
  console.log(`[build] tt → ${path.relative(ROOT, outRoot)}（game.js ${(jsSize / 1024).toFixed(1)}KB，资源 ${entries.length} 项）`);
}

async function buildWeb() {
  await rm(outRoot, { recursive: true, force: true });
  await mkdir(outRoot, { recursive: true });
  await copyPlatformAssets(outRoot);
  const outfile = path.join(outRoot, 'bundle.js');
  await bundle('src/boot.web.ts', outfile, 'iife');
  // 预览壳与抖音产物保持同一套相对路径：assets/** + subpackages/**
  const entries = (await buildAssets(outRoot)).entries;
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no" />
<title>回家吃饭 · M0</title>
<link rel="icon" href="data:," />
<style>html,body{margin:0;height:100%;background:#1f1a17;overflow:hidden}#game-canvas{display:block}</style>
</head>
<body>
<script src="./bundle.js"></script>
</body>
</html>`;
  await writeFile(path.join(outRoot, 'index.html'), html);
  const jsSize = (await stat(outfile)).size;
  await writeFile(
    path.join(outRoot, 'build-meta.json'),
    JSON.stringify({ target, mode, builtAt: BUILD_TIME, bundleBytes: jsSize, assetsBytes: entries.reduce((s, e) => s + e.bytes, 0) }, null, 2),
  );
  console.log(`[build] web → ${path.relative(ROOT, outRoot)}（bundle.js ${(jsSize / 1024).toFixed(1)}KB）`);
}

await (target === 'tt' ? buildTt() : buildWeb());
