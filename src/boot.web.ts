import { installWebHost } from './platform/web/shim';
import { startGame } from './bootCore';

/** H5 预览入口：先注入 tt 兼容宿主，再走与抖音完全相同的启动链路 */
declare const __BUILD_TIME__: string;

const { canvas } = installWebHost();

startGame({ entry: 'web', builtAt: typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : 'unknown' }).catch((err) => {
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#241f1c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#f6e7d8';
    ctx.font = '20px sans-serif';
    ctx.fillText('启动失败', 40, 80);
    ctx.fillText(String((err as Error)?.message ?? err).slice(0, 60), 40, 120);
  }
  console.error('[boot:web]', err);
});
