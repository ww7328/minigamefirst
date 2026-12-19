/**
 * 渲染层对外唯一门面（架构 §4.1 规则 2）：
 * 业务/UI 只从这里拿 Pixi 的显示对象，check-imports 会拦截直接 import 'pixi.js'。
 */
export { Container, Graphics, Sprite, Text, Texture, Ticker } from 'pixi.js';
export { RenderApp, DESIGN_W, DESIGN_H } from './pixi/App';
export { TextFactory, FONT_STACK } from './pixi/TextFactory';
export { TextureCache } from './pixi/TextureCache';
export { ArtService } from './assets/art';
export { createSpineView } from './pixi/SpineView';
export { Label } from './ui/Label';
export { Button } from './ui/Button';
export { PopupStack } from './ui/PopupStack';
export { NineSlice, nineSliceRects, nineSliceFrames } from './ui/NineSlice';
export { ScrollView, clampOffset, dragOffset, inViewport } from './ui/ScrollView';
export { Transition, fadeAlpha, easeOutCubic, transitionProgress } from './ui/Transition';
export { InputRouter } from './input/InputRouter';
export { inRect, inCircle, inPolygon } from './input/HitArea';
