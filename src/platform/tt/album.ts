import type { SaveV1 } from '../../data/SaveSchema';
import type { Gender } from '../interfaces';
import { loadSubpackage } from './subpackage';
import { getTT } from './tt';

/**
 * 相册导出（T-11）：离屏 Canvas 2D 合成 → 临时文件/DataURL → tt.saveImageToPhotosAlbum。
 * 合成与保存都只走宿主 API，H5 预览由 web shim 提供同一套实现（同一代码路径）。
 * 真机结论待验：tt Canvas 的 toTempFilePath、scope.album 授权文案、保存失败码。
 */

export const CARD_TEMPLATE = 'subpackages/album/art/share-card-1080x1920.jpg';
export const CARD_SIZE = { width: 1080, height: 1920 } as const;

export const EMOJI_FILES: Record<string, string> = {
  smug: 'subpackages/emoji/art/emoji-smug.png',
  guilty: 'subpackages/emoji/art/emoji-guilty.png',
  'fake-sleep': 'subpackages/emoji/art/emoji-fake-sleep.png',
  breakdown: 'subpackages/emoji/art/emoji-breakdown.png',
  stubborn: 'subpackages/emoji/art/emoji-stubborn.png',
  'sneaky-eat': 'subpackages/emoji/art/emoji-sneaky-eat.png',
  perfunctory: 'subpackages/emoji/art/emoji-perfunctory.png',
  confused: 'subpackages/emoji/art/emoji-confused.png',
  beg: 'subpackages/emoji/art/emoji-beg.png',
};

export type AlbumErrorCode =
  | 'NO_HOST'
  | 'CANVAS_UNAVAILABLE'
  | 'CTX_UNAVAILABLE'
  | 'TEMPLATE_LOAD_FAILED'
  | 'EMOJI_LOAD_FAILED'
  | 'SUBPACKAGE_FAILED'
  | 'EXPORT_FAILED'
  | 'AUTH_DENIED'
  | 'SAVE_UNSUPPORTED'
  | 'SAVE_FAILED';

export interface ExportResult {
  ok: boolean;
  path?: string;
  authDenied?: boolean;
  reason?: string;
  bytes?: number;
  /** 可读错误码：真机日志与验收清单按它判定失败类型 */
  code?: AlbumErrorCode;
}

/** 失败统一出口：控制台保留可检索的 `[album] code=...` 行 */
function fail(
  code: AlbumErrorCode,
  reason: string,
  extra: Partial<ExportResult> = {},
): ExportResult {
  console.warn(`[album] code=${code} reason=${reason}`);
  return { ok: false, code, reason, ...extra };
}

interface HostImage {
  src: string;
  width: number;
  height: number;
  onload: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
}

type HostCanvas = HTMLCanvasElement & {
  toTempFilePath?: (opts: {
    fileType?: string;
    quality?: number;
    success?: (res: { tempFilePath: string }) => void;
    fail?: (err: unknown) => void;
  }) => void;
};

function createCanvas(): HostCanvas | null {
  const host = getTT();
  const canvas = host?.createCanvas?.() as HostCanvas | undefined;
  if (canvas) return canvas;
  if (typeof document !== 'undefined') return document.createElement('canvas') as HostCanvas;
  return null;
}

function createImage(): HostImage | null {
  const host = getTT();
  const img = host?.createImage?.() as HostImage | undefined;
  if (img) return img;
  if (typeof Image !== 'undefined') return new Image() as unknown as HostImage;
  return null;
}

function loadImage(path: string): Promise<HostImage> {
  return new Promise((resolve, reject) => {
    const img = createImage();
    if (!img) {
      reject(new Error('宿主不支持 createImage'));
      return;
    }
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`图片加载失败：${path}（${String(e ?? '')}）`));
    img.src = path;
  });
}

/** 分包资源先触发下载；H5 预览无 API 时直接放行 */
async function ensureAssetReady(path: string): Promise<void> {
  if (!path.startsWith('subpackages/')) return;
  const name = path.split('/')[1] ?? '';
  const ok = await loadSubpackage(name);
  if (!ok) throw new Error(`SUBPACKAGE_FAILED:${name}`);
}

