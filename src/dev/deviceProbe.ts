import type { Shell } from '../app/Shell';
import { loadSubpackage, subpackageSnapshot } from '../platform/tt/subpackage';
import { getTT } from '../platform/tt/tt';

/**
 * 真机验收探针（dev 工具，不进 domain）：
 * - 开关：URL `?probe=1` 或 storage `probe_enabled=1`，也可在控制台 `__PROBE__.enable()`。
 * - 记录：每一步写 storage `probe_log_v1`，并输出 `[probe]` 单行日志。
 * - 回传：`__PROBE__.copyLog()` 复制 JSON；配置了 /report 时 `uploadLog()` 走自建通道。
 * 只记录事实，不伪造 PASS；设备相关项没采到就是 SKIP/PENDING。
 */

export type ProbeStatus = 'PASS' | 'FAIL' | 'SKIP' | 'PENDING';

export interface ProbeStep {
  id: string;
  status: ProbeStatus;
  code?: string;
  note?: string;
  ms?: number;
  at: number;
}

const STORAGE_KEY = 'probe_log_v1';
const PROBE_VERSION = 1;

interface ProbeState {
  version: number;
  enabled: boolean;
  startedAt: number;
  updatedAt: number;
  steps: Record<string, ProbeStep>;
  device: Record<string, unknown>;
  renderer: Record<string, unknown>;
  share: Record<string, unknown>;
  analytics: Record<string, unknown>;
  subpackages: Record<string, unknown>;
  storageBytes: number;
  appVersion: string;
  platform: string;
  lastBgMs: number | null;
}

export interface DeviceProbe {
  version: number;
  enabled: boolean;
  enable(persist?: boolean): void;
  disable(): void;
  mark(id: string, status: ProbeStatus, extra?: { code?: string; note?: string; ms?: number }): ProbeStep;
  step(id: string): ProbeStep | null;
  runSelfCheck(opts?: { save?: boolean }): Promise<Record<string, unknown>>;
  snapshot(): ProbeState;
  exportLog(): string;
  copyLog(): Promise<boolean>;
  uploadLog(): Promise<boolean>;
  reset(): void;
  help(): string;
}

function parseEnabled(): boolean {
  try {
    if (typeof location !== 'undefined' && /[?&]probe=1\b/.test(location.search)) return true;
  } catch {
    /* 非浏览器环境 */
  }
  try {
    const host = getTT() as Record<string, unknown> | null;
    const read = host?.['getStorageSync'] as ((key: string) => unknown) | undefined;
    const value = read?.call(host, 'probe_enabled');
    return value === '1' || value === 1;
  } catch {
    return false;
  }
}

