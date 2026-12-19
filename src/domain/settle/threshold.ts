import type { StageDef } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';

export type StatKey = 'knowledge' | 'character' | 'bond' | 'vitality';

export interface ThresholdResult {
  met: StatKey[];
  unmet: StatKey[];
  allMet: boolean;
  ratio: number;
}

/** 只读判定，不修改状态（技术需求 3.5） */
export function checkThreshold(stats: SaveV1['stats'], stage: StageDef): ThresholdResult {
  const keys = Object.keys(stage.thresholds) as StatKey[];
  const met: StatKey[] = [];
  const unmet: StatKey[] = [];
  let got = 0;
  let need = 0;
  for (const key of keys) {
    const threshold = stage.thresholds[key] ?? 0;
    need += threshold;
    const value = stats[key] ?? 0;
    if (value >= threshold) {
      met.push(key);
      got += value;
    } else {
      unmet.push(key);
    }
  }
  return {
    met,
    unmet,
    allMet: unmet.length === 0,
    ratio: need > 0 ? got / need : 1,
  };
}