function callHost(
  host: Record<string, unknown>,
  name: string,
  params: Record<string, unknown>,
): Promise<{ ok: boolean; res?: Record<string, unknown>; err?: unknown; unsupported?: boolean }> {
  const fn = host[name];
  if (typeof fn !== 'function') return Promise.resolve({ ok: false, unsupported: true });
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean, payload: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      resolve({ ok, ...(ok ? { res: payload } : { err: payload }) });
    };
    try {
      (fn as (o: Record<string, unknown>) => void).call(host, {
        ...params,
        success: (res: Record<string, unknown>) => done(true, res ?? {}),
        fail: (err: unknown) => done(false, (err ?? {}) as Record<string, unknown>),
      });
    } catch (err) {
      done(false, { errMsg: String(err) });
    }
  });
}

/** 导出为临时文件（抖音）或 DataURL（H5 兜底） */
function canvasToPath(canvas: HostCanvas, host: Record<string, unknown>): Promise<ExportResult> {
  if (typeof canvas.toTempFilePath === 'function') {
    return new Promise((resolve) => {
      try {
        canvas.toTempFilePath?.({
          fileType: 'jpg',
          quality: 0.92,
          success: (res) => resolve({ ok: true, path: res.tempFilePath }),
          fail: (err) => resolve(fail('EXPORT_FAILED', String((err as { errMsg?: string })?.errMsg ?? err))),
        });
      } catch (err) {
        resolve(fail('EXPORT_FAILED', String(err)));
      }
    });
  }
  if (typeof canvas.toDataURL === 'function') {
    try {
      const url = canvas.toDataURL('image/jpeg', 0.92);
      if (url.startsWith('data:image/')) {
        return Promise.resolve({ ok: true, path: url, bytes: Math.round((url.length * 3) / 4) });
      }
      return Promise.resolve(fail('EXPORT_FAILED', 'toDataURL 未返回图片数据'));
    } catch (err) {
      return Promise.resolve(fail('EXPORT_FAILED', String(err)));
    }
  }
  void host;
  return Promise.resolve(fail('EXPORT_FAILED', '宿主 canvas 不支持导出'));
}

/** 相册权限：先读 getSetting，明确拒绝才 authorize；仍失败则标记 authDenied */
async function ensureAlbumPermission(host: Record<string, unknown>): Promise<{ granted: boolean; denied: boolean }> {
  if (!host.getSetting) return { granted: true, denied: false };
  const setting = await callHost(host, 'getSetting', {});
  if (!setting.ok) return { granted: true, denied: false };
  const auth = (setting.res?.authSetting ?? {}) as Record<string, boolean | undefined>;
  const scope = auth['scope.album'] ?? auth['scope.writePhotosAlbum'];
  if (scope !== false) return { granted: true, denied: false };
  if (!host.authorize) return { granted: false, denied: true };
  const authRes = await callHost(host, 'authorize', { scope: 'scope.album' });
  if (authRes.ok) return { granted: true, denied: false };
  // 拒绝后给一次「去设置」机会：openSetting 返回后重新读权限，仍拒绝才算真拒绝
  if (host.openSetting) {
    const opened = await callHost(host, 'openSetting', {});
    if (opened.ok) {
      const recheck = await callHost(host, 'getSetting', {});
      const again = (recheck.res?.authSetting ?? {}) as Record<string, boolean | undefined>;
      if ((again['scope.album'] ?? again['scope.writePhotosAlbum']) !== false) {
        return { granted: true, denied: false };
      }
    }
  }
  return { granted: false, denied: true };
}

