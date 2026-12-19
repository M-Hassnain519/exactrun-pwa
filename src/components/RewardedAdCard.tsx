import { useState } from 'react';
import { Gift, Tv } from 'lucide-react';
import {
  AD_CONFIG,
  hasNativeAdBridge,
  isLiveAdNetworkConfigured,
  isRewardedAdsEnabled,
} from '../utils/adConfig';
import {
  createRewardedAdSession,
  RewardedAdCompletionResult,
  RewardedAdSession,
  tryNativeTwaRewardedAd,
  verifyAndCompleteRewardedAd,
} from '../utils/adService';
import {
  DAILY_AD_POINTS_CAP,
  MAX_REWARDED_ADS_PER_DAY,
  REWARDED_AD_POINTS,
} from '../utils/gamification';
import { RewardedAdModal } from './RewardedAdModal';

interface RewardedAdCardProps {
  todayAdsWatched: number;
  todayAdPoints: number;
  onRewardedAdClaimed: (result: RewardedAdCompletionResult) => void;
  onModalOpenChange?: (open: boolean) => void;
}

export function RewardedAdCard({
  todayAdsWatched,
  todayAdPoints,
  onRewardedAdClaimed,
  onModalOpenChange,
}: RewardedAdCardProps) {
  const [activeAdSession, setActiveAdSession] =
    useState<RewardedAdSession | null>(null);
  const [adFeedback, setAdFeedback] = useState<{
    type: 'success' | 'info';
    text: string;
  } | null>(null);

  if (!isRewardedAdsEnabled()) {
    return null;
  }

  const adsRemainingToday = Math.max(
    0,
    MAX_REWARDED_ADS_PER_DAY - todayAdsWatched
  );
  const adCapReached = adsRemainingToday === 0;
  const adProgressPct = Math.min(
    100,
    Math.round((todayAdsWatched / MAX_REWARDED_ADS_PER_DAY) * 100)
  );
  const liveAdsConfigured = isLiveAdNetworkConfigured() || hasNativeAdBridge();

  const handleStartRewardedAd = async () => {
    setAdFeedback(null);
    const session = createRewardedAdSession(todayAdsWatched);
    if (!session) {
      setAdFeedback({
        type: 'info',
        text:
          todayAdsWatched >= MAX_REWARDED_ADS_PER_DAY
            ? 'Daily limit of 3 rewarded ads reached. Resets at midnight.'
            : 'Rewarded ads are currently unavailable.',
      });
      return;
    }

    try {
      const nativeOutcome = await tryNativeTwaRewardedAd(session);
      if (nativeOutcome === 'handled_rewarded') {
        const verified = verifyAndCompleteRewardedAd(
          { ...session, startedAtPerfMs: 0 },
          todayAdsWatched
        );
        if (verified.completed) {
          onRewardedAdClaimed(verified);
          setAdFeedback({
            type: 'success',
            text: `+${REWARDED_AD_POINTS} bonus points added to Total & Weekly Points.`,
          });
        }
        return;
      }
      if (nativeOutcome === 'rejected') {
        setAdFeedback({
          type: 'info',
          text: 'Ad closed early — 0 points awarded.',
        });
        return;
      }

      onModalOpenChange?.(true);
      setActiveAdSession(session);
    } catch {
      setActiveAdSession(null);
      onModalOpenChange?.(false);
      setAdFeedback({
        type: 'info',
        text: 'Could not load rewarded ad right now.',
      });
    }
  };

  const handleCompleteAdModal = (result: RewardedAdCompletionResult) => {
    setActiveAdSession(null);
    onModalOpenChange?.(false);
    if (!result.completed) {
      setAdFeedback({
        type: 'info',
        text:
          result.reason === 'daily_limit_reached'
            ? `Daily limit of ${MAX_REWARDED_ADS_PER_DAY} rewarded ads reached. Resets at midnight.`
            : 'Ad closed early — 0 points awarded.',
      });
      return;
    }
    if (todayAdsWatched >= MAX_REWARDED_ADS_PER_DAY) {
      setAdFeedback({
        type: 'info',
        text: `Daily limit of ${MAX_REWARDED_ADS_PER_DAY} rewarded ads reached. Resets at midnight.`,
      });
      return;
    }
    onRewardedAdClaimed(result);
    setAdFeedback({
      type: 'success',
      text: `+${REWARDED_AD_POINTS} bonus points added to Total & Weekly Points.`,
    });
  };

  const handleCancelAdModalEarly = () => {
    setActiveAdSession(null);
    onModalOpenChange?.(false);
    setAdFeedback({
      type: 'info',
      text: 'Ad closed early — 0 points awarded.',
    });
  };

  return (
    <>
      <section
        aria-label="Earn bonus points with rewarded ads"
        className="rounded-2xl border border-[#DCE7E2] bg-white p-5 shadow-2xs sm:p-6 dark:border-[#1A352C] dark:bg-[#0D1E19]"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Gift className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Earn Bonus Points
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Optional rewarded ad · +{REWARDED_AD_POINTS} pts per ad (max 3/day, +
              {DAILY_AD_POINTS_CAP} pts/day) added to Total &amp; Weekly Points.
              Separate from your 50 pts/day running cap and +5 streak bonus.
            </p>
          </div>

          <button
            type="button"
            disabled={adCapReached}
            onClick={() => void handleStartRewardedAd()}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
          >
            <Tv className="h-4 w-4" />
            <span>
              {adCapReached
                ? `Daily Limit Reached (${MAX_REWARDED_ADS_PER_DAY}/${MAX_REWARDED_ADS_PER_DAY})`
                : `Watch Ad (+${REWARDED_AD_POINTS} pts)`}
            </span>
          </button>
        </div>

        <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-100">
              {todayAdsWatched} / {MAX_REWARDED_ADS_PER_DAY} ads watched today
            </span>
            <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              +{todayAdPoints} / +{DAILY_AD_POINTS_CAP} pts today
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all dark:bg-emerald-500"
              style={{ width: `${adProgressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {adCapReached
                ? 'Daily ad limit reached · Resets automatically at midnight'
                : `${adsRemainingToday} ${
                    adsRemainingToday === 1 ? 'reward' : 'rewards'
                  } left today · Resets at midnight`}
            </span>
            {!liveAdsConfigured && (
              <span>{AD_CONFIG.previewDurationSec}s fallback timer reward</span>
            )}
          </div>

          {adFeedback && (
            <p
              className={`pt-1 text-xs font-medium ${
                adFeedback.type === 'success'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
              role="status"
            >
              {adFeedback.text}
            </p>
          )}
        </div>
      </section>

      {activeAdSession && (
        <RewardedAdModal
          session={activeAdSession}
          todayAdsWatched={todayAdsWatched}
          dailyMaxAds={MAX_REWARDED_ADS_PER_DAY}
          onComplete={handleCompleteAdModal}
          onCancelEarly={handleCancelAdModalEarly}
        />
      )}
    </>
  );
}
