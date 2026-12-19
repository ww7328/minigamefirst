/**
 * 状态带 HUD（T-19）：五维常驻 + 精力条 + 脏值飘字。
 * 只读 HudVM；不直接访问 save.stats（架构 §7.6 约束）。
 */
import { Container, Graphics } from '../../render';
import { Label } from '../../render/ui/Label';
import { diffHud, formatHud, toHudVM, type HudDelta, type HudVM } from '../../domain/hud/HudVM';
import { COLORS } from '../theme';
import type { ScreenContext } from '../screens/context';

const STAT_KEYS = ['knowledge', 'bond', 'character', 'vitality', 'mood'] as const;
const STAT_TEXT_KEY: Record<(typeof STAT_KEYS)[number], string> = {
  knowledge: 'stat.knowledge',
  bond: 'stat.bond',
  character: 'stat.character',
  vitality: 'stat.vitality',
  mood: 'stat.mood',
};

interface FloatItem {
  label: Label;
  bornAt: number;
  baseY: number;
}

export interface HudBarOptions {
  x: number;
  y: number;
  width: number;
  /** 设计坐标下的顶部安全区，HUD 整体下移，避免被抖音胶囊/刘海遮挡 */
  topInset: number;
  lowPerf?: boolean;
}

export class HudBar {
  readonly view = new Container();
  private readonly labels: Record<string, Label> = {};
  private readonly meter = new Graphics();
  private readonly floats: FloatItem[] = [];
  private prev: HudVM | null = null;
  private readonly barW: number;
  private readonly opts: HudBarOptions;

  constructor(
    private readonly ctx: ScreenContext,
    opts: HudBarOptions,
  ) {
    this.opts = opts;
    this.barW = opts.width;
    this.view.position.set(opts.x, opts.y + opts.topInset);

    const bg = new Graphics();
    bg.beginFill(COLORS.hudBg);
    bg.drawRoundedRect(0, 0, opts.width, 250, 24);
    bg.endFill();
    this.view.addChild(bg);

    const mk = (key: string, x: number, y: number, size = 26, color = COLORS.ink, weight: 'normal' | 'bold' = 'normal') => {
      const label = new Label(this.ctx.factory, '', { size, color, weight });
      label.position.set(x, y);
      this.labels[key] = label;
      this.view.addChild(label);
      return label;
    };

    mk('day', 12, 20, 34, COLORS.ink, 'bold');
    mk('coin', opts.width - 280, 26, 24, COLORS.sub);
    mk('energy', 12, 70, 24, COLORS.sub);
    this.view.addChild(this.meter);
    STAT_KEYS.forEach((key, i) => {
      const slot = this.barW / 5;
      const x = 12 + slot * i;
      mk(key, x, 190, 24, key === 'vitality' ? COLORS.ink : COLORS.sub, key === 'vitality' ? 'bold' : 'normal');
      mk(`${key}.name`, x, 158, 20, COLORS.sub);
    });

    // 预填维度名（值在 update 中填）
    for (const key of STAT_KEYS) {
      this.labels[`${key}.name`]?.setContent(this.ctx.app.text(STAT_TEXT_KEY[key]));
    }

    this.ctx.ticker.add(this.onTick);
  }

  /** 每次 save:changed 调用；内部做脏值比较，只有变化的维度才飘字 */
  update(): void {
    const { app } = this.ctx;
    const vm = toHudVM(app.getSave(), app.configs.balance);
    const f = formatHud(vm);
    this.labels.day?.setContent(app.text('hud.day', { n: String(vm.day) }));
    this.labels.coin?.setContent(`${app.text('hud.coin')} ${f.coin}`);
    this.labels.energy?.setContent(`${app.text('hud.energy')} ${f.energy}`);
    for (const key of STAT_KEYS) {
      this.labels[key]?.setContent(f[key]);
    }

    const ratio = vm.energy.max > 0 ? vm.energy.v / vm.energy.max : 0;
    this.meter.clear();
    this.meter.beginFill(COLORS.barBg);
    this.meter.drawRoundedRect(12, 104, this.barW - 24, 18, 9);
    this.meter.endFill();
    this.meter.beginFill(COLORS.barFill);
    this.meter.drawRoundedRect(12, 104, Math.max(6, (this.barW - 24) * ratio), 18, 9);
    this.meter.endFill();

    const deltas = diffHud(this.prev, vm);
    if (deltas.length > 0) this.showFloats(deltas);
    this.prev = vm;
  }

  get vm(): HudVM | null {
    return this.prev;
  }

  /** 当前屏上的飘字数量（e2e 取证用） */
  get floatCount(): number {
    return this.floats.length;
  }

  private showFloats(deltas: HudDelta[]): void {
    if (this.opts.lowPerf) {
      // 低端机：不做位移动画，只短暂显示，数值本身仍正确
      for (const d of deltas) this.pushFloat(d, 0);
      return;
    }
    for (const d of deltas) this.pushFloat(d, 46);
  }

  private pushFloat(delta: HudDelta, rise: number): void {
    const idx = STAT_KEYS.indexOf(delta.key);
    if (idx < 0) return;
    const text = `${delta.delta > 0 ? '+' : ''}${delta.delta} ${this.ctx.app.text(STAT_TEXT_KEY[delta.key])}`;
    const color = delta.delta > 0 ? '#4f7d4a' : '#b4543c';
    const label = new Label(this.ctx.factory, text, { size: 24, color, weight: 'bold' });
    label.position.set(12 + (this.barW / 5) * idx, 158 - rise);
    this.view.addChild(label);
    this.floats.push({ label, bornAt: Date.now(), baseY: label.y });
  }

  private readonly onTick = (): void => {
    if (this.floats.length === 0) return;
    const now = Date.now();
    const life = this.opts.lowPerf ? 600 : 800;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const item = this.floats[i]!;
      const t = (now - item.bornAt) / life;
      if (t >= 1) {
        this.view.removeChild(item.label);
        item.label.destroy({ children: true });
        this.floats.splice(i, 1);
        continue;
      }
      if (!this.opts.lowPerf) {
        item.label.y = item.baseY - 34 * t;
        item.label.alpha = 1 - t;
      } else {
        item.label.alpha = t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.4) : 1;
      }
    }
  };

  destroy(): void {
    this.ctx.ticker.remove(this.onTick);
    this.floats.length = 0;
  }
}
