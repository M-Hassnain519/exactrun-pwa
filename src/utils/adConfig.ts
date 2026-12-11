export type AdNetworkMode = 'preview' | 'adsense_ima' | 'admob_twa' | 'custom_sdk';

export interface AdNetworkConfig {
  /** Preferred SDK provider once live ad unit IDs are configured */
  preferredProvider: Exclude<AdNetworkMode, 'preview'>;
  /** AdSense / AdMob Publisher ID placeholder (e.g., ca-pub-1234567890123456) */
  publisherId: string;
  /** Rewarded Ad Unit / Slot ID placeholder */
  rewardedAdUnitId: string;
  /** Optional Google IMA VAST / Rewarded Ad Tag URL for mobile web video ads */
  imaAdTagUrl: string;
  /** Test / preview modal duration in seconds when live SDK is not configured */
  previewDurationSec: number;
  /** Maximum user-initiated rewarded ads allowed per calendar day */
  dailyMaxAds: number;
  /** Points awarded strictly upon full rewarded ad completion */
  pointsPerRewardedAd: number;
}

function readViteEnv(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    return typeof env?.[key] === 'string' ? env[key]!.trim() : '';
  } catch {
    return '';
  }
}

export const AD_CONFIG: AdNetworkConfig = {
  preferredProvider: 'adsense_ima',
  /** Empty placeholder slot: paste your Publisher ID (e.g. ca-pub-...) or set VITE_AD_PUBLISHER_ID */
  publisherId: readViteEnv('VITE_AD_PUBLISHER_ID') || '',
  /** Empty placeholder slot: paste your Rewarded Ad Unit ID or set VITE_REWARDED_AD_UNIT_ID */
  rewardedAdUnitId: readViteEnv('VITE_REWARDED_AD_UNIT_ID') || '',
  /** Empty placeholder slot: optional Google IMA Rewarded Ad Tag URL or set VITE_IMA_REWARDED_TAG_URL */
  imaAdTagUrl: readViteEnv('VITE_IMA_REWARDED_TAG_URL') || '',
  previewDurationSec: 15,
  dailyMaxAds: 3,
  pointsPerRewardedAd: 3,
};

function isConfiguredId(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes('XXXX') || trimmed.includes('YYYY') || trimmed.includes('0000000000')) {
    return false;
  }
  return true;
}

export function isLiveAdNetworkConfigured(config: AdNetworkConfig = AD_CONFIG): boolean {
  return (
    isConfiguredId(config.publisherId) &&
    (isConfiguredId(config.rewardedAdUnitId) || isConfiguredId(config.imaAdTagUrl))
  );
}

export function resolveActiveAdMode(config: AdNetworkConfig = AD_CONFIG): AdNetworkMode {
  if (!isLiveAdNetworkConfigured(config)) {
    return 'preview';
  }
  return config.preferredProvider;
}