/** 保存到相册：权限 → 保存 → 失败分类（授权拒绝 / 其他失败），都返回可展示的原因 */
export async function saveCanvasToAlbum(canvas: HostCanvas): Promise<ExportResult> {
  const host = getTT() as Record<string, unknown> | null;
  if (!host) return fail('NO_HOST', '无宿主环境');
  const exported = await canvasToPath(canvas, host);
  if (!exported.ok || !exported.path) return exported;

  const perm = await ensureAlbumPermission(host);
  if (!perm.granted) return fail('AUTH_DENIED', 'authDenied', { authDenied: true, path: exported.path });

  if (!host.saveImageToPhotosAlbum) {
    return fail('SAVE_UNSUPPORTED', '宿主不支持 saveImageToPhotosAlbum', { path: exported.path });
  }
  const saved = await callHost(host, 'saveImageToPhotosAlbum', { filePath: exported.path });
  if (saved.ok) return { ok: true, path: exported.path, bytes: exported.bytes };
  const msg = String((saved.err as { errMsg?: string })?.errMsg ?? saved.err ?? 'saveFailed');
  if (/auth|deny|denied|permission/i.test(msg)) {
    return fail('AUTH_DENIED', msg, { authDenied: true, path: exported.path });
  }
  return fail('SAVE_FAILED', msg, { path: exported.path });
}

const FONT = '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';

function drawContain(
  ctx: CanvasRenderingContext2D,
  img: HostImage,
  cx: number,
  cy: number,
  maxW: number,
  maxH: number,
): void {
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img as unknown as CanvasImageSource, cx - w / 2, cy - h / 2, w, h);
}

export interface EmojiExportOptions {
  caption?: string;
  file?: string;
}

