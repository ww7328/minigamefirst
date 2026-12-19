import { Container, Text } from 'pixi.js';
import type { TextFactory, LabelStyle } from '../pixi/TextFactory';

/** 文本组件：换文案只改 text，不重建纹理（T-23） */
export class Label extends Container {
  readonly text: Text;

  constructor(
    factory: TextFactory,
    content: string,
    style: LabelStyle = {},
  ) {
    super();
    this.text = factory.create(content, style);
    this.addChild(this.text);
  }

  setContent(content: string): void {
    if (this.text.text !== content) this.text.text = content;
  }

  get content(): string {
    return this.text.text;
  }

  setColor(color: string): void {
    this.text.style.fill = color;
  }

  centerAt(x: number, y: number): this {
    this.position.set(x - this.text.width / 2, y - this.text.height / 2);
    return this;
  }
}
