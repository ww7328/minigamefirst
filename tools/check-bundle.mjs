#!/usr/bin/env node
/**
 * 产物校验（架构 §11.1）：dist/tt 结构、三件套字段、分包路径、外部依赖残留。
 * 失败退出码 1；warning 不阻断但会写进报告。
 * 事实边界：这里只证明"包结构可交付"，不等于抖音运行时已跑通（见 M0 门禁报告）。
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const i = args.indexOf('--dir');
const DIR = path.resolve(ROOT, i >= 0 ? args[i + 1] : 'dist/tt');

const errors = [];
const warnings = [];
const fail = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

if (!(await exists(DIR))) {
  console.error(`[check-bundle] FAIL：产物目录不存在 ${path.relative(ROOT, DIR)}`);
  process.exit(1);
}

const gameJs = path.join(DIR, 'game.js');
const gameJsonPath = path.join(DIR, 'game.json');
const projectConfigPath = path.join(DIR, 'project.config.json');

for (const f of [gameJs, gameJsonPath, projectConfigPath]) {
  if (!(await exists(f))) fail(`缺少产物文件：${path.basename(f)}`);
}

let js = '';
if (await exists(gameJs)) {
  js = await readFile(gameJs, 'utf8');
  if (js.length < 1000) fail('game.js 体积异常（<1KB），疑似空包');
  // 单文件 IIFE：不允许外链 import/require
  const externalImport = js.match(/\bimport\s*[\w{*"']/g) ?? [];
  const requireCall = js.match(/\brequire\s*\(/g) ?? [];
  if (externalImport.length) fail(`game.js 含 ESM import（${externalImport.length} 处），不是自包含 IIFE`);
  if (requireCall.length) fail(`game.js 含 require() 调用（${requireCall.length} 处），小游戏环境不可用`);
  // 只匹配微信平台 API 名；压缩器可能把内部模块命名为 wx，不能用裸 wx. 判定
  const WX_APIS =
    /\bwx\.(login|request|createInnerAudioContext|createRewardedVideoAd|getSystemInfoSync|getStorageSync|setStorageSync|showToast|saveImageToPhotosAlbum|loadSubpackage|reportAnalytics|onShow|onHide|getSetting|authorize|openSetting)\b/;
  if (WX_APIS.test(js)) fail('game.js 含 wx.* 调用（平台串包）');

  // 宿主全局：允许 "typeof document" 这类探测，裸用要记账
  const nakedDocument = (js.match(/(?<!typeof )(?<![\w.])document\./g) ?? []).length;
  const nakedWindow = (js.match(/(?<!typeof )(?<![\w.])window\./g) ?? []).length;
  if (nakedDocument + nakedWindow > 0) {
    warn(`game.js 含 document./window. ${nakedDocument + nakedWindow} 处，需确认均在 typeof 保护分支内（M0 已人工核对 device/env 探测）`);
  }
}

if (await exists(gameJsonPath)) {
  try {
    const gameJson = JSON.parse(await readFile(gameJsonPath, 'utf8'));
    if (gameJson.deviceOrientation !== 'portrait') fail('game.json deviceOrientation 应为 portrait');
    if (!Array.isArray(gameJson.subpackages)) fail('game.json 缺少 subpackages 数组');
    for (const sub of gameJson.subpackages ?? []) {
      if (!sub.name || !sub.root) fail(`分包声明不完整：${JSON.stringify(sub)}`);
      if (sub.root && !(await exists(path.join(DIR, sub.root)))) fail(`分包目录不存在：${sub.root}`);
    }
  } catch (e) {
    fail(`game.json 解析失败：${e.message}`);
  }
}

if (await exists(projectConfigPath)) {
  try {
    const pc = JSON.parse(await readFile(projectConfigPath, 'utf8'));
    if (!pc.appid) fail('project.config.json 缺少 appid');
    if (pc.compileType !== 'game') fail(`project.config.json compileType 应为 game，实际 ${pc.compileType}`);
    if (typeof pc.appid === 'string' && pc.appid.includes('placeholder')) {
      warn(`appid=${pc.appid} 为占位值，上传前替换为抖音开发者平台 AppID`);
    }
    if (!pc.projectname) warn('project.config.json 缺少 projectname');
  } catch (e) {
    fail(`project.config.json 解析失败：${e.message}`);
  }
}

const files = await walk(DIR);
const totalBytes = (await Promise.all(files.map(async (f) => (await stat(f)).size))).reduce((a, b) => a + b, 0);
const relOf = (f) => path.relative(DIR, f).split(path.sep).join('/');

/** 清单自洽：文件存在、sha256 匹配、目录里没有未登记资源 */
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
async function verifyManifest(manifestPath, label) {
  if (!(await exists(manifestPath))) {
    fail(`${label} 缺少 assets.json`);
    return new Set();
  }
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch (e) {
    fail(`${label} assets.json 解析失败：${e.message}`);
    return new Set();
  }
  if (!Array.isArray(manifest.entries)) {
    fail(`${label} assets.json 缺少 entries 数组`);
    return new Set();
  }
  const declared = new Set();
  for (const entry of manifest.entries) {
    const file = path.join(DIR, entry.path);
    declared.add(entry.path);
    if (!(await exists(file))) {
      fail(`${label} 清单文件缺失：${entry.path}`);
      continue;
    }
    const buf = await readFile(file);
    if (buf.length !== entry.bytes) warn(`${label} ${entry.path} 体积与清单不一致（${buf.length} vs ${entry.bytes}）`);
    if (sha256(buf) !== entry.sha256) fail(`${label} ${entry.path} sha256 不匹配`);
  }
  return declared;
}

const declaredMain = await verifyManifest(path.join(DIR, 'assets', 'assets.json'), '主包');
for (const f of files) {
  const rel = relOf(f);
  if (!rel.startsWith('assets/') || rel === 'assets/assets.json') continue;
  if (rel.endsWith('.map')) continue;
  if (!declaredMain.has(rel)) fail(`主包存在未登记资源：${rel}`);
}

for (const sub of await readdir(path.join(DIR, 'subpackages'), { withFileTypes: true }).catch(() => [])) {
  if (!sub.isDirectory()) continue;
  const dir = path.join(DIR, 'subpackages', sub.name);
  const declared = await verifyManifest(path.join(dir, 'assets.json'), `分包 ${sub.name}`);
  for (const f of await walk(dir)) {
    const rel = relOf(f);
    if (rel.endsWith('/assets.json') || rel.endsWith('.map')) continue;
    if (!declared.has(rel)) fail(`分包 ${sub.name} 存在未登记资源：${rel}`);
  }
}

console.log(`[check-bundle] ${path.relative(ROOT, DIR)}：${files.length} 个文件，合计 ${(totalBytes / 1024).toFixed(1)}KB`);
warnings.forEach((w) => console.warn('[warn] ' + w));
if (errors.length) {
  console.error(`[check-bundle] FAIL（${errors.length} 项）：`);
  errors.forEach((e) => console.error('  - ' + e));
  process.exit(1);
}
console.log(`[check-bundle] OK：三件套齐全、分包路径存在、无外部 import/require、无 wx.*（warnings=${warnings.length}）`);
