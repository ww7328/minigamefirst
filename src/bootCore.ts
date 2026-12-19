import { App } from './app/App';
import { Shell } from './app/Shell';
import { loadBundledConfigs } from './data/ConfigStore';
import { createTtPlatform } from './platform/tt';
import { createTtTouchSource } from './platform/tt/touch';
import { getTT } from './platform/tt/tt';
import { installDiagnostics } from './ui/diagnostics';
import { installDeviceProbe } from './dev/deviceProbe';

export interface BootResult {
  shell: Shell;
  app: App;
}

/**
 * 启动装配（T-01）：配置校验 → 平台 → 渲染壳 → 隐私壳。
 * 任何一步失败都直接抛错并画错误页，不允许带半套配置进玩法。
 */
export async function startGame(meta: { entry: string; builtAt: string }): Promise<BootResult> {
  const host = getTT();
  const loaded = loadBundledConfigs('tt');
  const platform = createTtPlatform({
    policy: loaded.bundle.app.adPolicy,
    adUnitId: loaded.bundle.platform.tt.adUnitId.energy,
    apiBase: loaded.bundle.app.endpoints.api,
    warn: (m) => console.warn('[platform]', m),
  });

  const mainCanvas = (host as { __mainCanvas?: HTMLCanvasElement } | null)?.__mainCanvas;
  const canvas = (mainCanvas ?? host?.createCanvas?.() ?? document.createElement('canvas')) as HTMLCanvasElement;
  if (!canvas.parentNode) {
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;';
    document.body.appendChild(canvas);
  }
  const info = (host?.getSystemInfoSync?.() ?? {
    screenWidth: window.innerWidth,
    screenHeight: window.innerHeight,
    pixelRatio: window.devicePixelRatio || 1,
  }) as { screenWidth: number; screenHeight: number; pixelRatio?: number };

  const app = new App({ configs: loaded.bundle, warnings: loaded.warnings, platform });
  const shell = new Shell({
    canvas,
    app,
    touchSource: createTtTouchSource(),
    imageFactory: () => (host?.createImage?.() ?? new Image()) as unknown as import('./render/pixi/TextureCache').HostImage,
    canvasFactory: () => (host?.createCanvas?.() ?? document.createElement('canvas')) as HTMLCanvasElement,
    cssW: info.screenWidth,
    cssH: info.screenHeight,
    dpr: info.pixelRatio ?? 1,
  });

  shell.showBoot();
  // 真机验收探针：默认只挂在 __PROBE__，开启后才写 storage / 打日志
  installDeviceProbe(shell);
  installDiagnostics(shell, { pixiVersion: '7.4.2', entry: meta.entry, builtAt: meta.builtAt });
  return { shell, app };
}
