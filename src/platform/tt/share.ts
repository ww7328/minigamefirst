import type { AlbumSharePayload, Gender, ShareService } from '../interfaces';
import type { SaveV1 } from '../../data/SaveSchema';
import { composeAlbumPage, composeEmoji, composeShareCard, type ExportResult } from './album';
import { getTT } from './tt';

/**
 * 相册/分享（T-11）：合成与保存全部在 album.ts，这里只做结果记账。
 * 调用方必须读 ok/authDenied/reason 给用户反馈，不得假设保存成功。
 */
export class TtShareService implements ShareService {
  readonly stats = { emoji: 0, card: 0, denied: 0, failed: 0, lastReason: '', lastCode: '' };
  /** 最近一次导出结果：真机验收探针直接读它 */
  lastResult: ExportResult | null = null;

  private record(result: ExportResult): ExportResult {
    this.lastResult = result;
    if (result.ok) {
      // 计数在调用处区分表情/卡片
    } else if (result.authDenied) {
      this.stats.denied += 1;
      this.stats.lastReason = result.reason ?? 'authDenied';
      this.stats.lastCode = result.code ?? 'AUTH_DENIED';
    } else {
      this.stats.failed += 1;
      this.stats.lastReason = result.reason ?? 'failed';
      this.stats.lastCode = result.code ?? 'SAVE_FAILED';
    }
    return result;
  }

  async saveEmoji(
    gender: Gender,
    emojiId: string,
    opts?: { caption?: string; file?: string },
  ): Promise<ExportResult> {
    const result = this.record(await composeEmoji(gender, emojiId, opts));
    if (result.ok) this.stats.emoji += 1;
    return result;
  }

  async saveCard(
    save: SaveV1,
    templateId: string,
    opts?: { title?: string; body?: string; footer?: string; emojiFile?: string },
  ): Promise<ExportResult> {
    const result = this.record(await composeShareCard(save, templateId, opts));
    if (result.ok) this.stats.card += 1;
    return result;
  }

  async saveAlbum(payload: AlbumSharePayload): Promise<ExportResult> {
    const result = this.record(await composeAlbumPage(payload));
    if (result.ok) this.stats.card += 1;
    return result;
  }

  share(payload: { title: string; imageUrl?: string; query?: string; channel?: 'video' | 'image' }): void {
    const tt = getTT();
    if (typeof tt?.shareAppMessage !== 'function') return;
    try {
      // 抖音只保证基础分享；imageUrl 需为宿主可读路径，失败不阻断玩法
      tt.shareAppMessage({ title: payload.title, imageUrl: payload.imageUrl, query: payload.query });
    } catch {
      /* 分享失败不抛给业务 */
    }
  }
}
