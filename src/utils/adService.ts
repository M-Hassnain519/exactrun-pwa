import {
  AD_CONFIG,
  AdNetworkMode,
  isRewardedAdsEnabled,
  resolveActiveAdMode,
} from './adConfig';

export interface RewardedAdSession {
  sessionId: string;
  completionToken: string;
  mode: AdNetworkMode;
  publisherId: string;
  adUnitId: string;
  startedAtPerfMs: number;
  requiredWatchMs: number;
  rewardPoints: number;
}

export interface RewardedAdCompletionResult {
  completed: boolean;
  sessionId: string;
  completionToken: string;
  mode: AdNetworkMode;
  pointsAwarded: number;
  reason?: 'daily_limit_reached' | 'closed_early' | 'invalid_session';
}

interface ExactRunTwaBridge {
  showRewardedAd?: (
    adUnitId: string,
    sessionToken: string
  ) => Promise<{ rewarded: boolean }>;
}

declare global {
  interface Window {
    ExactRunAdBridge?: ExactRunTwaBridge;
  }
}

function generateSecureToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `${Date.now().toString(36)}_${rand}`.slice(0, 24);
}

/**
 * Starts a user-initiated rewarded ad session only when daily ad allowance remains.
 */
export function createRewardedAdSession(todayAdsWatched: number): RewardedAdSession | null {
  if (!isRewardedAdsEnabled(AD_CONFIG) || todayAdsWatched >= AD_CONFIG.dailyMaxAds) {
    return null;
  }

  const mode = resolveActiveAdMode(AD_CONFIG);
  return {
    sessionId: `adses_${Date.now()}_${generateSecureToken().slice(0, 8)}`,
    completionToken: generateSecureToken(),
    mode,
    publisherId: AD_CONFIG.publisherId,
    adUnitId: AD_CONFIG.rewardedAdUnitId,
    startedAtPerfMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    requiredWatchMs: AD_CONFIG.previewDurationSec * 1000,
    rewardPoints: AD_CONFIG.pointsPerRewardedAd,
  };
}

/**
 * Optional native / live SDK adapter hook.
 * Returns 'handled' if a native TWA/AdMob bridge completed playback directly,
 * 'rejected' if closed early by the user, or 'use_web_modal' to present the in-app rewarded player.
 */
export async function tryNativeTwaRewardedAd(
  session: RewardedAdSession
): Promise<'handled_rewarded' | 'rejected' | 'use_web_modal'> {
  if (!isRewardedAdsEnabled(AD_CONFIG)) {
    return 'rejected';
  }
  if (session.mode === 'preview') {
    return 'use_web_modal';
  }

  if (
    session.mode === 'admob_twa' &&
    typeof window !== 'undefined' &&
    typeof window.ExactRunAdBridge?.showRewardedAd === 'function'
  ) {
    try {
      const outcome = await window.ExactRunAdBridge.showRewardedAd(
        session.adUnitId,
        session.completionToken
      );
      return outcome?.rewarded ? 'handled_rewarded' : 'rejected';
    } catch {
      return 'rejected';
    }
  }

  // AdSense IMA / Custom Web SDK slots render inside the clean modal container
  return 'use_web_modal';
}

/**
 * Verifies monotonic elapsed time so rewarded points cannot be claimed early or spoofed.
 */
export function verifyAndCompleteRewardedAd(
  session: RewardedAdSession | null,
  todayAdsWatched: number
): RewardedAdCompletionResult {
  if (!session || !isRewardedAdsEnabled(AD_CONFIG)) {
    return {
      completed: false,
      sessionId: '',
      completionToken: '',
      mode: 'preview',
      pointsAwarded: 0,
      reason: 'invalid_session',
    };
  }

  if (todayAdsWatched >= AD_CONFIG.dailyMaxAds) {
    return {
      completed: false,
      sessionId: session.sessionId,
      completionToken: session.completionToken,
      mode: session.mode,
      pointsAwarded: 0,
      reason: 'daily_limit_reached',
    };
  }

  const nowPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsedMs = nowPerfMs - session.startedAtPerfMs;

  // Enforce full watch duration (small 250ms rAF frame tolerance)
  if (elapsedMs + 250 < session.requiredWatchMs) {
    return {
      completed: false,
      sessionId: session.sessionId,
      completionToken: session.completionToken,
      mode: session.mode,
      pointsAwarded: 0,
      reason: 'closed_early',
    };
  }

  return {
    completed: true,
    sessionId: session.sessionId,
    completionToken: session.completionToken,
    mode: session.mode,
    pointsAwarded: AD_CONFIG.pointsPerRewardedAd,
  };
}