/** 表情包导出：1080×1080 奶油底 + 720 表情 + 一行配文 */
export async function composeEmoji(gender: Gender, emojiId: string, opts: EmojiExportOptions = {}): Promise<ExportResult> {
  void gender; // 男女共用同一批表情（皮肤差分待真人资产）
  const file = opts.file ?? EMOJI_FILES[emojiId];
  if (!file) return fail('EMOJI_LOAD_FAILED', `未知表情：${emojiId}`);
  const canvas = createCanvas();
  if (!canvas) return fail('CANVAS_UNAVAILABLE', '无法创建画布');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fail('CTX_UNAVAILABLE', '2d context 不可用');

  ctx.fillStyle = '#f7efe4';
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.fillStyle = '#efe0cd';
  ctx.fillRect(60, 60, 960, 960);
  ctx.fillStyle = '#fffaf3';
  ctx.fillRect(76, 76, 928, 928);

  try {
    await ensureAssetReady(file);
    const img = await loadImage(file);
    drawContain(ctx, img, 540, 500, 760, 720);
  } catch (err) {
    const message = (err as Error).message ?? String(err);
    return fail(message.startsWith('SUBPACKAGE_FAILED') ? 'SUBPACKAGE_FAILED' : 'EMOJI_LOAD_FAILED', `表情图加载失败：${message}`);
  }

  if (opts.caption) {
    ctx.fillStyle = '#3b2f2a';
    ctx.font = `600 46px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(opts.caption, 540, 968, 860);
  }
  return saveCanvasToAlbum(canvas);
}

export interface CardExportOptions {
  title?: string;
  body?: string;
  footer?: string;
  emojiFile?: string;
}

/** 分享卡导出：1080×1920 模板 + 表情 + 标题/配文/落款 */
export async function composeShareCard(save: SaveV1, templateId: string, opts: CardExportOptions = {}): Promise<ExportResult> {
  void templateId; // 当前只有一张模板；多模板时按 id 映射到 album 分包文件
  const canvas = createCanvas();
  if (!canvas) return fail('CANVAS_UNAVAILABLE', '无法创建画布');
  canvas.width = CARD_SIZE.width;
  canvas.height = CARD_SIZE.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fail('CTX_UNAVAILABLE', '2d context 不可用');

  try {
    await ensureAssetReady(CARD_TEMPLATE);
    const bg = await loadImage(CARD_TEMPLATE);
    ctx.drawImage(bg as unknown as CanvasImageSource, 0, 0, CARD_SIZE.width, CARD_SIZE.height);
    if (opts.emojiFile) {
      await ensureAssetReady(opts.emojiFile);
      const emoji = await loadImage(opts.emojiFile);
      drawContain(ctx, emoji, 540, 820, 700, 700);
    }
  } catch (err) {
    const message = (err as Error).message ?? String(err);
    return fail(message.startsWith('SUBPACKAGE_FAILED') ? 'SUBPACKAGE_FAILED' : 'TEMPLATE_LOAD_FAILED', `模板加载失败：${message}`);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#3b2f2a';
  ctx.font = `bold 56px ${FONT}`;
  ctx.fillText(opts.title ?? save.childName, 540, 262, 700);

  if (opts.body) {
    ctx.fillStyle = '#7a6a5f';
    ctx.font = `34px ${FONT}`;
    const lines = wrapText(ctx, opts.body, 720).slice(0, 2);
    lines.forEach((line, i) => ctx.fillText(line, 540, 1390 + i * 52, 760));
  }
  ctx.fillStyle = '#7a6a5f';
  ctx.font = `28px ${FONT}`;
  ctx.fillText(opts.footer ?? save.childName, 540, 1672, 720);

  return saveCanvasToAlbum(canvas);
}

export interface AlbumPageOptions {
  templateId: string;
  layout: string;
  node: number;
  title: string;
  body: string;
  footer: string;
  childName: string;
}

/**
 * 相册页导出（T-11）：同一张纸底，按 layout 参数化版式。
 * polaroid = 白卡居中；wide = 左右窄留白 + 左对齐。
 * 只接收 domain 白名单字段，不读存档原文。
 */
export async function composeAlbumPage(opts: AlbumPageOptions): Promise<ExportResult> {
  const canvas = createCanvas();
  if (!canvas) return fail('CANVAS_UNAVAILABLE', '无法创建画布');
  canvas.width = CARD_SIZE.width;
  canvas.height = CARD_SIZE.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fail('CTX_UNAVAILABLE', '2d context 不可用');

  try {
    await ensureAssetReady(CARD_TEMPLATE);
    const bg = await loadImage(CARD_TEMPLATE);
    ctx.drawImage(bg as unknown as CanvasImageSource, 0, 0, CARD_SIZE.width, CARD_SIZE.height);
  } catch (err) {
    const message = (err as Error).message ?? String(err);
    return fail(message.startsWith('SUBPACKAGE_FAILED') ? 'SUBPACKAGE_FAILED' : 'TEMPLATE_LOAD_FAILED', `相册模板加载失败：${message}`);
  }

  const wide = opts.layout === 'wide';
  const padX = wide ? 96 : 150;
  const titleY = wide ? 300 : 330;
  const bodyY = wide ? 1300 : 1330;
  const align: CanvasTextAlign = wide ? 'left' : 'center';
  const cx = wide ? padX : CARD_SIZE.width / 2;
  const maxW = CARD_SIZE.width - padX * 2;

  ctx.textAlign = align;
  ctx.fillStyle = '#3b2f2a';
  ctx.font = `bold 58px ${FONT}`;
  ctx.fillText(opts.title, cx, titleY, maxW);

  ctx.fillStyle = '#7a6a5f';
  ctx.font = `36px ${FONT}`;
  const lines = wrapText(ctx, opts.body, maxW).slice(0, 3);
  lines.forEach((line, i) => ctx.fillText(line, cx, bodyY + i * 56, maxW));

  ctx.fillStyle = '#a08c7c';
  ctx.font = `28px ${FONT}`;
  ctx.fillText(opts.footer, cx, 1660, maxW);

  ctx.fillStyle = '#b9a696';
  ctx.font = `26px ${FONT}`;
  ctx.fillText(opts.childName, cx, 1712, maxW);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#c0ab99';
  ctx.font = `bold 30px ${FONT}`;
  ctx.fillText(`DAY ${opts.node}`, CARD_SIZE.width - 84, 150);

  return saveCanvasToAlbum(canvas);
}

/** 简易按宽度断行（中文按字符，英文按词） */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const chars = [...text];
  const lines: string[] = [];
  let line = '';
  for (const ch of chars) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}
