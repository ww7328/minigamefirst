import type { ComplianceService } from '../interfaces';

/** 实名/防沉迷由抖音托管；游戏内不判定年龄、不写年龄分支（C-08） */
export class TtComplianceService implements ComplianceService {
  async status(): Promise<'ok' | 'restricted' | 'unknown'> {
    return 'unknown';
  }

  async guard(): Promise<boolean> {
    return true;
  }
}
