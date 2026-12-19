import type { Shell } from '../app/Shell';
import { createSpineView } from '../render/pixi/SpineView';
import { createInnerAudio } from '../platform/tt/innerAudio';

/** 极简 Spine 4.1 骨架：一根骨头 + 90° 旋转动作，用于门禁 5 */
const SPINE_JSON = {
  skeleton: { spine: '4.1.24', x: 0, y: 0, width: 100, height: 100 },
  bones: [{ name: 'root' }, { name: 'bone', parent: 'root', length: 50 }, { name: 'tip', parent: 'bone', x: 50, length: 10 }],
  slots: [{ name: 'slot', bone: 'bone', attachment: 'region' }],
  skins: [
    {
      name: 'default',
      attachments: { slot: { region: { type: 'region', name: 'region', width: 64, height: 64 } } },
    },
  ],
  animations: { idle: { bones: { bone: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 90 }] } } } },
};

const SPINE_ATLAS = [
  'hero.png',
  'size: 64,64',
  'format: RGBA8888',
  'filter: Linear,Linear',
  'repeat: none',
  'region',
  '  rotate: false',
  '  xy: 0, 0',
  '  size: 64, 64',
  '  orig: 64, 64',
  '  offset: 0, 0',
  '  index: -1',
  '',
].join('\n');

/** 生成 0.3s 静音 WAV 的 data URI，避免依赖音频资源文件 */
function makeWavDataUri(seconds = 0.3, sampleRate = 8000): string {
  const frames = Math.floor(seconds * sampleRate);
  const bytes = 44 + frames * 2;
  const buf = new Uint8Array(bytes);
  const view = new DataView(buf.buffer);
  const writeStr = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, bytes - 8, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, frames * 2, true);
  let binary = '';
  for (let i = 0; i < buf.length; i += 4096) {
    binary += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + 4096)));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}
const WAV_DATA_URI = makeWavDataUri();

export interface DiagnosticsMeta {
  pixiVersion: string;
  entry: string;
  builtAt: string;
}

/**
 * M0 门禁取证接口：只读、可重复调用。
 * 暴露到 globalThis.__M0__，由 tests/e2e/m0-gates.mjs 通过 CDP 调用并落报告。
 */
