import type { RenderApp } from '../pixi/App';
import type { GestureAttempt, Sample } from '../../domain/sleep/sleepJudge';
import type { HostTouchPoint, TouchSource } from '../../platform/interfaces';

export type RawTouch = HostTouchPoint;

export interface PointerEvent extends Sample {
  id: number;
}

export type TapHandler = (p: PointerEvent) => void;

/**
 * 输入路由：宿主坐标 → 设计坐标；自研命中，不依赖 Pixi EventSystem（§3.2）。
 * 同一时刻只跟踪一个手势（多点触控留给 M1 的滚动容器）。
 */
export class InputRouter {
  private readonly downHandlers: Array<(p: PointerEvent) => void> = [];
  private readonly upHandlers: Array<(p: PointerEvent) => void> = [];
  private readonly moveHandlers: Array<(p: PointerEvent) => void> = [];
  private readonly gestureHandlers: Array<(g: GestureAttempt) => void> = [];

  private tracking: { down: Sample; moves: Sample[] } | null = null;
  private lastMapped: { raw: { x: number; y: number }; design: { x: number; y: number } } | null = null;

  constructor(
    private readonly view: RenderApp,
    private readonly source: TouchSource,
  ) {}

  start(): void {
    this.source.onStart((p) => {
      const d = this.map(p);
      this.tracking = { down: d, moves: [] };
      this.downHandlers.forEach((h) => h({ ...d, id: p.id }));
    });
    this.source.onMove((p) => {
      const d = this.map(p);
      if (this.tracking) this.tracking.moves.push(d);
      this.moveHandlers.forEach((h) => h({ ...d, id: p.id }));
    });
    this.source.onEnd((p) => {
      const d = this.map(p);
      const g = this.tracking;
      this.tracking = null;
      if (g) this.gestureHandlers.forEach((h) => h({ down: g.down, moves: g.moves, up: d }));
      this.upHandlers.forEach((h) => h({ ...d, id: p.id }));
    });
    this.source.onCancel(() => {
      this.tracking = null;
    });
  }

  /** 门禁 3 用：同一次坐标换算既给 UI 也给测量 */
  map(p: { x: number; y: number; t?: number }): Sample {
    const design = this.view.toDesign(p.x, p.y);
    this.lastMapped = { raw: { x: p.x, y: p.y }, design };
    return { x: design.x, y: design.y, t: p.t ?? Date.now() };
  }

  getLastMapping(): { raw: { x: number; y: number }; design: { x: number; y: number } } | null {
    return this.lastMapped;
  }

  onDown(cb: (p: PointerEvent) => void): void {
    this.downHandlers.push(cb);
  }

  onMove(cb: (p: PointerEvent) => void): void {
    this.moveHandlers.push(cb);
  }

  onUp(cb: (p: PointerEvent) => void): void {
    this.upHandlers.push(cb);
  }

  onGesture(cb: (g: GestureAttempt) => void): void {
    this.gestureHandlers.push(cb);
  }
}
