/**
 * H5 预览宿主（架构 §4.2 platform/web）：
 * 在浏览器里注入一套 tt 兼容 API，让 platform/tt 与业务代码**走同一条路径**。
 * 目的有二：Linux 上能直接试玩；M0 门禁能在无抖音工具的环境里跑出可复现证据。
 * 注意：它是"仿真宿主"，不等于抖音真机（真机结论见 docs/m0-acceptance.md）。
 */
type Handler<T> = (res: T) => void;

interface TouchPointLike {
  identifier: number;
  clientX: number;
  clientY: number;
}

function makeTouchEvent(points: TouchPointLike[], changed: TouchPointLike[], timeStamp: number) {
  return { touches: points, changedTouches: changed, timeStamp };
}

function canvasToCss(ev: PointerEvent): { x: number; y: number } {
  // 与抖音一致：clientX/Y 是相对视口的 CSS 像素，画布铺满视口时两者等价
  return { x: ev.clientX, y: ev.clientY };
}

export function installWebHost(): { canvas: HTMLCanvasElement; host: Record<string, unknown> } {
  const handlers = {
    start: [] as Handler<unknown>[],
    move: [] as Handler<unknown>[],
    end: [] as Handler<unknown>[],
    cancel: [] as Handler<unknown>[],
  };
  const active = new Map<number, TouchPointLike>();

  const canvas = document.createElement('canvas');
  canvas.id = 'game-canvas';
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;touch-action:none;';
  document.body.style.margin = '0';
  document.body.style.overflow = 'hidden';
  document.body.style.background = '#1f1a17';
  document.body.appendChild(canvas);

  const emit = (kind: keyof typeof handlers, ev: PointerEvent) => {
    const list = [...active.values()];
    const changed = [...active.values()].filter((t) => t.identifier === ev.pointerId);
    // 与业务时钟统一用 Date.now()：CDP 合成事件的 timeStamp 基准与宿主不一致
    const payload = makeTouchEvent(list, changed, Date.now());
    handlers[kind].forEach((cb) => cb(payload));
  };

  canvas.addEventListener('pointerdown', (ev) => {
    const p = canvasToCss(ev);
    active.set(ev.pointerId, { identifier: ev.pointerId, clientX: p.x, clientY: p.y });
    emit('start', ev);
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!active.has(ev.pointerId)) return;
    const p = canvasToCss(ev);
    active.set(ev.pointerId, { identifier: ev.pointerId, clientX: p.x, clientY: p.y });
    emit('move', ev);
  });
  const finish = (kind: 'end' | 'cancel') => (ev: PointerEvent) => {
    emit(kind, ev);
    active.delete(ev.pointerId);
  };
  canvas.addEventListener('pointerup', finish('end'));
  canvas.addEventListener('pointercancel', finish('cancel'));

  // 预览宿主：用 localStorage 持久化，刷新/重进可验证存档与杀进程一致性（真机是 tt.setStorageSync）
  const LS_PREFIX = 'hfd:';
  const storage = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(LS_PREFIX)) storage.set(key.slice(LS_PREFIX.length), localStorage.getItem(key) ?? '');
    }
  } catch {
    /* ignore */
  }
  const innerAudios: HTMLAudioElement[] = [];

  const host = {
    // 与抖音一致：每次调用返回新 canvas（离屏文本/纹理用）
    createCanvas: () => document.createElement('canvas'),
    // 预览宿主额外暴露已挂载的主画布（Pixi 与触摸监听必须落在同一张上）
    __mainCanvas: canvas,
    createImage: () => new Image(),
    getSystemInfoSync: () => {
      const safeArea = { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
      const low = Boolean((globalThis as { __LOW_BENCH__?: boolean }).__LOW_BENCH__);
      return {
        screenWidth: window.innerWidth,
        screenHeight: window.innerHeight,
        pixelRatio: window.devicePixelRatio || 1,
        safeArea,
        benchmarkLevel: low ? 5 : 30,
        platform: 'web-shim',
        SDKVersion: 'shim-1.0.0',
      };
    },
    onTouchStart: (cb: Handler<unknown>) => handlers.start.push(cb),
    onTouchMove: (cb: Handler<unknown>) => handlers.move.push(cb),
    onTouchEnd: (cb: Handler<unknown>) => handlers.end.push(cb),
    onTouchCancel: (cb: Handler<unknown>) => handlers.cancel.push(cb),
    setStorageSync: (k: string, v: string) => {
      storage.set(k, v);
      try {
        localStorage.setItem(LS_PREFIX + k, v);
      } catch {
        /* 隐私模式/配额满：仅内存，不报错 */
      }
    },
    getStorageSync: (k: string) => storage.get(k) ?? '',
    removeStorageSync: (k: string) => {
      storage.delete(k);
      try {
        localStorage.removeItem(LS_PREFIX + k);
      } catch {
        /* ignore */
      }
    },
    setKeepScreenOn: () => undefined,
    vibrateShort: () => undefined,
    onNetworkStatusChange: () => undefined,
    getNetworkType: (o?: { success?: (res: { networkType: string }) => void }) => o?.success?.({ networkType: 'wifi' }),
    onShow: (cb: () => void) => document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && cb()),
    onHide: (cb: () => void) => document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && cb()),
    reportAnalytics: (name: string, params?: Record<string, unknown>) => {
      const log = ((globalThis as { __ANALYTICS__?: unknown[] }).__ANALYTICS__ ??= []);
      log.push({ event: name, params: params ?? {}, at: Date.now() });
      if (log.length > 300) log.splice(0, log.length - 300);
    },
    openPrivacyContract: () => undefined,
    requirePrivacyAuthorize: (o?: { success?: () => void; fail?: () => void }) => o?.success?.(),
    login: (o?: { success?: (res: { code: string }) => void; fail?: (e: unknown) => void }) =>
      o?.success?.({ code: 'web-shim-code' }),
    request: (o: {
      url: string;
      method?: string;
      data?: unknown;
      success?: (res: { statusCode: number; data: unknown }) => void;
      fail?: (e: unknown) => void;
    }) => {
      fetch(o.url, {
        method: o.method ?? 'GET',
        headers: { 'content-type': 'application/json' },
        body: o.data ? JSON.stringify(o.data) : undefined,
      })
        .then(async (res) => o.success?.({ statusCode: res.status, data: await res.json().catch(() => ({})) }))
        .catch((e) => o.fail?.(e));
    },
    createRewardedVideoAd: (o: { adUnitId: string }) => {
      const stats = ((globalThis as { __AD_STATS__?: Record<string, number> }).__AD_STATS__ ??= {
        create: 0,
        onLoad: 0,
        onClose: 0,
        onError: 0,
        show: 0,
      });
      stats.create += 1;
      const loadCbs: Handler<void>[] = [];
      const closeCbs: Handler<{ isEnded: boolean }>[] = [];
      const errCbs: Handler<unknown>[] = [];
      return {
        adUnitId: o.adUnitId,
        load: () => {
          setTimeout(() => loadCbs.forEach((cb) => cb()), 0);
          return Promise.resolve();
        },
        show: () => {
          stats.show += 1;
          setTimeout(() => {
            const outcome =
              (globalThis as { __AD_OUTCOME__?: 'rewarded' | 'closed' | 'error' }).__AD_OUTCOME__ ?? 'rewarded';
            if (outcome === 'error') errCbs.forEach((cb) => cb({ errCode: 1004, errMsg: 'mock ad error' }));
            else closeCbs.forEach((cb) => cb({ isEnded: outcome === 'rewarded' }));
          }, 30);
          return Promise.resolve();
        },
        onLoad: (cb: Handler<void>) => {
          stats.onLoad += 1;
          loadCbs.push(cb);
        },
        onClose: (cb: Handler<{ isEnded: boolean }>) => {
          stats.onClose += 1;
          closeCbs.push(cb);
        },
        onError: (cb: Handler<unknown>) => {
          stats.onError += 1;
          errCbs.push(cb);
        },
        offClose: () => undefined,
        offError: () => undefined,
      };
    },
    createInnerAudioContext: () => {
      const audio = new Audio();
      innerAudios.push(audio);
      return audio;
    },
    // 相册保存仿真：dataURL 直接触发浏览器下载并记账，供门禁断言
    getSetting: (o?: { success?: (res: { authSetting: Record<string, boolean> }) => void }) =>
      o?.success?.({
        authSetting: { 'scope.album': !(globalThis as { __ALBUM_DENY__?: boolean }).__ALBUM_DENY__ },
      }),
    authorize: (o?: { scope?: string; success?: () => void; fail?: (e: { errMsg: string }) => void }) => {
      if ((globalThis as { __ALBUM_DENY__?: boolean }).__ALBUM_DENY__) o?.fail?.({ errMsg: 'authorize:fail auth deny' });
      else o?.success?.();
    },
    openSetting: (o?: { success?: (res: { authSetting: Record<string, boolean> }) => void }) =>
      o?.success?.({
        authSetting: { 'scope.album': !(globalThis as { __ALBUM_DENY__?: boolean }).__ALBUM_DENY__ },
      }),
    saveImageToPhotosAlbum: (o: {
      filePath: string;
      success?: (res: { errMsg: string }) => void;
      fail?: (e: { errMsg: string }) => void;
    }) => {
      if ((globalThis as { __ALBUM_DENY__?: boolean }).__ALBUM_DENY__) {
        o?.fail?.({ errMsg: 'saveImageToPhotosAlbum:fail auth deny' });
        return;
      }
      if (!o?.filePath?.startsWith('data:image/')) {
        o?.fail?.({ errMsg: 'saveImageToPhotosAlbum:fail invalid filePath' });
        return;
      }
      const saves = ((globalThis as { __ALBUM_SAVES__?: Array<{ bytes: number; at: number }> }).__ALBUM_SAVES__ ??= []);
      saves.push({ bytes: o.filePath.length, at: Date.now() });
      try {
        const a = document.createElement('a');
        a.href = o.filePath;
        a.download = `home-for-dinner-${saves.length}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch {
        /* 下载被拦截不影响 success 语义：图片已合成 */
      }
      o?.success?.({ errMsg: 'saveImageToPhotosAlbum:ok' });
    },
    env: { USER_DATA_PATH: '' },
  };

  (globalThis as unknown as { tt: unknown }).tt = host;
  return { canvas, host };
}
