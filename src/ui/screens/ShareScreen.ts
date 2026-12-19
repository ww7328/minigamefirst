import { Container, Graphics, Sprite } from '../../render';
import { Button } from '../../render/ui/Button';
import { Label } from '../../render/ui/Label';
import { ART } from '../artKeys';
import { applyButtonSkin } from '../skin';
import { COLORS, LAYOUT } from '../theme';
import { EMOJI_STICKERS, findEmoji } from '../share/emojiSet';
import type { ScreenContext, ScreenLike } from './context';

export type ShareTab = 'emoji' | 'card';

interface Cell {
  id: string;
  rect: { x: number; y: number; w: number; h: number };
  bg: Graphics;
  sprite: Sprite;
  label: Label;
}

const GRID = { cols: 3, cellW: 200, cellH: 180, gap: 16, startX: 59 };

/**
 * 表情包 / 分享卡（T-11）：
 * 预览用 Pixi 贴图，保存走 platform.share（离屏 Canvas 合成 + 相册授权）。
 * 保存结果必须展示：成功 / 授权拒绝 / 其他失败，不允许静默。
 */
export class ShareScreen implements ScreenLike {
  readonly view = new Container();
  private tab: ShareTab;
  private selected = EMOJI_STICKERS[0]?.id ?? 'smug';
  private readonly buttons: Button[] = [];
  private readonly cells: Cell[] = [];
  private readonly emojiLayer = new Container();
  private readonly cardLayer = new Container();
  private readonly emojiPreview = new Sprite();
  private readonly cardPreview = new Sprite();
  private readonly cardEmoji = new Sprite();
  private readonly cardTitle: Label;
  private readonly cardBody: Label;
  private readonly cardFooter: Label;
  private readonly status: Label;
  private readonly saveBtn: Button;
  private saving = false;
  private destroyed = false;
  private lastResult: Record<string, unknown> | null = null;