export function installDiagnostics(shell: Shell, meta: DiagnosticsMeta): void {
  const errors: string[] = [];
  const w = globalThis as unknown as { __M0_ERRORS__?: string[] };
  w.__M0_ERRORS__ = errors;
  globalThis.addEventListener?.('error', (e: ErrorEvent) => {
    errors.push(String(e.message));
    try {
      shell.getApp().reportCrash(String(e.message));
    } catch {
      /* 崩溃上报失败不影响错误页 */
    }
  });
  globalThis.addEventListener?.('unhandledrejection', (e: PromiseRejectionEvent) => {
    const message = String((e.reason as Error)?.message ?? e.reason);
    errors.push(message);
    try {
      shell.getApp().reportCrash(message);
    } catch {
      /* 同上 */
    }
  });

  const diag = {
    ...meta,
    ready: true,
    errors,
    renderer(): Record<string, unknown> {
      return {
        type: shell.render.rendererType,
        cssW: shell.render.getViewport().cssW,
        cssH: shell.render.getViewport().cssH,
        dpr: shell.render.getViewport().dpr,
        canvasW: shell.render.app.renderer.width,
        canvasH: shell.render.app.renderer.height,
        stageChildren: shell.render.root.children.length,
        ticks: shell.render.app.ticker.count ?? 0,
      };
    },
    /** 取一帧像素，统计非背景色占比；白屏 → 0% */
    pixels(): { sampled: number; nonBackground: number; ratio: number } {
      const renderer = shell.render.app.renderer as unknown as {
        extract?: { pixels: (t?: unknown) => Uint8Array };
      };
      if (!renderer.extract?.pixels) return { sampled: 0, nonBackground: 0, ratio: 0 };
      const buf = renderer.extract.pixels();
      // 以左上角像素为背景基准（避免不同 WebGL 后端的通道差异）
      const br = buf[0] ?? 0;
      const bg = buf[1] ?? 0;
      const bb = buf[2] ?? 0;
      let nonBackground = 0;
      let sampled = 0;
      for (let i = 0; i + 3 < buf.length; i += 4 * 97) {
        sampled += 1;
        const d = Math.abs(buf[i]! - br) + Math.abs(buf[i + 1]! - bg) + Math.abs(buf[i + 2]! - bb);
        if (d > 24) nonBackground += 1;
      }
      return { sampled, nonBackground, ratio: sampled ? nonBackground / sampled : 0 };
    },
    textProbe(sample: string, size = 32): Record<string, unknown> {
      const text = shell.factory.create(sample, { size });
      const measured = shell.factory.measure(sample, { size });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      let canvasWidth = 0;
      if (ctx) {
        ctx.font = measured.font;
        canvasWidth = ctx.measureText(sample).width;
      }
      const out = {
        sample,
        pixiWidth: Number(text.width.toFixed(2)),
        pixiHeight: Number(text.height.toFixed(2)),
        factoryMeasure: Number(measured.width.toFixed(2)),
        canvasMeasure: Number(canvasWidth.toFixed(2)),
        diff: Number(Math.abs(text.width - canvasWidth).toFixed(2)),
        contentDiff: Number(Math.abs(text.width - 8 - canvasWidth).toFixed(2)),
        font: measured.font,
      };
      text.destroy({ children: true });
      return out;
    },
    /** 设计坐标 → 屏幕坐标（供 harness 用真实指针事件点击） */
    toScreen(x: number, y: number): { x: number; y: number } {
      return shell.render.toScreen(x, y);
    },
    /** 最近一次 tt 触摸事件被换算出的设计坐标（门禁 3 取证） */
    lastMapping(): { raw: { x: number; y: number }; design: { x: number; y: number } } | null {
      return shell.input.getLastMapping();
    },
    /** 门禁 5：加载最小 Spine 骨架并推进动画 */
    spineProbe(): Record<string, unknown> {
      try {
        const texture = shell.textures.solid('#f3c9a8', 64, 64);
        const { spine, animations, version } = createSpineView(SPINE_JSON, SPINE_ATLAS, texture, 1);
        shell.render.root.addChild(spine);
        spine.state.setAnimation(0, 'idle', true);
        const skeleton = spine.skeleton as unknown as {
          bones: Array<{ worldX: number; rotation: number }>;
          slots: unknown[];
        };
        const tip = () => {
          const b = skeleton.bones[skeleton.bones.length - 1];
          return { x: b?.worldX ?? 0, rot: b?.rotation ?? 0 };
        };
        const before = tip();
        for (let i = 0; i < 30; i++) spine.update(0.02);
        const after = tip();
        const result = {
          ok: Math.abs(after.rot - before.rot) > 1 || Math.abs(after.x - before.x) > 0.5,
          animations,
          version,
          tipX0: Number(before.x.toFixed(3)),
          tipX1: Number(after.x.toFixed(3)),
          rot0: Number(before.rot.toFixed(2)),
          rot1: Number(after.rot.toFixed(2)),
          slots: skeleton.slots.length,
        };
        shell.render.root.removeChild(spine);
        spine.destroy({ children: true });
        return result;
      } catch (err) {
        return { ok: false, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) };
      }
    },
    /** 门禁 4：createInnerAudioContext 播放 → 暂停 → 释放 */
    async audioProbe(): Promise<Record<string, unknown>> {
      const handle = createInnerAudio(WAV_DATA_URI, { volume: 0.4 });
      if (!handle) return { ok: false, reason: 'host 无 createInnerAudioContext' };
      const steps: string[] = [];
      const after: Record<string, unknown> = {};
      try {
        handle.onError((e) => steps.push(`error:${String(e)}`));
        handle.play();
        steps.push('play');
        // 采样轮询：headless 音频设备可能有延迟
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 60));
          if ((handle.info().currentTime ?? 0) > 0) break;
        }
        after.playing = handle.info();
        handle.pause();
        steps.push('pause');
        after.paused = handle.info();
        handle.play();
        await new Promise((r) => setTimeout(r, 120));
        handle.destroy();
        steps.push('destroy');
        after.destroyed = handle.info();
        const played = Number((after.playing as { currentTime: number | null } | undefined)?.currentTime ?? 0);
        return {
          ok: steps.includes('destroy') && !steps.some((s) => s.startsWith('error')),
          steps,
          after,
          advancedSec: played,
        };
      } catch (err) {
        return { ok: false, steps, error: err instanceof Error ? err.message : String(err) };
      }
    },
    debug(): Record<string, unknown> {
      return shell.debugState();
    },
    hud(): Record<string, unknown> {
      const save = shell.getApp().getSave();
      return { node: save.node, energy: save.energy.value, stats: save.stats };
    },
    /** M1：安全区（设计坐标）与低端机标记，供 HUD 验收取证 */
    layout(): Record<string, unknown> {
      return { safeArea: shell.getSafeArea(), lowPerf: shell.getLowPerf() };
    },
    /** M1：本地存档原文（含 hash 信封），用于验证结算后已落盘 */
    saveRaw(): string | null {
      return shell.getApp().saveService.raw();
    },
    /** M2 门禁：成长面板摘要（节点/阶段/锚点/相册/待领家务） */
    growth(): Record<string, unknown> {
      return shell.getApp().growthSummary() as unknown as Record<string, unknown>;
    },
    /** M2 门禁：连睡 n 天，用于到达幼儿园节点 */
    devAdvanceDays(days: number): Record<string, unknown> {
      return shell.getApp().devAdvanceDays(days) as unknown as Record<string, unknown>;
    },
    /** M2 门禁：把进行中家务拨到可领取（不改预掷结果） */
    devReadyChores(): number {
      return shell.getApp().devReadyChores();
    },
    /** M3：广告位配置（验证只有 energy 启用） */
    adPlacements(): unknown {
      return shell.getApp().configs.ad.placements.map((p) => ({
        id: p.id,
        enabled: p.enabled,
        dailyCap: p.dailyCap,
        minNode: p.minNode,
        availability: shell.getApp().platform.ad.availability(p.id as 'energy'),
      }));
    },
    /** M3：单实例/回调注册次数与最近结果 */
    adDebug(): Record<string, unknown> {
      return shell.getApp().adDebug();
    },
    /** M2 门禁：埋点缓冲状态 */
    analytics(): Record<string, number> {
      const a = shell.getApp().platform.analytics as unknown as { stats?: () => Record<string, number>; pending?: () => number };
      if (a.stats) return a.stats();
      return { pending: a.pending?.() ?? 0, dropped: 0 };
    },
    /** M2 门禁：宿主 reportAnalytics 收到的原始事件（web shim 记录） */
    analyticsLog(): unknown[] {
      return (globalThis as unknown as { __ANALYTICS__?: unknown[] }).__ANALYTICS__ ?? [];
    },
  };

  (globalThis as unknown as { __M0__: unknown }).__M0__ = diag;
}
