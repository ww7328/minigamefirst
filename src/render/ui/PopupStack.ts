import { Container, Graphics } from 'pixi.js';

/** 面板栈：一次只显示一层，遮罩吸收点击（T-23） */
export class PopupStack {
  readonly view = new Container();
  private readonly dim = new Graphics();
  private readonly layers: Container[] = [];

  constructor(width: number, height: number) {
    this.dim.beginFill(0x2b211c, 0.45);
    this.dim.drawRect(0, 0, width, height);
    this.dim.endFill();
    this.dim.eventMode = 'none';
    this.dim.visible = false;
    this.view.addChild(this.dim);
  }

  get depth(): number {
    return this.layers.length;
  }

  push(layer: Container): void {
    this.dim.visible = true;
    this.layers.push(layer);
    this.view.addChild(layer);
  }

  pop(): void {
    const layer = this.layers.pop();
    if (layer) {
      this.view.removeChild(layer);
      layer.destroy({ children: true });
    }
    this.dim.visible = this.layers.length > 0;
  }

  clear(): void {
    while (this.layers.length) this.pop();
  }

  top(): Container | null {
    return this.layers[this.layers.length - 1] ?? null;
  }

  get isOpen(): boolean {
    return this.layers.length > 0;
  }

  /** 遮罩是否命中：弹窗打开时底层按钮不应响应 */
  blocksInput(): boolean {
    return this.layers.length > 0;
  }
}
