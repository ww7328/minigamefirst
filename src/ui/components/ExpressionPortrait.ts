import { Container, Graphics, Sprite } from '../../render';
import type { ArtService } from '../../render/assets/art';
import type { ExpressionId } from '../../domain/expression/expression';
import { BABY_FACE } from '../artKeys';

/**
 * 表情头像气泡：12 张表情差分的当前落点。
 * 真实 Spine/分层角色到位后，这个组件只负责「选表情」，不再承担最终表现。
 */
export class ExpressionPortrait extends Container {
  private readonly ring = new Graphics();
  private readonly sprite = new Sprite();
  private current: ExpressionId | null = null;
  private gone = false;
  private readonly size: number;

  constructor(
    private readonly art: ArtService,
    size = 120,
  ) {
    super();
    this.size = size;
    this.ring.beginFill(0xfffaf3, 0.96);
    this.ring.drawCircle(0, 0, size / 2);
    this.ring.endFill();
    this.ring.lineStyle(5, 0xd9a27c, 0.95);
    this.ring.drawCircle(0, 0, size / 2 - 3);
    this.addChild(this.ring);
    this.sprite.anchor.set(0.5);
    this.addChild(this.sprite);
    this.alpha = 0.98;
  }

  setExpression(id: ExpressionId): void {
    if (this.current === id) return;
    this.current = id;
    this.art.when(BABY_FACE(id), (tex) => {
      if (this.gone) return;
      this.sprite.texture = tex;
      const k = (this.size * 0.84) / Math.max(tex.width, tex.height);
      this.sprite.width = tex.width * k;
      this.sprite.height = tex.height * k;
      this.sprite.position.set(0, 0);
    });
  }

  get expression(): ExpressionId | null {
    return this.current;
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this.gone = true;
    super.destroy(options);
  }
}
