import type { Texture } from 'pixi.js';
import type { TextureCache } from '../pixi/TextureCache';

export type SubpackageLoader = (name: string) => Promise<boolean>;

/**
 * 美术资源服务（T-23 的 M2 面）：
 * - 只认清单里的相对路径（assets/art/** 或 subpackages/<name>/art/**）；
 * - 图像异步加载，先到先显示，未就绪时调用方保留程序化色块兜底；
 * - 分包路径先触发 tt.loadSubpackage，失败只记录不假装成功。
 */
export class ArtService {
  private readonly loaded = new Map<string, Texture>();
  private readonly pending = new Map<string, Promise<Texture | null>>();
  private readonly waiting = new Map<string, Array<(tex: Texture) => void>>();
  readonly stats = { requested: 0, loaded: 0, failed: 0 };

  constructor(
    private readonly textures: TextureCache,
    private readonly ensureSubpackage?: SubpackageLoader,
    private readonly warn: (msg: string) => void = (m) => console.warn('[art]', m),
  ) {}

  get(path: string): Texture | null {
    return this.loaded.get(path) ?? null;
  }

  /** 加载成功回调；失败时只 warn，调用方继续用占位绘制 */
  when(path: string, cb: (tex: Texture) => void): void {
    const hit = this.loaded.get(path);
    if (hit) {
      cb(hit);
      return;
    }
    const list = this.waiting.get(path) ?? [];
    list.push(cb);
    this.waiting.set(path, list);
    void this.load(path);
  }

  async load(path: string): Promise<Texture | null> {
    const hit = this.loaded.get(path);
    if (hit) return hit;
    const inflight = this.pending.get(path);
    if (inflight) return inflight;

    this.stats.requested += 1;
    const task = (async () => {
      try {
        if (path.startsWith('subpackages/')) {
          const name = path.split('/')[1] ?? '';
          const ok = await this.ensureSubpackage?.(name);
          if (ok === false) this.warn(`分包 ${name} 未能下载，资源 ${path} 加载会失败`);
        }
        const tex = await this.textures.load(path);
        this.loaded.set(path, tex);
        this.stats.loaded += 1;
        const cbs = this.waiting.get(path) ?? [];
        this.waiting.delete(path);
        for (const cb of cbs) {
          try {
            cb(tex);
          } catch (err) {
            this.warn(`资源回调异常 ${path}: ${(err as Error)?.message ?? err}`);
          }
        }
        return tex;
      } catch (err) {
        this.stats.failed += 1;
        this.warn(`资源加载失败 ${path}: ${(err as Error)?.message ?? err}`);
        const cbs = this.waiting.get(path) ?? [];
        this.waiting.delete(path);
        // 失败不重试，避免每帧刷请求；调用方继续用 fallback
        void cbs;
        return null;
      } finally {
        this.pending.delete(path);
      }
    })();
    this.pending.set(path, task);
    return task;
  }

  preload(paths: string[]): void {
    for (const p of paths) void this.load(p);
  }
}
