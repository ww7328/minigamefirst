import type { BalanceConfig, StageDef } from '../../core/configTypes';
import type { SaveV1 } from '../../data/SaveSchema';
import { checkThreshold, type ThresholdResult } from './threshold';

export type Grade = 'S' | 'A' | 'B' | 'C';

export interface GradeResult {
  grade: Grade;
  threshold: ThresholdResult;
  metCount: number;
  totalCount: number;
}

/** 评级只影响奖励，不影响能否进入下一阶段（技术 3.5 / 设计 4.4） */
export function gradeFor(stats: SaveV1['stats'], stage: StageDef, balance: BalanceConfig): GradeResult {
  const threshold = checkThreshold(stats, stage);
  const totalCount = threshold.met.length + threshold.unmet.length;
  const metCount = threshold.met.length;

  let grade: Grade;
  if (threshold.allMet && threshold.ratio >= balance.grade.sRatio) grade = 'S';
  else if (threshold.allMet) grade = 'A';
  else if (metCount >= balance.grade.bMin) grade = 'B';
  else grade = 'C';

  return { grade, threshold, metCount, totalCount };
}
