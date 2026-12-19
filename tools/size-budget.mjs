#!/usr/bin/env node
/**
 * 抖音包体积门禁（架构 §11.1 / §10.2）：
 * 主包 ≤ 4MB（目标 3.1MB）、单分包 ≤ 3.5MB、总包 ≤ 20MB。
 * 数据全部来自 dist/tt 的真实文件大小，不做估算。
 */
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dirArg = args.indexOf('--dir');
const DIR = path.resolve(ROOT, dirArg >= 0 ? args[dirArg + 1] : 'dist/tt');

const LIMITS = { main: 4, sub: 3.5, total: 20 };

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const files = await walk(DIR);
const subRoot = path.join(DIR, 'subpackages');
const rows = [];
let mainBytes = 0;
let totalBytes = 0;
const subSizes = new Map();

for (const f of files) {
  const size = (await stat(f)).size;
  const rel = path.relative(DIR, f).split(path.sep).join('/');
  totalBytes += size;
  if (rel.startsWith('subpackages/')) {
    const name = rel.split('/')[1] ?? 'unknown';
    subSizes.set(name, (subSizes.get(name) ?? 0) + size);
  } else {
    mainBytes += size;
    rows.push({ file: rel, bytes: size });
  }
}
rows.sort((a, b) => b.bytes - a.bytes);

const kb = (n) => `${(n / 1024).toFixed(1)}KB`;
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)}MB`;
const limit = LIMITS.main * 1024 * 1024;

const lines = [
  `构建时间：${new Date().toISOString()}`,
  `统计目录：${path.relative(ROOT, DIR)}（真实文件体积）`,
  `门禁：主包 ≤ ${LIMITS.main}MB（目标 3.1MB）/ 单分包 ≤ ${LIMITS.sub}MB / 总包 ≤ ${LIMITS.total}MB`,
  '',
  '主包文件：',
  ...rows.slice(0, 12).map((r) => `  ${r.file.padEnd(30)} ${kb(r.bytes).padStart(10)}`),
  rows.length > 12 ? `  ... 其余 ${rows.length - 12} 个文件` : '',
  '',
  `主包合计：${mb(mainBytes)}（上限 ${LIMITS.main}MB 的 ${((mainBytes / limit) * 100).toFixed(1)}%）`,
  ...Array.from(subSizes.entries()).map(([name, size]) => `分包 ${name}：${kb(size)}`),
  `总包合计：${mb(totalBytes)}`,
];

const report = {
  measuredAt: new Date().toISOString(),
  dir: path.relative(ROOT, DIR),
  limits: LIMITS,
  mainBytes,
  mainMB: Number((mainBytes / 1024 / 1024).toFixed(3)),
  mainPercent: Number(((mainBytes / limit) * 100).toFixed(2)),
  subpackages: Object.fromEntries(Array.from(subSizes.entries()).map(([k, v]) => [k, v])),
  totalBytes,
  topFiles: rows.slice(0, 12),
  pass: true,
  verdict: '',
};

let failed = false;
if (mainBytes > limit) {
  failed = true;
  lines.push(`FAIL：主包 ${mb(mainBytes)} 超过 ${LIMITS.main}MB 红线`);
}
for (const [name, size] of subSizes) {
  if (size > LIMITS.sub * 1024 * 1024) {
    failed = true;
    lines.push(`FAIL：分包 ${name} ${kb(size)} 超过 ${LIMITS.sub}MB`);
  }
}
if (totalBytes > LIMITS.total * 1024 * 1024) {
  failed = true;
  lines.push(`FAIL：总包 ${mb(totalBytes)} 超过 ${LIMITS.total}MB`);
}
report.pass = !failed;
report.verdict = failed ? 'FAIL' : mainBytes / 1024 / 1024 > 3.1 ? 'PASS_WITH_WARNING（主包超目标 3.1MB）' : 'PASS';
lines.push(`结论：${report.verdict}`);

await mkdir(path.join(ROOT, 'reports'), { recursive: true });
await writeFile(path.join(ROOT, 'reports', 'size-report.txt'), lines.join('\n') + '\n', 'utf8');
await writeFile(path.join(ROOT, 'reports', 'size-report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(lines.filter(Boolean).join('\n'));
if (failed) process.exit(1);
