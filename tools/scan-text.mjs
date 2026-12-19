#!/usr/bin/env node
/**
 * 文本扫描（架构 §14 任务 10 / T-17）
 * 1. 占位符只允许 {child}{call}{ta}{name}{n}
 * 2. byGender 必须男女双写且占位符集合一致
 * 3. 对话只允许写 textKey，不允许直接写中文
 * 4. 输出可核查的台词条数与性别条目数
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_DIR = path.join(ROOT, 'src', 'configs');
const PLACEHOLDERS = new Set(['child', 'call', 'ta', 'name', 'n']);

const text = JSON.parse(await readFile(path.join(CONFIG_DIR, 'text.json'), 'utf8'));
const dialog = JSON.parse(await readFile(path.join(CONFIG_DIR, 'dialog.json'), 'utf8'));
const entries = text.entries ?? {};
const keys = new Set(Object.keys(entries));
const errors = [];

function checkPlaceholders(value, pathName) {
  for (const m of String(value).matchAll(/\{([^}]*)\}/g)) {
    if (!PLACEHOLDERS.has(m[1])) errors.push(`${pathName}: 非法占位符 {${m[1]}}`);
  }
}
function placeholderSet(value) {
  return [...String(value).matchAll(/\{([^}]*)\}/g)].map((m) => m[1]).sort().join(',');
}

let gendered = 0;
for (const [key, entry] of Object.entries(entries)) {
  if (typeof entry === 'string') {
    checkPlaceholders(entry, key);
    continue;
  }
  if (!entry || typeof entry !== 'object' || typeof entry.zh !== 'string') {
    errors.push(`${key}: 必须是字符串或 {zh, byGender?}`);
    continue;
  }
  checkPlaceholders(entry.zh, `${key}.zh`);
  if (entry.byGender !== undefined) {
    gendered++;
    const { boy, girl } = entry.byGender;
    if (typeof boy !== 'string' || typeof girl !== 'string') {
      errors.push(`${key}: byGender 必须同时提供 boy/girl`);
      continue;
    }
    checkPlaceholders(boy, `${key}.boy`);
    checkPlaceholders(girl, `${key}.girl`);
    if (placeholderSet(boy) !== placeholderSet(girl)) {
      errors.push(`${key}: 男女版本占位符不一致（${placeholderSet(boy)} vs ${placeholderSet(girl)}）`);
    }
  }
}

let lines = 0;
for (const d of dialog.dialogs ?? []) {
  for (const line of d.lines ?? []) {
    lines++;
    if (/[\u4e00-\u9fa5]/.test(line)) errors.push(`dialog.${d.id}: 台词必须写 textKey，不能直接写中文（${line}）`);
    else if (!keys.has(line)) errors.push(`dialog.${d.id}: 文本键不存在（${line}）`);
  }
  for (const c of d.choices ?? []) {
    if (!keys.has(c.textKey)) errors.push(`dialog.${d.id}.choice.${c.id}: 文本键不存在（${c.textKey}）`);
  }
}

const summary = {
  textEntries: Object.keys(entries).length,
  genderEntries: gendered,
  dialogs: (dialog.dialogs ?? []).length,
  dialogLines: lines,
  errors,
};
console.log(JSON.stringify(summary, null, 2));

if (errors.length > 0) {
  console.error(`[scan-text] FAIL：${errors.length} 处文本问题`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log(`[scan-text] OK：${summary.textEntries} 条文本，${gendered} 条性别双写，${summary.dialogLines} 行对话`);
