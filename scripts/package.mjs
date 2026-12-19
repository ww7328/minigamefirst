#!/usr/bin/env node
/** 打可安装包：dist/tt → release/home-for-dinner-tt-<时间>.zip（含目录内三件套） */
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist', 'tt');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const name = `home-for-dinner-tt-${stamp}.zip`;
const releaseDir = path.join(ROOT, 'release');
await mkdir(releaseDir, { recursive: true });

const entries = await readdir(DIST);
if (entries.length === 0) throw new Error('dist/tt 为空，先跑 npm run build:tt');

execFileSync('zip', ['-qr', path.join(releaseDir, name), '.'], { cwd: DIST });
const size = (await stat(path.join(releaseDir, name))).size;
console.log(`[package] release/${name}（${(size / 1024).toFixed(1)}KB，${entries.length} 个顶层条目）`);
