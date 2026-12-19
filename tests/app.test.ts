import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App';
import type { CloudService, PlatformBundle } from '../src/platform/interfaces';
import { MemoryStorage } from './helpers';

const NOW = new Date(2026, 11, 18, 21).getTime();
const CONSENT_KEY = 'privacy_consent_v1';

const fakeCloud: CloudService = {
  async serverTime() {
    return null;
  },
  async backupPut() {
    return false;
  },
  async backupGet() {
    return null;
  },
  async deleteAccount() {
    return false;
  },
  async nameCheck() {
    return 'error';
  },
  async report() {
    return true;
  },
};

function makePlatform(storage = new MemoryStorage()) {
  const tracked: Array<{ event: string; params: Record<string, string | number | boolean> }> = [];
  const platform = {
    platform: 'tt',
    storage,
    time: {
      now: () => NOW,
      dayKey: () => '2026-12-18',
      refreshOffset: async () => ({ offset: 0, source: 'none' as const }),
      isRollback: () => false,
    },
    ad: {
      policy: () => 'strict' as const,
      preload: () => undefined,
      availability: () => 'unsupported' as const,
      show: async () => ({ status: 'error' as const }),
      hideUntil: () => 0,
    },
    audio: { playSfx: () => undefined, playBgm: () => undefined, stopBgm: () => undefined, setVibration: () => undefined, vibrate: () => undefined },
    share: { saveCard: async () => ({ ok: false }), saveEmoji: async () => ({ ok: false }), share: () => undefined },
    device: {
      platform: () => 'tt' as const,
      safeArea: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
      benchmark: () => 'mid' as const,
      network: () => 'online' as const,
      onShow: () => undefined,
      onHide: () => undefined,
      keepScreenOn: () => undefined,
      vibrate: () => undefined,
    },
    privacy: {
      hasConsent: () => storage.get(CONSENT_KEY) === '1',
      requestConsent: async () => {
        storage.set(CONSENT_KEY, '1');
        return true;
      },
      openPolicy: () => undefined,
    },
    auth: { login: async () => ({ ok: false }), token: () => null, clear: () => undefined },
    cloud: fakeCloud,
    compliance: { status: async () => 'ok' as const, guard: async () => true },
    analytics: {
      track: (event: string, params: Record<string, string | number | boolean> = {}) => tracked.push({ event, params }),
      flush: () => undefined,
    },
  } as unknown as PlatformBundle;
  return { platform, storage, tracked };
}

describe('隐私门与 App 集成（M1）', () => {
  it('未同意隐私时 app_start 被拦截；同意后才放行', async () => {
    const { platform, tracked } = makePlatform();
    const app = new App({ platform });
    expect(app.hasConsent()).toBe(false);
    expect(tracked).toHaveLength(0);
    app.track('read_book');
    expect(tracked).toHaveLength(0);

    expect(await app.grantConsent()).toBe(true);
    expect(app.hasConsent()).toBe(true);
    expect(tracked.some((t) => t.event === 'privacy_consent')).toBe(true);
    app.track('read_book');
    expect(tracked.some((t) => t.event === 'read_book')).toBe(true);
  });

  it('进入节点事件在启动时触发，对话可推进并落效果', () => {
    const { platform } = makePlatform();
    const app = new App({ platform });
    const view = app.currentDialog();
    expect(view?.dialogId).toBe('d_first_night');
    expect(view?.text.length).toBeGreaterThan(0);

    app.advanceDialog();
    const last = app.currentDialog();
    expect(last?.text).toContain('小满');
    expect(last?.isLast).toBe(true);
    expect(last?.choices.map((c) => c.id)).toEqual(['len', 'off']);

    const before = app.getSave().stats.bond;
    const res = app.chooseDialog('len');
    expect(res.ok).toBe(true);
    expect(app.getSave().stats.bond).toBe(before + 3);
    expect(app.currentDialog()).toBeNull();
  });

  it('户外行动卡通过 App 写档，并扣精力 / 涨体魄', () => {
    const { platform } = makePlatform();
    const app = new App({ platform });
    const before = app.getSave();
    const res = app.doOutdoor();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(app.getSave().energy.value).toBe(before.energy.value - 20);
    expect(app.getSave().stats.vitality).toBe(before.stats.vitality + 6);
    expect(app.getSave().counters.outdoorToday).toBe(1);
    expect(app.outdoorStatus().reason).toBe('cap');
    // onInteractionEnd：户外完成后触发配置事件（类目 3 时机）
    const run = app.getLastEventRun();
    expect(run?.triggered.map((t) => t.event.id)).toEqual(['ev_outdoor']);
    expect(app.getSave().flags.outdoorFirst).toBe(true);
  });

  it('结算后节点推进且事件计数按日重置', () => {
    const { platform } = makePlatform();
    const app = new App({ platform });
    const out = app.settleSleep(true);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.report.nodeAfter).toBe(2);
    expect(app.getSave().counters.eventsToday).toBe(0);
    expect(app.getSave().counters.eventIdsToday).toEqual([]);
    expect(app.isTutorial()).toBe(false);
  });
});
