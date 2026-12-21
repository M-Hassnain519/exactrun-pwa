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
import { Button, Card, Divider } from './ui';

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
      <Card
        as="section"
        aria-label="Earn bonus points with rewarded ads"
        padding="lg"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Gift
                className="h-4 w-4 shrink-0 text-er-brand-soft-fg"
                aria-hidden="true"
              />
              <h2 className="er-section-title">Earn Bonus Points</h2>
            </div>
            <p className="text-xs leading-relaxed text-er-muted">
              Optional rewarded ad · +{REWARDED_AD_POINTS} pts per ad (max 3/day, +
              {DAILY_AD_POINTS_CAP} pts/day) added to Total &amp; Weekly Points.
              Separate from your 50 pts/day running cap and +5 streak bonus.
            </p>
          </div>

          <Button
            variant="primary"
            size="lg"
            disabled={adCapReached}
            onClick={() => void handleStartRewardedAd()}
            className="text-xs"
          >
            <Tv className="h-4 w-4" aria-hidden="true" />
            <span>
              {adCapReached
                ? `Daily Limit Reached (${MAX_REWARDED_ADS_PER_DAY}/${MAX_REWARDED_ADS_PER_DAY})`
                : `Watch Ad (+${REWARDED_AD_POINTS} pts)`}
            </span>
          </Button>
        </div>

        <Divider className="my-4" />

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-semibold tabular-nums text-er-primary">
              {todayAdsWatched} / {MAX_REWARDED_ADS_PER_DAY} ads watched today
            </span>
            <span className="font-mono font-semibold tabular-nums text-er-brand-soft-fg">
              +{todayAdPoints} / +{DAILY_AD_POINTS_CAP} pts today
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-er-surface-muted">
            <div
              className="h-full rounded-full bg-er-brand transition-all"
              style={{ width: `${adProgressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 er-caption">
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
                  ? 'text-er-success-fg'
                  : 'text-er-secondary'
              }`}
              role="status"
            >
              {adFeedback.text}
            </p>
          )}
        </div>
      </Card>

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
