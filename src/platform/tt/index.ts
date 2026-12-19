import type { AdPolicy, PlatformBundle } from '../interfaces';
import { TtAdService } from './ad';
import { TtAnalyticsService } from './analytics';
import { TtAudioService } from './audio';
import { TtAuthService } from './auth';
import { TtCloudService } from './cloud';
import { TtComplianceService } from './compliance';
import { TtDeviceService } from './device';
import { TtPrivacyService } from './privacy';
import { TtShareService } from './share';
import { TtStorageService } from './storage';
import { TtTimeService } from './time';

export interface TtPlatformInput {
  policy: AdPolicy;
  adUnitId?: string;
  apiBase?: string;
  warn?: (msg: string) => void;
}

/** 唯一组装点：所有宿主能力都收在这一层，domain 只拿接口 */
export function createTtPlatform(input: TtPlatformInput): PlatformBundle {
  const storage = new TtStorageService();
  const device = new TtDeviceService();
  const auth = new TtAuthService({ storage, apiBase: input.apiBase ?? '' });
  const cloud = new TtCloudService({ apiBase: input.apiBase ?? '', token: () => auth.token() });
  const time = new TtTimeService({ storage, cloud, warn: input.warn });
  const audio = new TtAudioService(() => device.vibrate());
  const ad = new TtAdService({ policy: input.policy, adUnitId: input.adUnitId });
  const analytics = new TtAnalyticsService(cloud);
  const privacy = new TtPrivacyService(storage);
  return {
    platform: 'tt',
    storage,
    time,
    ad,
    audio,
    share: new TtShareService(),
    device,
    privacy,
    auth,
    cloud,
    compliance: new TtComplianceService(),
    analytics,
  };
}
