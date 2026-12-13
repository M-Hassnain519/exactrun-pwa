export type AdNetworkMode = 'preview' | 'adsense_ima' | 'admob_twa' | 'custom_sdk';

export interface AdNetworkConfig {
  /** Explicit kill-switch / opt-in override (defaults to auto-detect live credentials or native bridge) */
  enabled: boolean;
  /** Preferred SDK provider once live ad unit IDs are configured */
  preferredProvider: Exclude<AdNetworkMode, 'preview'>;
  /** AdSense / AdMob Publisher ID placeholder (e.g., ca-pub-1234567890123456) */
  publisherId: string;
  /** Rewarded Ad Unit / Slot ID placeholder */
  rewardedAdUnitId: string;
  /** Optional Google IMA VAST / Rewarded Ad Tag URL for mobile web video ads */
  imaAdTagUrl: string;
  /** Test / preview modal duration in seconds when preview mode is explicitly enabled */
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

function isConfiguredId(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes('XXXX') || trimmed.includes('YYYY') || trimmed.includes('0000000000')) {
    return false;
  }
  return true;
}

const rawEnabledEnv = readViteEnv('VITE_REWARDED_ADS_ENABLED').toLowerCase();
const rawPublisherId = readViteEnv('VITE_AD_PUBLISHER_ID') || '';
const rawRewardedUnitId = readViteEnv('VITE_REWARDED_AD_UNIT_ID') || '';
const rawImaTagUrl = readViteEnv('VITE_IMA_REWARDED_TAG_URL') || '';

const hasEnvCredentials =
  isConfiguredId(rawPublisherId) &&
  (isConfiguredId(rawRewardedUnitId) || isConfiguredId(rawImaTagUrl));

export const AD_CONFIG: AdNetworkConfig = {
  /** Strictly false when VITE_REWARDED_ADS_ENABLED="false"; otherwise auto-enabled only when live credentials exist or explicitly opted in via "true". */
  enabled:
    rawEnabledEnv === 'false'
      ? false
      : rawEnabledEnv === 'true' || hasEnvCredentials,
  preferredProvider: 'adsense_ima',
  /** Empty placeholder slot: paste your Publisher ID (e.g. ca-pub-...) or set VITE_AD_PUBLISHER_ID */
  publisherId: rawPublisherId,
  /** Empty placeholder slot: paste your Rewarded Ad Unit ID or set VITE_REWARDED_AD_UNIT_ID */
  rewardedAdUnitId: rawRewardedUnitId,
  /** Empty placeholder slot: optional Google IMA Rewarded Ad Tag URL or set VITE_IMA_REWARDED_TAG_URL */
  imaAdTagUrl: rawImaTagUrl,
  previewDurationSec: 15,
  dailyMaxAds: 3,
  pointsPerRewardedAd: 3,
};

export function hasNativeAdBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = (
    window as Window & {
      ExactRunAdBridge?: { showRewardedAd?: unknown };
    }
  ).ExactRunAdBridge;
  return typeof bridge?.showRewardedAd === 'function';
}

export function isLiveAdNetworkConfigured(config: AdNetworkConfig = AD_CONFIG): boolean {
  return (
    isConfiguredId(config.publisherId) &&
    (isConfiguredId(config.rewardedAdUnitId) || isConfiguredId(config.imaAdTagUrl))
  );
}

export function isRewardedAdsEnabled(config: AdNetworkConfig = AD_CONFIG): boolean {
  if (rawEnabledEnv === 'false') {
    return false;
  }
  if (hasNativeAdBridge()) {
    return true;
  }
  return Boolean(config.enabled) && (isLiveAdNetworkConfigured(config) || rawEnabledEnv === 'true');
}

export function resolveActiveAdMode(config: AdNetworkConfig = AD_CONFIG): AdNetworkMode {
  if (hasNativeAdBridge() && !isLiveAdNetworkConfigured(config)) {
    return 'admob_twa';
  }
  if (!isLiveAdNetworkConfigured(config)) {
    return 'preview';
  }
  return config.preferredProvider;
}
