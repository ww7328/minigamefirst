import type { HostTouchPoint, TouchSource } from '../interfaces';
import { getTT } from './tt';

type TouchLike = { identifier?: number; clientX?: number; clientY?: number; pageX?: number; pageY?: number };
type TouchEventLike = { touches?: TouchLike[]; changedTouches?: TouchLike[]; timeStamp?: number };

function pick(ev: TouchEventLike): TouchLike | null {
  const list = ev.changedTouches?.length ? ev.changedTouches : ev.touches;
  return list && list.length > 0 ? (list[0] as TouchLike) : null;
}

function toPoint(ev: TouchEventLike): HostTouchPoint {
  const t = pick(ev);
  return {
    id: Number(t?.identifier ?? 0),
    // 抖音触摸事件与浏览器一致：clientX/Y 为 CSS 像素
    x: Number(t?.clientX ?? t?.pageX ?? 0),
    y: Number(t?.clientY ?? t?.pageY ?? 0),
    t: Number(ev.timeStamp ?? Date.now()),
  };
}

/**
 * 抖音触摸源（§3.2）：只做事件转发与字段归一化，坐标换算在 render/input。
 * touches 与 changedTouches 的差异在这里消化：优先 changedTouches（本次变化的点）。
 */
export function createTtTouchSource(): TouchSource {
  return {
    onStart(cb) {
      getTT()?.onTouchStart?.((ev: TouchEventLike) => cb(toPoint(ev)));
    },
    onMove(cb) {
      getTT()?.onTouchMove?.((ev: TouchEventLike) => cb(toPoint(ev)));
    },
    onEnd(cb) {
      getTT()?.onTouchEnd?.((ev: TouchEventLike) => cb(toPoint(ev)));
    },
    onCancel(cb) {
      getTT()?.onTouchCancel?.((ev: TouchEventLike) => cb(toPoint(ev)));
    },
  };
}
