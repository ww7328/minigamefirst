import { describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AudioPool, BGM_FILES, SFX_FILES, WHITE_FILES } from '../src/platform/tt/audioAssets';
import { ART, ART_PRELOAD, BABY_FACE, EMOJI } from '../src/ui/artKeys';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 运行时路径 → 仓库源文件路径（分包路径在源目录里带一级分组目录） */
function sourceOf(assetPath: string): string {
  if (assetPath.startsWith('assets/art/')) return path.join(ROOT, assetPath);
  const m = assetPath.match(/^subpackages\/([^/]+)\/art\/(.+)$/);
  if (m) return path.join(ROOT, 'assets', 'art', m[1], m[2]);
  return path.join(ROOT, assetPath);
}

describe('音频资源索引', () => {
  it('每个 key 都有真实文件且非空', () => {
    const files = [...Object.values(SFX_FILES), ...Object.values(BGM_FILES), ...Object.values(WHITE_FILES)];
    expect(files.length).toBe(9 + 1 + 3);
    for (const rel of files) {
      const file = path.join(ROOT, 'assets', 'audio', rel);
      expect(existsSync(file), `缺少音频：${rel}`).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(500);
    }
  });

  it('白噪音固定 3 种（雨/风扇/心跳）', () => {
    expect(Object.keys(WHITE_FILES).sort()).toEqual(['fan', 'heartbeat', 'rain']);
  });
});

describe('AudioPool（4 并发）', () => {
  class Fake {
    destroyed = false;
    constructor(readonly id: number) {}
    destroy(): void {
      this.destroyed = true;
    }
  }

  it('超过上限丢弃最旧并销毁', () => {
    const pool = new AudioPool<Fake>(4);
    const made: Fake[] = [];
    for (let i = 0; i < 5; i++) {
      pool.acquire(`k${i}`, () => {
        const f = new Fake(i);
        made.push(f);
        return f;
      });
    }
    expect(pool.size).toBe(4);
    expect(pool.keys()).toEqual(['k1', 'k2', 'k3', 'k4']);
    expect(made[0].destroyed).toBe(true);
    expect(made[4].destroyed).toBe(false);
    expect(pool.evictions).toBe(1);
  });

  it('创建失败不占位；release 只移除登记', () => {
    const pool = new AudioPool<Fake>(2);
    expect(pool.acquire('x', () => null)).toBeNull();
    expect(pool.size).toBe(0);
    const a = pool.acquire('a', () => new Fake(1));
    pool.release(a);
    expect(pool.size).toBe(0);
    expect(a?.destroyed).toBe(false);
  });
});

describe('美术资源索引', () => {
  it('ART/预加载/表情路径都指向真实文件', () => {
    const paths = [
      ...Object.values(ART),
      ...ART_PRELOAD,
      BABY_FACE('smile'),
      BABY_FACE('cry'),
      EMOJI('smug'),
      EMOJI('beg'),
    ];
    for (const p of paths) {
      const file = sourceOf(p);
      expect(existsSync(file), `缺少美术：${p}（源 ${path.relative(ROOT, file)}）`).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(500);
    }
  });

  it('主包美术不超过 4MB 预算的一半（L0/L1 纪律）', () => {
    const main = Object.values(ART).filter((p) => p.startsWith('assets/art/'));
    const bytes = main.reduce((n, p) => n + statSync(sourceOf(p)).size, 0);
    expect(bytes).toBeLessThan(2 * 1024 * 1024);
  });
});
