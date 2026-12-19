#!/usr/bin/env node
/**
 * 依赖边界检查（架构 §4.1 硬规则，CI 卡点）
 *
 * 规则：
 * 1. core/ data/ domain/ 不得 import 'cc'，不得直接使用 tt.* / wx.*
 * 2. core/ data/ domain/ 只能依赖 core 与 platform/interfaces.ts（类型），不得依赖 platform/tt、ui、app
 * 3. tt.* 只允许出现在 platform/tt/*.ts；wx.* 只允许出现在 platform/wx/*.ts
 * 4. platform/wx 只能是 NOT_IMPLEMENTED 占位
 * 5. 反向依赖：data 不得 import ui/app；domain 不得 import app/ui
 *
 * 用法：
 *   node tools/check-imports.mjs               检查
 *   node tools/check-imports.mjs --self-test   临时写入违规文件，断言检查会失败
 */
import { readdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS = path.join(ROOT, 'src');

const IMPORT_RE = /(?:import\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+|require\s*\()\s*['"]([^'"]+)['"]/g;
const TT_USE_RE = /(^|[^.\w])tt\s*\./;
const WX_USE_RE = /(^|[^.\w])wx\s*\./;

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
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function importsOf(src) {
  const list = [];
  for (const m of src.matchAll(IMPORT_RE)) list.push(m[1]);
  return list;
}

export async function scan() {
  const files = await walk(SCRIPTS);
  const errors = [];
  for (const file of files) {
    const rel = path.relative(SCRIPTS, file).split(path.sep).join('/');
    const src = await readFile(file, 'utf8');
    const code = stripComments(src);
    const imports = importsOf(code);
    const inDomain = rel.startsWith('domain/');
    const inData = rel.startsWith('data/');
    const inCore = rel.startsWith('core/');
    const inTt = rel.startsWith('platform/tt/');
    const inWx = rel.startsWith('platform/wx/');
    const inRender = rel.startsWith('render/');
    const pureLayer = inDomain || inData || inCore;

    for (const spec of imports) {
      if (spec === 'cc') {
        errors.push(`${rel}: 禁止 import 'cc'（domain/data/core 必须纯 TS）`);
      }
      if (!inRender && (spec === 'pixi.js' || spec.startsWith('pixi-spine') || spec.startsWith('@pixi/'))) {
        errors.push(`${rel}: 只有 render/* 允许 import ${spec}（架构 §4.1 规则 2）`);
      }
      if (pureLayer && (spec.startsWith('render') || spec.includes('/render/'))) {
        errors.push(`${rel}: 纯逻辑层不得依赖 render（${spec}）`);
      }
      if (pureLayer && (spec.includes('platform/tt') || spec.includes('platform/wx'))) {
        errors.push(`${rel}: 纯逻辑层不得依赖平台实现（${spec}），只允许 platform/interfaces`);
      }
      if (pureLayer && /(^|\/)(ui|app)\//.test(spec)) {
        errors.push(`${rel}: 禁止反向依赖 ${spec}`);
      }
      if (inData && /(^|\/)ui\//.test(spec)) {
        errors.push(`${rel}: data 不得 import ui（${spec}）`);
      }
      if (inDomain && /(^|\/)(ui|app)\//.test(spec)) {
        errors.push(`${rel}: domain 不得 import ui/app（${spec}）`);
      }
    }

    if (!inTt && TT_USE_RE.test(code)) {
      errors.push(`${rel}: tt.* 只能出现在 platform/tt（违反架构 §4.1 规则 2）`);
    }
    if (!inWx && WX_USE_RE.test(code)) {
      errors.push(`${rel}: wx.* 只能出现在 platform/wx（违反架构 §4.1 规则 2）`);
    }

    if (inWx && !src.includes('NOT_IMPLEMENTED')) {
      errors.push(`${rel}: platform/wx 首发只允许空实现 + NOT_IMPLEMENTED`);
    }
  }
  return { files, errors };
}

async function selfTest() {
  const bad = path.join(SCRIPTS, 'domain', '__boundary_violation__.ts');
  await writeFile(
    bad,
    "// self-test fixture\nconst s = tt.getStorageSync('x');\nexport const y = s;\n",
    'utf8',
  );
  let caught = false;
  try {
    const { errors } = await scan();
    caught = errors.some((e) => e.includes('__boundary_violation__'));
  } finally {
    await rm(bad, { force: true });
  }
  if (!caught) {
    console.error('[check-imports] FAIL: 自测未拦截 domain 中的 tt.*');
    process.exit(1);
  }
  console.log('[check-imports] 自测通过：domain 中写 tt.* 会被拦截');
}

const { files, errors } = await scan();
if (process.argv.includes('--self-test')) {
  await selfTest();
}
if (errors.length) {
  console.error(`[check-imports] 发现 ${errors.length} 处边界违规：`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log(`[check-imports] OK：扫描 ${files.length} 个 TS 文件，依赖方向符合架构 §4.1`);