  constructor(
    private readonly ctx: ScreenContext,
    initial: ShareTab = 'emoji',
  ) {
    this.tab = initial;
    const { app, factory, safeArea, art } = ctx;
    const top = safeArea.top;

    const bg = new Graphics();
    bg.beginFill(COLORS.bg);
    bg.drawRect(0, 0, LAYOUT.width, LAYOUT.height);
    bg.endFill();
    this.view.addChild(bg);
    art.when(ART.bgRoomDay, (tex) => {
      if (this.destroyed) return;
      const s = new Sprite(tex);
      s.width = LAYOUT.width;
      s.height = LAYOUT.height;
      this.view.addChildAt(s, 0);
      bg.visible = false;
    });

    const paper = new Graphics();
    paper.beginFill(0xfffaf3, 0.95);
    paper.drawRoundedRect(24, top + 110, 702, 1166, 34);
    paper.endFill();
    paper.lineStyle(4, 0xe2d3c3, 1);
    paper.drawRoundedRect(24, top + 110, 702, 1166, 34);
    this.view.addChild(paper);

    this.view.addChild(
      new Label(factory, app.text('share.title'), { size: 40, weight: 'bold' }).centerAt(375, top + 72),
    );

    const back = new Button(factory, app.text('share.back'), 40, top + 36, {
      w: 130,
      h: 56,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 22,
    });
    back.onTap(() => ctx.goHome());
    this.buttons.push(back);
    this.view.addChild(back);
    applyButtonSkin(art, back, ART.btnSoft, ART.btnSoftDown, 12);

    const tabEmoji = new Button(factory, app.text('share.tab.emoji'), 60, top + 132, {
      w: 310,
      h: 68,
      bg: COLORS.accent,
      bgPressed: COLORS.accentPressed,
      size: 28,
    });
    tabEmoji.onTap(() => this.switchTab('emoji'));
    this.buttons.push(tabEmoji);
    this.view.addChild(tabEmoji);
    applyButtonSkin(art, tabEmoji, ART.btnPrimary, ART.btnPrimaryDown, 14);

    const tabCard = new Button(factory, app.text('share.tab.card'), 380, top + 132, {
      w: 310,
      h: 68,
      bg: COLORS.panelEdge,
      bgPressed: COLORS.accentPressed,
      color: COLORS.ink,
      size: 28,
    });
    tabCard.onTap(() => this.switchTab('card'));
    this.buttons.push(tabCard);
    this.view.addChild(tabCard);
    applyButtonSkin(art, tabCard, ART.btnSoft, ART.btnSoftDown, 14);

    this.emojiLayer.position.set(0, top + 220);
    this.cardLayer.position.set(0, top + 220);
    this.view.addChild(this.emojiLayer);
    this.view.addChild(this.cardLayer);

    // ---- 表情包：3×3 网格 + 大预览 ----
    EMOJI_STICKERS.forEach((item, i) => {
      const col = i % GRID.cols;
      const row = Math.floor(i / GRID.cols);
      const x = GRID.startX + col * (GRID.cellW + GRID.gap);
      const y = row * (GRID.cellH + GRID.gap);
      const cellBg = new Graphics();
      this.emojiLayer.addChild(cellBg);
      const sprite = new Sprite();
      sprite.anchor.set(0.5);
      sprite.position.set(x + GRID.cellW / 2, y + 78);
      this.emojiLayer.addChild(sprite);
      const label = new Label(factory, app.text(item.textKey), { size: 22, color: COLORS.sub }).centerAt(
        x + GRID.cellW / 2,
        y + 156,
      );
      this.emojiLayer.addChild(label);
      const cell: Cell = { id: item.id, rect: { x, y, w: GRID.cellW, h: GRID.cellH }, bg: cellBg, sprite, label };
      this.cells.push(cell);
      art.when(item.file, (tex) => {
        if (this.destroyed) return;
        sprite.texture = tex;
        const k = 128 / Math.max(tex.width, tex.height);
        sprite.width = tex.width * k;
        sprite.height = tex.height * k;
      });
    });

    const previewBg = new Graphics();
    previewBg.beginFill(0xfffaf3, 0.95);
    previewBg.drawRoundedRect(60, 610, 300, 250, 24);
    previewBg.endFill();
    this.emojiLayer.addChild(previewBg);
    this.emojiPreview.anchor.set(0.5);
    this.emojiPreview.position.set(210, 735);
    this.emojiLayer.addChild(this.emojiPreview);

    const previewHint = new Label(factory, app.text('share.preview'), { size: 22, color: COLORS.sub });
    previewHint.position.set(390, 616);
    this.emojiLayer.addChild(previewHint);
    const caption = new Label(factory, app.text('share.emojiCaption'), {
      size: 24,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 260,
      lineHeight: 34,
    });
    caption.position.set(390, 652);
    this.emojiLayer.addChild(caption);

    this.emojiLayer.visible = this.tab === 'emoji';

    // ---- 分享卡：模板 + 表情 + 三行文案预览 ----
    this.cardPreview.anchor.set(0.5);
    this.cardPreview.position.set(375, 440);
    this.cardPreview.width = 497;
    this.cardPreview.height = 883;
    this.cardLayer.addChild(this.cardPreview);
    this.cardEmoji.anchor.set(0.5);
    this.cardEmoji.position.set(375, 375);
    this.cardEmoji.width = 280;
    this.cardEmoji.height = 280;
    this.cardLayer.addChild(this.cardEmoji);
    this.cardTitle = new Label(factory, app.text('share.cardTitle'), { size: 28, weight: 'bold' })
      .centerAt(375, 116);
    this.cardBody = new Label(factory, app.text('share.cardBody'), {
      size: 22,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 380,
      align: 'center',
      lineHeight: 30,
    });
    this.cardBody.centerAt(375, 638);
    this.cardFooter = new Label(factory, app.text('share.cardFooter', { n: String(this.dayNumber()) }), {
      size: 20,
      color: COLORS.sub,
    }).centerAt(375, 768);
    this.cardLayer.addChild(this.cardTitle, this.cardBody, this.cardFooter);
    this.cardLayer.visible = this.tab === 'card';

    art.when(ART.shareCard, (tex) => {
      if (this.destroyed) return;
      this.cardPreview.texture = tex;
    });
    art.when('subpackages/emoji/art/emoji-smug.png', (tex) => {
      if (this.destroyed) return;
      this.cardEmoji.texture = tex;
    });

    const save = new Button(factory, app.text('share.save'), 240, 1170, {
      w: 270,
      h: 76,
      bg: COLORS.accent,
      bgPressed: COLORS.accentPressed,
      size: 28,
    });
    save.onTap(() => {
      void this.doSave();
    });
    this.buttons.push(save);
    this.saveBtn = save;
    this.view.addChild(save);
    applyButtonSkin(art, save, ART.btnPrimary, ART.btnPrimaryDown, 16);

    this.status = new Label(factory, '', {
      size: 24,
      color: COLORS.sub,
      wordWrap: true,
      wordWrapWidth: 620,
      align: 'center',
      lineHeight: 32,
    });
    this.status.position.set(65, 1256);
    this.view.addChild(this.status);

    this.select(this.selected);
    this.refreshTabButtons();
  }

  private dayNumber(): number {
    const save = this.ctx.app.getSave();
    return Math.max(1, Math.floor((this.ctx.app.now() - save.createdAt) / 86400000) + 1);
  }

  private switchTab(tab: ShareTab): void {
    if (this.tab === tab) return;
    this.tab = tab;
    this.emojiLayer.visible = tab === 'emoji';
    this.cardLayer.visible = tab === 'card';
    this.saveBtn.setText(this.ctx.app.text('share.save'));
    this.status.setContent('');
    this.refreshTabButtons();
  }

  private refreshTabButtons(): void {
    this.paintTabs();
  }

