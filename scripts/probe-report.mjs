#!/usr/bin/env node
/**
 * 真机验收报告生成器：读取 __PROBE__.copyLog() 导出的 JSON，按清单逐项对照。
 * 用法：
 *   node scripts/probe-report.mjs --raw reports/device-probe-raw.json [--device] [--out reports/device-probe.json]
 * --device 表示文件确实来自真机采集；没有该参数时报告只写“H5/未标注”，绝不宣称真机通过。
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const rawPath = path.resolve(ROOT, arg('raw', 'reports/device-probe-raw.json'));
const outPath = path.resolve(ROOT, arg('out', 'reports/device-probe.json'));
const fromDevice = args.includes('--device');

const STEPS = [
  ['launch', '启动与首屏', 'PASS', true],
  ['home_visible', '主界面可见', 'PASS', true],
  ['renderer', '渲染后端（webgl/canvas）', 'PASS|SKIP', true],
  ['subpackage_emoji', 'emoji 分包首次下载', 'PASS', true],
  ['subpackage_stage-kg', 'stage-kg 分包首次下载', 'PASS', true],
  ['subpackage_album', 'album 分包首次下载', 'PASS', true],
  ['emoji_save', '表情包保存到相册', 'PASS', true],
  ['card_save', '分享卡保存到相册', 'PASS', true],
  ['album_page', '相册页导出', 'PASS|SKIP', true],
  ['album_permission', '相册授权允许/拒绝', 'PASS', true],
  ['bg_timer', '切后台计时暂停', 'PASS', true],
  ['analytics_action', '埋点上报', 'PASS', true],
  ['fps', '帧率', 'PASS', true],
  ['textures', '纹理内存', 'PASS', true],
];

const read = async () => {
  try {
    return JSON.parse(await readFile(rawPath, 'utf8'));
  } catch (err) {
    console.error(`[probe-report] 读不到 ${rawPath}`);
    console.error('先在真机控制台执行：await __PROBE__.copyLog()，把 JSON 存成该文件。');
    console.error(String(err));
    process.exit(2);
  }
};

const snap = await read();
const steps = snap.steps ?? {};
const rows = [];
let fails = 0;
let missing = 0;
let manual = 0;

for (const [id, label, expect] of STEPS) {
  const step = steps[id];
  if (!step) {
    missing += 1;
    rows.push({ id, label, expect, actual: '未采集', code: '', note: '必须跑自检或人工标记' });
    continue;
  }
  const expectedOk = expect.split('|').includes(step.status);
  if (!expectedOk) {
    if (step.status === 'PENDING') manual += 1;
    else fails += 1;
  }
  rows.push({ id, label, expect, actual: step.status, code: step.code ?? '', note: step.note ?? '' });
}

const width = rows.reduce((m, r) => Math.max(m, r.label.length), 6);
console.log('\n真机验收对照（来源：' + (fromDevice ? '真机采集' : '未标注真机 / H5') + '）');
console.log(['步骤', '项目', '预期', '实际', '错误码 / 备注'].join(' | '));
console.log('-'.repeat(72));
for (const r of rows) {
  console.log([r.id, r.label, r.expect, r.actual, `${r.code} ${r.note}`.trim()].join(' | '));
}
void width;

const device = snap.device ?? {};
const renderer = snap.renderer ?? {};
const analytics = snap.analytics ?? {};
const report = {
  generatedAt: new Date().toISOString(),
  source: fromDevice ? 'device' : 'h5-or-unlabeled',
  deviceVerified: false,
  probeVersion: snap.version ?? null,
  appVersion: snap.appVersion ?? null,
  platform: snap.platform ?? null,
  device: { model: device.model, system: device.system, benchmark: device.benchmark, benchmarkLevel: device.benchmarkLevel, safeArea: device.safeArea },
  renderer,
  analytics,
  subpackages: snap.subpackages ?? {},
  rows,
  fails,
  missing,
  manual,
  note:
    fails > 0
      ? '存在 FAIL：按错误码排查后重跑，不得勾选通过。'
      : missing > 0
        ? '存在未采集步骤：先跑 __PROBE__.runSelfCheck() 并补齐人工项。'
        : manual > 0
          ? '仍有 PENDING 人工项：完成相册授权与切后台核对后，用 __PROBE__.mark(id,"PASS") 记录。'
          : '全部步骤有明确结论。',
};
report.deviceVerified = fromDevice && fails === 0 && missing === 0 && manual === 0;

await mkdir(path.dirname(outPath), { recursive: true });
await writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');
console.log(`\n[probe-report] FAIL=${fails} 未采集=${missing} 待人工=${manual}`);
console.log(`[probe-report] deviceVerified=${report.deviceVerified ? 'YES' : 'NO'}（未真机采集时恒为 NO）`);
console.log(`[probe-report] 报告：${path.relative(ROOT, outPath)}`);
if (fails > 0 || missing > 0) process.exitCode = 1;
