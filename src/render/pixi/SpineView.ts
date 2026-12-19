import { Texture } from 'pixi.js';
import { Spine, SkeletonJson, AtlasAttachmentLoader } from '@pixi-spine/runtime-4.1';
import { TextureAtlas } from '@pixi-spine/base';

export interface SpineLoadResult {
  spine: Spine;
  animations: string[];
  version: string;
}

/**
 * Spine 视图（T-22）：只支持 Spine 4.1 JSON + 单页图集（M0 验证范围）。
 * 图集纹理由 TextureCache 提供，避免依赖 @pixi/assets 的 fetch 链路。
 */
export function createSpineView(json: unknown, atlasText: string, texture: Texture, scale = 1): SpineLoadResult {
  let atlas: TextureAtlas | null = null;
  const parser = new TextureAtlas(
    atlasText,
    (_path, loaderFn) => {
      loaderFn(texture.baseTexture as never);
    },
    (obj) => {
      atlas = obj;
    },
  ) as unknown as TextureAtlas;
  atlas = atlas ?? parser;
  const data = new SkeletonJson(new AtlasAttachmentLoader(atlas)).readSkeletonData(json as never);
  const spine = new Spine(data);
  spine.scale.set(scale);
  return {
    spine,
    animations: (data.animations ?? []).map((a: { name: string }) => a.name),
    version: String((data as unknown as { version?: string }).version ?? ''),
  };
}
