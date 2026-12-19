#!/usr/bin/env node
/**
 * 配置校验 CLI（CI 卡点）
 * 校验 13 张业务表 + platform.json；任一项失败退出码 1。
 * 运行时 ConfigStore 复用同一套 ConfigValidator，避免“CI 过了、启动挂了”。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateConfigBundle } from '../src/data/ConfigValidator.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_DIR = path.join(ROOT, 'src', 'configs');

const TABLE_FILES = {
  balance: 'balance.json',
  stage: 'stage.json',
  sleep: 'sleep.json',
  book: 'book.json',
  chore: 'chore.json',
  item: 'item.json',
  event: 'event.json',
  dialog: 'dialog.json',
  album: 'album.json',
  outdoor: 'outdoor.json',
  ad: 'ad.json',
  text: 'text.json',
  app: 'app.json',
};

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

export async function loadRaw() {
  const out = {};
  for (const [key, file] of Object.entries(TABLE_FILES)) out[key] = await readJson(path.join(CONFIG_DIR, file));
  out.platform = await readJson(path.join(ROOT, 'src', 'configs', 'platform.json'));
  return out;
}

const target = process.argv.includes('--wx') ? 'wx' : 'tt';
const raw = await loadRaw();
const result = validateConfigBundle(raw, target);

for (const w of result.warnings) console.warn('[warn] ' + w);
if (!result.ok) {
  console.error(`[validate-config] FAIL（target=${target}，${result.errors.length} 项）：`);
  for (const e of result.errors) console.error('  - ' + e);
  process.exit(1);
}
console.log(`[validate-config] OK：14 张表通过（target=${target}，warnings=${result.warnings.length}）`);
