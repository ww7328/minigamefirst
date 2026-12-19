#!/usr/bin/env node
/**
 * 抖音小游戏自动预览/上传（tt-minigame-ide-cli / tmg）
 *
 * 设计原则：
 * - 不做静默降级：任何前置条件缺失直接失败并给修复命令；
 * - 不代替用户登录：检测到未登录只提示，不自动拉起交互式登录；
 * - tmg 出错时**退出码仍为 0**（已实测），所以这里靠输出特征判定失败。
 *
 * 用法：
 *   node scripts/deploy-tt.mjs preview [--proxy http://host:port]
 *   node scripts/deploy-tt.mjs upload --version 0.3.0 --changelog "M0"
 *   node scripts/deploy-tt.mjs upload --dry-run        # 只做前置检查
 * 环境变量：TT_APPID（覆盖校验）、TMG_BIN（指定 tmg 路径）、TMG_PROXY（代理）
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist', 'tt');

const args = process.argv.slice(2);
const cmd = (args[0] ?? 'preview').toLowerCase();
const flag = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const has = (name) => args.includes(`--${name}`);

const die = (code, msg, hint) => {
  console.error(`[deploy:tt] ${msg}`);
  if (hint) console.error(`[deploy:tt] 处理：${hint}`);
  process.exit(code);
};

if (!['preview', 'upload'].includes(cmd)) {
  die(2, `未知动作：${cmd}`, '只支持 preview | upload');
}

// 1) 产物
for (const f of ['game.js', 'game.json', 'project.config.json']) {
  if (!existsSync(path.join(DIST, f))) die(3, `缺少产物 ${f}`, '先运行 npm run build:tt');
}

// 2) AppID（抖音平台真实值，占位值不允许上传）
const pc = JSON.parse(await readFile(path.join(DIST, 'project.config.json'), 'utf8'));
const appid = process.env.TT_APPID ?? pc.appid ?? '';
if (!appid || appid.includes('placeholder')) {
  die(
    4,
    `AppID 不可用：${appid || '(空)'}。tmg 会报 "Project Error: 请使用正确的 AppId"`,
    '在抖音开发者平台取 AppID，然后 TT_APPID=ttxxxxxxxxxxxxxxxx npm run build:tt',
  );
}

// 3) tmg 可执行文件
const candidates = [
  process.env.TMG_BIN,
  path.join(ROOT, 'node_modules', '.bin', 'tmg'),
  path.join(ROOT, 'node_modules', 'tt-minigame-ide-cli', 'bin', 'tmg.js'),
];
let tmg = candidates.find((p) => p && existsSync(p));
if (!tmg) {
  const which = spawnSync('which', ['tmg'], { encoding: 'utf8' });
  if (which.status === 0 && which.stdout.trim()) tmg = which.stdout.trim();
}
if (!tmg) {
  die(
    5,
    '未找到 tmg（tt-minigame-ide-cli）',
    'npm i -D tt-minigame-ide-cli@2.1.2  （386 个依赖，约 2MB；也可 npx tt-minigame-ide-cli@2.1.2）',
  );
}

const proxy = flag('proxy', process.env.TMG_PROXY ?? null);
const base = { cwd: DIST, encoding: 'utf8', env: { ...process.env, ...(proxy ? { HTTPS_PROXY: proxy } : {}) } };

console.log(`[deploy:tt] tmg=${tmg}`);
console.log(`[deploy:tt] appid=${appid}${proxy ? ` proxy=${proxy}` : ''}`);

if (has('dry-run')) {
  console.log('[deploy:tt] dry-run：产物与 AppID 检查通过，未调用 tmg（网络/登录未验证）');
  process.exit(0);
}

// 4) 组装命令
const argv = [cmd === 'preview' ? 'preview' : 'upload'];
if (proxy) argv.push('-p', proxy);
const version = flag('version');
const changelog = flag('changelog');
if (cmd === 'upload') {
  if (!version) die(6, 'upload 需要 --version（如 0.3.0）', 'node scripts/deploy-tt.mjs upload --version 0.3.0 --changelog "M0"');
  argv.push('-v', version);
  if (changelog) argv.push('-c', changelog);
  const channel = flag('channel');
  if (channel) argv.push('--channel', channel);
}
const outQr = flag('output', path.join(ROOT, 'reports', `tt-${cmd}-qrcode.png`));
argv.push('-o', outQr);

console.log(`[deploy:tt] 执行：tmg ${argv.join(' ')}`);
const res = spawnSync(tmg, argv, base);
const output = `${res.stdout ?? ''}${res.stderr ?? ''}`;
process.stdout.write(output);

// 5) tmg 的退出码不可信（实测出错仍返回 0），按输出特征判定
const failures = [
  { re: /无 Cookie|请重新登录/, code: 10, msg: '未登录（本机无会话）', hint: '在有图形界面的机器上执行 npx tmg login（手机号+短信验证码），把生成的 ~/.tmg-cli 整个目录带到这台机器；不要手工拼 cookie（已实测无效）' },
  { re: /请使用正确的 AppId/, code: 11, msg: 'AppID 不合法', hint: '检查 TT_APPID 是否为抖音开发者平台真实 AppID' },
  { re: /Login Error|账号或密码错误/, code: 12, msg: '登录失败', hint: 'tmg login（交互式短信登录）后重试' },
  { re: /未找到对应的应用|invalid appid/i, code: 13, msg: '平台侧找不到该 AppID 的应用', hint: '确认 AppID 与账号归属一致' },
  { re: /Project Error/, code: 14, msg: '项目结构被 tmg 拒绝', hint: '确认在 dist/tt 目录、project.config.json 合法' },
  { re: /ECONN|ETIMEDOUT|ENOTFOUND|socket hang up/i, code: 15, msg: '网络不可达', hint: '显式传 --proxy，或换到可直连 developer.toutiao.com 的网络' },
];

for (const f of failures) {
  if (f.re.test(output)) {
    console.error(`[deploy:tt] FAIL：${f.msg}（exit=${res.status}，tmg 出错也返回 0，已按输出判定）`);
    console.error(`[deploy:tt] 处理：${f.hint}`);
    process.exit(f.code);
  }
}
if (res.status !== 0) die(20, `tmg 退出码 ${res.status}`, '查看上面的原始输出');
if (!/上传成功|上传完成|预览|qrcode|二维码/i.test(output)) {
  console.warn('[deploy:tt] 警告：输出中没有成功标记，请人工确认（tmg 输出格式可能随版本变化）');
}
console.log(`[deploy:tt] OK：${cmd}（${outQr}）`);