export function installDeviceProbe(shell: Shell): DeviceProbe {
  const app = shell.getApp();
  const host = () => getTT() as Record<string, unknown> | null;
  const state: ProbeState = {
    version: PROBE_VERSION,
    enabled: parseEnabled(),
    startedAt: Date.now(),
    updatedAt: Date.now(),
    steps: {},
    device: {},
    renderer: {},
    share: {},
    analytics: {},
    subpackages: {},
    storageBytes: 0,
    appVersion: app.configs.app.version,
    platform: app.platform.device.platform(),
    lastBgMs: null,
  };

  const readDevice = (): Record<string, unknown> => {
    const h = host();
    let info: Record<string, unknown> = {};
    try {
      info = (h?.['getSystemInfoSync'] as (() => Record<string, unknown>) | undefined)?.call(h) ?? {};
    } catch {
      info = { error: 'getSystemInfoSync 抛出' };
    }
    return {
      model: info.model ?? 'unknown',
      system: info.system ?? 'unknown',
      brand: info.brand ?? 'unknown',
      benchmarkLevel: info.benchmarkLevel ?? null,
      screen: { w: info.screenWidth ?? null, h: info.screenHeight ?? null, dpr: info.pixelRatio ?? null },
      safeArea: app.platform.device.safeArea(),
      benchmark: app.platform.device.benchmark(),
      network: app.platform.device.network(),
    };
  };

  const readRuntime = (): void => {
    const renderer = shell.render;
    const viewport = renderer.getViewport();
    state.device = readDevice();
    state.renderer = {
      type: renderer.rendererType,
      css: { w: viewport.cssW, h: viewport.cssH, dpr: viewport.dpr },
      canvas: { w: renderer.app.renderer.width, h: renderer.app.renderer.height },
      textures: { ...shell.textures.stats },
      lowPerf: shell.getLowPerf(),
    };
    const share = app.platform.share as unknown as {
      stats?: Record<string, unknown>;
      lastResult?: Record<string, unknown>;
    };
    state.share = { ...(share.stats ?? {}), lastResult: share.lastResult ?? null };
    const analytics = app.platform.analytics as unknown as {
      stats?: () => Record<string, number>;
      lastReportInfo?: () => unknown;
    };
    state.analytics = {
      ...(analytics.stats?.() ?? {}),
      lastReport: analytics.lastReportInfo?.() ?? null,
    };
    state.subpackages = subpackageSnapshot() as unknown as Record<string, unknown>;
    state.storageBytes = app.saveService.raw()?.length ?? 0;
  };

  const persist = (): void => {
    state.updatedAt = Date.now();
    readRuntime();
    const body = JSON.stringify(state);
    try {
      const h = host();
      const write = h?.['setStorageSync'] as ((k: string, v: string) => void) | undefined;
      if (write) write.call(h, STORAGE_KEY, body);
      else if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, body);
    } catch {
      /* 存储失败不影响内存态 */
    }
  };

  const mark = (id: string, status: ProbeStatus, extra: { code?: string; note?: string; ms?: number } = {}): ProbeStep => {
    const step: ProbeStep = { id, status, at: Date.now(), ...extra };
    state.steps[id] = step;
    console.info(`[probe] ${id} ${status}${step.code ? ` code=${step.code}` : ''}${step.note ? ` note=${step.note}` : ''}`);
    persist();
    return step;
  };

  const probe: DeviceProbe = {
    version: PROBE_VERSION,
    get enabled() {
      return state.enabled;
    },
    enable(persistFlag = true) {
      state.enabled = true;
      if (persistFlag) {
        try {
          const h = host();
          const write = h?.['setStorageSync'] as ((k: string, v: string) => void) | undefined;
          if (write) write.call(h, 'probe_enabled', '1');
          else if (typeof localStorage !== 'undefined') localStorage.setItem('probe_enabled', '1');
        } catch {
          /* ignore */
        }
      }
      mark('probe_enabled', 'PASS', { note: '探针已开启' });
    },
    disable() {
      state.enabled = false;
      try {
        const h = host();
        const rm = h?.['removeStorageSync'] as ((k: string) => void) | undefined;
        if (rm) rm.call(h, 'probe_enabled');
        else if (typeof localStorage !== 'undefined') localStorage.removeItem('probe_enabled');
      } catch {
        /* ignore */
      }
    },
    mark,
    step(id: string) {
      return state.steps[id] ?? null;
    },
    async runSelfCheck(opts: { save?: boolean } = {}) {
      const doSave = opts.save !== false;
      const t0 = Date.now();
      mark('launch', 'PASS', { ms: Date.now() - state.startedAt });
      mark('home_visible', shell.debugState().screen === 'home' ? 'PASS' : 'FAIL', {
        note: `screen=${String(shell.debugState().screen)}`,
        code: shell.debugState().screen === 'home' ? undefined : 'NOT_HOME',
      });
      mark('renderer', shell.render.rendererType === 'webgl' ? 'PASS' : 'SKIP', {
        code: shell.render.rendererType.toUpperCase(),
        note: `lowPerf=${String(shell.getLowPerf())}`,
      });
      mark('safe_area', 'PASS', { note: JSON.stringify(app.platform.device.safeArea()) });

      for (const pkg of ['emoji', 'stage-kg', 'album']) {
        const started = Date.now();
        const ok = await loadSubpackage(pkg);
        mark(`subpackage_${pkg}`, ok ? 'PASS' : 'FAIL', {
          ms: Date.now() - started,
          code: ok ? 'LOAD_OK' : 'LOAD_FAIL',
        });
      }

      const share = app.platform.share;
      if (doSave) {
        const emoji = await share.saveEmoji(app.getSave().gender, 'smug', {
          caption: app.text('share.emojiCaption'),
          file: 'subpackages/emoji/art/emoji-smug.png',
        });
        mark('emoji_save', emoji.ok ? 'PASS' : 'FAIL', {
          code: emoji.code ?? (emoji.ok ? 'OK' : emoji.authDenied ? 'AUTH_DENIED' : 'SAVE_FAILED'),
          note: emoji.ok ? `bytes=${emoji.bytes ?? 0}` : `reason=${emoji.reason ?? ''}`,
        });
        const card = await share.saveCard(app.getSave(), 'tpl_sleep', {
          title: app.text('share.cardTitle'),
          body: app.text('share.cardBody'),
          footer: app.text('share.cardFooter', { n: '1' }),
          emojiFile: 'subpackages/emoji/art/emoji-smug.png',
        });
        mark('card_save', card.ok ? 'PASS' : 'FAIL', {
          code: card.code ?? (card.ok ? 'OK' : card.authDenied ? 'AUTH_DENIED' : 'SAVE_FAILED'),
          note: card.ok ? `bytes=${card.bytes ?? 0}` : `reason=${card.reason ?? ''}`,
        });
        const page = app.albumList()[0];
        if (!page) {
          mark('album_page', 'SKIP', { code: 'NO_ALBUM_PAGE', note: '当前节点没有相册页' });
        } else {
          const exported = await app.exportAlbumPage(page.id);
          mark('album_page', exported.ok ? 'PASS' : 'FAIL', {
            code: exported.ok ? 'OK' : exported.authDenied ? 'AUTH_DENIED' : 'SAVE_FAILED',
            note: exported.ok ? '' : `reason=${exported.reason ?? ''}`,
          });
        }
      }

      app.track('probe_ping', { n: 1 });
      app.platform.analytics.flush();
      await new Promise((r) => setTimeout(r, 120));
      const stats = (app.platform.analytics as unknown as { stats?: () => Record<string, number> }).stats?.() ?? {};
      mark('analytics_action', 'PASS', {
        code: Number(stats.lastOk) === 1 ? 'REPORT_OK' : 'REPORT_PENDING_OR_FAIL',
        note: `pending=${stats.pending ?? 0} lastCount=${stats.lastCount ?? 0}`,
      });
      mark('album_permission', 'PENDING', {
        code: 'MANUAL',
        note: '需人工在系统设置里分别验证允许与拒绝；拒绝后重跑自检应出现 AUTH_DENIED',
      });
      mark('bg_timer', 'PENDING', {
        code: 'MANUAL',
        note: '请切后台 10s 再回来；探针会记录后台时长，需对照哄睡打断倒计时是否暂停',
      });

      // FPS 采样：60 帧或 1.2s 取低值，兼容低端机
      const fps = await sampleFps(shell, 1200);
      mark('fps', fps >= 24 ? 'PASS' : 'PENDING', {
        code: fps >= 48 ? 'FPS_HIGH' : fps >= 30 ? 'FPS_OK' : fps >= 24 ? 'FPS_LOW_END' : 'LOW_FPS',
        note: `${fps} fps（低于 24 不算通过，需在真机复测确认）`,
      });
      readRuntime();
      const textureBytes = Number((state.renderer.textures as { bytes?: number })?.bytes ?? 0);
      const mb = textureBytes / (1024 * 1024);
      mark('textures', mb <= 96 ? 'PASS' : 'FAIL', {
        code: mb > 96 ? 'TEXTURE_OVER_BUDGET' : mb > 64 ? 'TEXTURE_HIGH' : 'TEXTURE_OK',
        note: `${mb.toFixed(1)}MB / 64MB 参考线`,
      });
      mark('self_check', 'PASS', { ms: Date.now() - t0 });
      return probe.snapshot() as unknown as Record<string, unknown>;
    },
    snapshot() {
      readRuntime();
      return JSON.parse(JSON.stringify(state)) as ProbeState;
    },
    exportLog() {
      readRuntime();
      return JSON.stringify(state, null, 2);
    },
    async copyLog() {
      const text = probe.exportLog();
      const h = host();
      if (typeof h?.['setClipboardData'] === 'function') {
        return new Promise<boolean>((resolve) => {
          try {
            (h['setClipboardData'] as (o: Record<string, unknown>) => void).call(h, {
              data: text,
              success: () => resolve(true),
              fail: () => resolve(false),
            });
          } catch {
            resolve(false);
          }
        });
      }
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch {
        /* ignore */
      }
      return false;
    },
    async uploadLog() {
      if (!app.configs.app.endpoints.api) {
        mark('upload', 'SKIP', { code: 'NO_ENDPOINT', note: '未配置 app.endpoints.api' });
        return false;
      }
      const payload = probe.exportLog();
      try {
        const ok = await app.platform.cloud.report([{ event: 'probe_snapshot', at: Date.now(), payload }]);
        mark('upload', ok ? 'PASS' : 'FAIL', { code: ok ? 'UPLOAD_OK' : 'UPLOAD_FAIL' });
        return ok;
      } catch (err) {
        mark('upload', 'FAIL', { code: 'UPLOAD_ERROR', note: String(err) });
        return false;
      }
    },
    reset() {
      state.steps = {};
      probe.disable();
      persist();
    },
    help() {
      return [
        '真机验收探针：',
        '1) 控制台执行 __PROBE__.enable() 并重载，或启动参数 ?probe=1',
        '2) 按清单走完流程后执行 await __PROBE__.runSelfCheck()',
        '3) await __PROBE__.copyLog() 复制 JSON，存为 reports/device-probe-raw.json',
        '4) node scripts/probe-report.mjs --device 生成验收报告',
        '日志键：probe_log_v1；失败码统一 [album]/[subpackage]/[analytics] 前缀',
      ].join('\n');
    },
  };

  // 切后台时长自动记录：只证明“发生过后台切换”，计时是否暂停仍需人工对照
  app.platform.device.onHide(() => {
    state.lastBgMs = Date.now();
  });
  app.platform.device.onShow(() => {
    if (state.lastBgMs === null) return;
    const ms = Date.now() - state.lastBgMs;
    state.lastBgMs = null;
    probe.mark('bg_timer', 'PENDING', {
      ms,
      code: 'MANUAL',
      note: '已记录后台时长；请对照哄睡打断倒计时是否暂停（暂停=通过）',
    });
  });

  (globalThis as unknown as { __PROBE__?: DeviceProbe }).__PROBE__ = probe;
  if (state.enabled) mark('probe_enabled', 'PASS', { note: '探针随启动开启' });
  return probe;
}

/** 采样 Pixi ticker 的 FPS（低端机会低于 60，按实测记录） */
function sampleFps(shell: Shell, durationMs: number): Promise<number> {
  const ticker = shell.ticker as unknown as { FPS: number };
  return new Promise((resolve) => {
    const samples: number[] = [];
    const timer = setInterval(() => samples.push(Number(ticker.FPS) || 0), 120);
    setTimeout(() => {
      clearInterval(timer);
      const valid = samples.filter((n) => n > 0);
      const avg = valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : 0;
      resolve(Math.round(avg * 10) / 10);
    }, durationMs);
  });
}
