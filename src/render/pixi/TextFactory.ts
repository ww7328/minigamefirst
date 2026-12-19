import { Text, TextStyle } from 'pixi.js';

export interface LabelStyle {
  size?: number;
  color?: string;
  weight?: 'normal' | 'bold';
  align?: 'left' | 'center' | 'right';
  lineHeight?: number;
  wordWrap?: boolean;
  wordWrapWidth?: number;
}

/** 抖音/微信小游戏与浏览器都不是同一套字体栈，这里统一给一份中文兜底列表 */
export const FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", sans-serif';

/**
 * 文本工厂：只做「样式 + 缓存键」，避免每帧重建纹理（§3.2 / T-22）。
 * 不使用 Pixi 的自动换行与富文本（HUD 明确禁止，§4.4）。
 */
export class TextFactory {
  private readonly measureCanvas: HTMLCanvasElement;
  private readonly measureCtx: CanvasRenderingContext2D | null;

  constructor(canvasFactory: () => HTMLCanvasElement) {
    this.measureCanvas = canvasFactory();
    this.measureCanvas.width = 16;
    this.measureCanvas.height = 16;
    this.measureCtx = this.measureCanvas.getContext('2d');
  }

  style(s: LabelStyle = {}): TextStyle {
    return new TextStyle({
      fontFamily: FONT_STACK,
      fontSize: s.size ?? 28,
      fontWeight: s.weight ?? 'normal',
      fill: s.color ?? '#3b2f2a',
      align: s.align ?? 'left',
      lineHeight: s.lineHeight ?? (s.size ?? 28) * 1.4,
      wordWrap: s.wordWrap ?? false,
      wordWrapWidth: s.wordWrap ? (s.wordWrapWidth ?? 650) : undefined,
      breakWords: true,
      padding: 4,
    });
  }

  create(text: string, s: LabelStyle = {}): Text {
    const style = this.style(s);
    const t = new Text(text, style);
    t.resolution = 2;
    return t;
  }

  /** 与 Text 绘制同一套字体/字号下的真实测量宽（门禁 2 对照用） */
  measure(text: string, s: LabelStyle = {}): { width: number; height: number; font: string } {
    const size = s.size ?? 28;
    const weight = s.weight ?? 'normal';
    const font = `${weight} ${size}px ${FONT_STACK}`;
    if (!this.measureCtx) return { width: 0, height: size * 1.4, font };
    this.measureCtx.font = font;
    const m = this.measureCtx.measureText(text);
    return {
      width: m.width,
      height: (m.actualBoundingBoxAscent ?? size) + (m.actualBoundingBoxDescent ?? 0),
      font,
    };
  }
}
