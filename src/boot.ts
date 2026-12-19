import { startGame } from './bootCore';

/** 抖音小游戏入口（构建产物 dist/tt/game.js 的唯一入口） */
declare const __BUILD_TIME__: string;

startGame({ entry: 'tt', builtAt: typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : 'unknown' }).catch((err) => {
  const host = (globalThis as unknown as { tt?: { createCanvas?: () => HTMLCanvasElement } }).tt;
  const canvas = host?.createCanvas?.() ?? document.createElement('canvas');
  canvas.width = 750;
  canvas.height = 1334;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#241f1c';
    ctx.fillRect(0, 0, 750, 1334);
    ctx.fillStyle = '#f6e7d8';
    ctx.font = '28px sans-serif';
    ctx.fillText('启动失败：配置或运行环境异常', 60, 200);
    ctx.fillText(String((err as Error)?.message ?? err).slice(0, 40), 60, 260);
  }
  console.error('[boot]', err);
});
