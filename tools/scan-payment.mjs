#!/usr/bin/env node
/**
 * 支付能力扫描（提审前卡点，技术 8.4）
 * 包内不得出现任何支付 API 调用；广告 API 仅允许 platform/tt。
 * 扫描源码与构建产物，命中即失败。
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = ['src', 'dist'];
const TEXT_EXT = new Set(['.ts', '.js', '.mjs', '.json', '.html', '.css']);

const PAY_PATTERNS = [
  /\brequestPayment\b/,
  /\bchooseWXPay\b/,
  /\bpaySign\b/,
  /\bcreatePayment\b/,
  /\bgamePayment\b/,
  /\bInAppPurchase\b/,
  /\biap\b/,
  /\bwxpay\b/i,
  /\balipay\b/i,
  /\brequestGamePayment\b/,
];

async function walk(dir) {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (TEXT_EXT.has(path.extname(e.name))) out.push(p);
  }
  return out;
}

const hits = [];
for (const target of TARGETS) {
  for (const file of await walk(path.join(ROOT, target))) {
    const src = await readFile(file, 'utf8');
    const lines = src.split('\n');
    lines.forEach((line, i) => {
      for (const re of PAY_PATTERNS) {
        if (re.test(line)) {
          hits.push({
            file: path.relative(ROOT, file).split(path.sep).join('/'),
            line: i + 1,
            pattern: re.source,
          });
          break;
        }
      }
    });
  }
}

if (hits.length > 0) {
  console.error(`[scan-payment] FAIL：发现 ${hits.length} 处支付能力痕迹：`);
  for (const h of hits.slice(0, 30)) console.error(`  - ${h.file}:${h.line} (${h.pattern})`);
  process.exit(1);
}
console.log('[scan-payment] OK：源码与构建产物未发现支付 API');
