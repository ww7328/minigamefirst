import type { Texture } from '../render';
import type { ArtService } from '../render/assets/art';
import type { Button } from '../render/ui/Button';

/**
 * 按钮贴图皮肤：普通/按下两张到位后一起替换，避免只换一半导致闪烁。
 * 加载失败时保留 Button 自带的纯色圆角底（不阻塞操作）。
 */
export function applyButtonSkin(
  art: ArtService,
  button: Button,
  normal: string,
  pressed?: string,
  inset = 28,
): void {
  let normalTex: Texture | null = null;
  let pressedTex: Texture | null = null;
  const apply = (): void => {
    if (normalTex) button.setSkin(normalTex, pressedTex ?? undefined, inset);
  };
  art.when(normal, (tex) => {
    normalTex = tex;
    apply();
  });
  if (pressed) {
    art.when(pressed, (tex) => {
      pressedTex = tex;
      apply();
    });
  }
}
