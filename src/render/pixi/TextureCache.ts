import { BaseTexture, Texture } from 'pixi.js';

/** 平台注入：tt.createImage() / new Image()（render 层不认识 tt） */
export interface HostImage {
  src: string;
  width: number;
  height: number;
  onload: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
  crossOrigin?: string;
}

export type ImageFactory = () => HostImage;
export type CanvasFactory = () => HTMLCanvasElement;

/**
 * 纹理缓存：宿主 Image 先画到离屏 canvas，再由 canvas 建纹理。
 * 原因：Pixi 的 ImageResource 依赖 HTMLImageElement instanceof 判定，
 * 抖音/微信的 Image 不是 DOM 元素，直接 Texture.from 会失败（§3.2）。
 */
export class TextureCache {
  private readonly cache = new Map<string, Texture>();
  private readonly pending = new Map<string, Promise<Texture>>();
  readonly stats = { loaded: 0, failed: 0, bytes: 0 };

  constructor(
    private readonly imageFactory: ImageFactory,
    private readonly canvasFactory: CanvasFactory,
  ) {}

  async load(url: string): Promise<Texture> {
    const hit = this.cache.get(url);
    if (hit) return hit;
    const inflight = this.pending.get(url);
    if (inflight) return inflight;

    const task = new Promise<Texture>((resolve, reject) => {
      const img = this.imageFactory();
      img.onload = () => {
        try {
          const tex = this.fromImage(img);
          this.cache.set(url, tex);
          this.stats.loaded += 1;
          this.stats.bytes += tex.width * tex.height * 4;
          resolve(tex);
        } catch (err) {
          this.stats.failed += 1;
          reject(err);
        } finally {
          this.pending.delete(url);
        }
      };
      img.onerror = (err) => {
        this.stats.failed += 1;
        this.pending.delete(url);
        reject(err ?? new Error(`image load failed: ${url}`));
      };
      img.src = url;
    });
    this.pending.set(url, task);
    return task;
  }

  fromImage(img: HostImage): Texture {
    if (!img.width || !img.height) throw new Error('image has no size');
    const canvas = this.canvasFactory();
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    ctx.drawImage(img as unknown as CanvasImageSource, 0, 0);
    return Texture.from(canvas);
  }

  fromCanvas(canvas: HTMLCanvasElement): Texture {
    return Texture.from(canvas);
  }

  /** 纯色块纹理：M0 没有美术资源，用色块验证管线 */
  solid(color: string, w = 8, h = 8): Texture {
    const key = `solid:${color}:${w}x${h}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const canvas = this.canvasFactory();
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
    }
    const tex = Texture.from(canvas);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * 圆角纯色纹理：九宫格（NineSlice）的占位切图。
   * 画布边长取 radius*2+8，保证四角与中心切片都有有效像素。
   */
  rounded(color: string, radius = 16): Texture {
    const inset = Math.max(2, Math.round(radius));
    const size = inset * 2 + 8;
    const key = `rounded:${color}:${inset}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const canvas = this.canvasFactory();
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(inset, 0);
      ctx.lineTo(size - inset, 0);
      ctx.quadraticCurveTo(size, 0, size, inset);
      ctx.lineTo(size, size - inset);
      ctx.quadraticCurveTo(size, size, size - inset, size);
      ctx.lineTo(inset, size);
      ctx.quadraticCurveTo(0, size, 0, size - inset);
      ctx.lineTo(0, inset);
      ctx.quadraticCurveTo(0, 0, inset, 0);
      ctx.closePath();
      ctx.fill();
    }
    const tex = Texture.from(canvas);
    this.cache.set(key, tex);
    return tex;
  }

  destroy(): void {
    for (const tex of this.cache.values()) {
      const base = tex.baseTexture as BaseTexture;
      base.destroy();
    }
    this.cache.clear();
  }
}