  private paintTabs(): void {
    const [, tabEmoji, tabCard] = this.buttons;
    if (!tabEmoji || !tabCard) return;
    const activeEmoji = this.tab === 'emoji';
    const paint = (
      btn: Button,
      normal: string,
      pressed: string,
      active: boolean,
    ): void => {
      const tex = this.ctx.art.get(normal);
      if (tex) btn.setSkin(tex, this.ctx.art.get(pressed) ?? undefined, 14);
      btn.setLabelColor(active ? '#fffaf2' : COLORS.ink);
      btn.setEnabled(true);
    };
    paint(tabEmoji, activeEmoji ? ART.btnPrimary : ART.btnSoft, activeEmoji ? ART.btnPrimaryDown : ART.btnSoftDown, activeEmoji);
    paint(tabCard, activeEmoji ? ART.btnSoft : ART.btnPrimary, activeEmoji ? ART.btnSoftDown : ART.btnPrimaryDown, !activeEmoji);
  }

  private select(id: string): void {
    this.selected = id;
    const item = findEmoji(id);
    if (item) {
      this.ctx.art.when(item.file, (tex) => {
        if (this.destroyed) return;
        this.emojiPreview.texture = tex;
        const k = 220 / Math.max(tex.width, tex.height);
        this.emojiPreview.width = tex.width * k;
        this.emojiPreview.height = tex.height * k;
      });
    }
    for (const cell of this.cells) {
      cell.bg.clear();
      const on = cell.id === id;
      cell.bg.beginFill(on ? 0xf3d9c4 : 0xfffaf3, 0.95);
      cell.bg.drawRoundedRect(cell.rect.x, cell.rect.y, cell.rect.w, cell.rect.h, 24);
      cell.bg.endFill();
      cell.bg.lineStyle(on ? 6 : 3, on ? COLORS.accent : 0xe2d3c3, 1);
      cell.bg.drawRoundedRect(cell.rect.x, cell.rect.y, cell.rect.w, cell.rect.h, 24);
    }
  }

  private setStatus(key: string): void {
    this.status.setContent(this.ctx.app.text(key));
  }

  private async doSave(): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    this.saveBtn.setEnabled(false);
    this.setStatus('share.saving');
    const { app } = this.ctx;
    const save = app.getSave();
    const item = findEmoji(this.selected);
    try {
      const result =
        this.tab === 'emoji'
          ? await app.platform.share.saveEmoji(save.gender, this.selected, {
              file: item?.file,
              caption: app.text('share.emojiCaption'),
            })
          : await app.platform.share.saveCard(save, 'tpl_sleep', {
              title: app.text('share.cardTitle'),
              body: app.text('share.cardBody'),
              footer: app.text('share.cardFooter', { n: String(this.dayNumber()) }),
              emojiFile: item?.file,
            });
      this.lastResult = {
        ok: result.ok,
        authDenied: Boolean(result.authDenied),
        reason: result.reason ?? null,
        bytes: result.bytes ?? null,
      };
      if (result.ok) {
        this.setStatus('share.saved');
        app.platform.audio.playSfx('chime');
        app.platform.audio.vibrate();
      } else if (result.authDenied) {
        this.setStatus('share.denied');
      } else if (String(result.reason ?? '').includes('不支持')) {
        this.setStatus('share.unsupported');
      } else {
        this.setStatus('share.failed');
      }
    } catch (err) {
      this.lastResult = { ok: false, reason: (err as Error)?.message ?? String(err) };
      this.setStatus('share.failed');
    } finally {
      this.saving = false;
      this.saveBtn.setEnabled(true);
    }
  }

  onDown(p: { x: number; y: number }): void {
    for (const b of this.buttons) {
      if (b.contains(p)) b.press();
      else b.cancel();
    }
    if (this.tab === 'emoji') {
      for (const cell of this.cells) {
        const inCell =
          p.x >= cell.rect.x && p.x <= cell.rect.x + cell.rect.w && p.y >= this.emojiLayer.y + cell.rect.y && p.y <= this.emojiLayer.y + cell.rect.y + cell.rect.h;
        if (inCell) cell.bg.alpha = 0.75;
      }
    }
  }

  onUp(p: { x: number; y: number }): void {
    for (const b of this.buttons) {
      if (b.contains(p)) b.release();
      else b.cancel();
    }
    if (this.tab === 'emoji') {
      for (const cell of this.cells) {
        cell.bg.alpha = 1;
        const x = cell.rect.x;
        const y = this.emojiLayer.y + cell.rect.y;
        if (p.x >= x && p.x <= x + cell.rect.w && p.y >= y && p.y <= y + cell.rect.h) this.select(cell.id);
      }
    }
  }

  debugState(): Record<string, unknown> {
    return {
      tab: this.tab,
      selected: this.selected,
      lastResult: this.lastResult,
      shareStats: (this.ctx.app.platform.share as unknown as { stats?: unknown }).stats ?? null,
      saves: ((globalThis as { __ALBUM_SAVES__?: unknown[] }).__ALBUM_SAVES__ ?? []).length,
    };
  }

  destroy(): void {
    this.destroyed = true;
  }
}
