import type { HostImage, ImageFactory, CanvasFactory } from '../pixi/TextureCache';

/**
 * 资源清单：build 阶段生成 dist/tt/assets/assets.json（sha256 + 分包归属）。
 * 运行时只读清单，不猜路径；缺失即报错，不静默降级。
 */
export interface AssetEntry {
  path: string;
  bytes: number;
  sha256: string;
  bundle: string;
}

export interface AssetManifest {
  version: string;
  generatedAt: string;
  entries: AssetEntry[];
}

export function parseManifest(raw: unknown): AssetManifest {
  const m = raw as Partial<AssetManifest> | null;
  if (!m || typeof m !== 'object' || !Array.isArray(m.entries)) throw new Error('assets.json 结构不合法');
  return { version: String(m.version ?? '0'), generatedAt: String(m.generatedAt ?? ''), entries: m.entries };
}

export function resolveAsset(manifest: AssetManifest, path: string): AssetEntry {
  const hit = manifest.entries.find((e) => e.path === path);
  if (!hit) throw new Error(`资源不在清单中：${path}`);
  return hit;
}

export interface AssetLoaderOptions {
  manifest: AssetManifest;
  imageFactory: ImageFactory;
  canvasFactory: CanvasFactory;
  readJson: (path: string) => Promise<unknown>;
  warn?: (msg: string) => void;
}

/** 轻量加载器：清单校验 + JSON 读取；纹理走 TextureCache（由调用方注入） */
export class AssetLoader {
  private readonly verified = new Set<string>();

  constructor(private readonly opts: AssetLoaderOptions) {}

  get manifest(): AssetManifest {
    return this.opts.manifest;
  }

  async json<T>(path: string): Promise<T> {
    const entry = resolveAsset(this.opts.manifest, path);
    this.verified.add(entry.path);
    return (await this.opts.readJson(path)) as T;
  }

  async image(path: string): Promise<HostImage> {
    const entry = resolveAsset(this.opts.manifest, path);
    this.verified.add(entry.path);
    const img = this.opts.imageFactory();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = (e) => reject(e ?? new Error(`load failed: ${path}`));
      img.src = path;
    });
    return img;
  }

  get verifiedCount(): number {
    return this.verified.size;
  }
}
