import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  Timer,
} from 'lucide-react';
import {
  hasNativeAdBridge,
  isLiveAdNetworkConfigured,
  isRewardedAdsEnabled,
} from '../utils/adConfig';
import {
  RewardedAdCompletionResult,
  RewardedAdSession,
  verifyAndCompleteRewardedAd,
} from '../utils/adService';
import AdsterraBanner300x250, {
  BannerFailureReason,
  BannerStatus,
} from './AdsterraBanner300x250';
import { Button, Dialog } from './ui';

interface RewardedAdModalProps {
  session: RewardedAdSession;
  todayAdsWatched: number;
  dailyMaxAds: number;
  onComplete: (result: RewardedAdCompletionResult) => void;
  onCancelEarly: () => void;
}

function getNowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function RewardedAdModal({
  session,
  todayAdsWatched,
  dailyMaxAds,
  onComplete,
  onCancelEarly,
}: RewardedAdModalProps) {
  const intervalIdRef = useRef<number | null>(null);
  const onCancelEarlyRef = useRef(onCancelEarly);
  useEffect(() => {
    onCancelEarlyRef.current = onCancelEarly;
  }, [onCancelEarly]);

  const isLiveSdkConfigured =
    isLiveAdNetworkConfigured() || hasNativeAdBridge();

  const [remainingMs, setRemainingMs] = useState<number>(() =>
    Math.max(
      0,
      session.requiredWatchMs - (getNowMs() - session.startedAtPerfMs)
    )
  );
  const [claimError, setClaimError] = useState<string | null>(null);
  const [adStatus, setAdStatus] = useState<BannerStatus>('loading');
  const [adFailureReason, setAdFailureReason] =
    useState<BannerFailureReason>(null);
  const [retryAttempt, setRetryAttempt] = useState<number>(0);

  const handleBannerStatusChange = useCallback(
    (nextStatus: BannerStatus, reason: BannerFailureReason) => {
      setAdStatus(nextStatus);
      setAdFailureReason(reason);
    },
    []
  );

  useEffect(() => {
    setRemainingMs(
      Math.max(
        0,
        session.requiredWatchMs - (getNowMs() - session.startedAtPerfMs)
      )
    );
    setClaimError(null);
    setAdStatus('loading');
    setAdFailureReason(null);
    setRetryAttempt(0);
  }, [session.sessionId, session.requiredWatchMs, session.startedAtPerfMs]);

  const canRender = Boolean(
    session &&
      session.sessionId &&
      session.rewardPoints > 0 &&
      isRewardedAdsEnabled()
  );

  const isCompleted = remainingMs <= 0;

  useEffect(() => {
    if (!canRender) return;

    const stopInterval = () => {
      if (intervalIdRef.current !== null) {
        window.clearInterval(intervalIdRef.current);
        intervalIdRef.current = null;
      }
    };

    const syncRemaining = () => {
      const nextRemaining = Math.max(
        0,
        session.requiredWatchMs - (getNowMs() - session.startedAtPerfMs)
      );
      setRemainingMs(nextRemaining);
      if (nextRemaining <= 0) {
        stopInterval();
      }
    };

    syncRemaining();
    intervalIdRef.current = window.setInterval(syncRemaining, 250);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncRemaining();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stopInterval();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    canRender,
    session.sessionId,
    session.requiredWatchMs,
    session.startedAtPerfMs,
  ]);

  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const totalSec = Math.max(1, Math.round(session.requiredWatchMs / 1000));
  const progressPct = Math.min(
    100,
    Math.max(
      0,
      ((session.requiredWatchMs - remainingMs) / session.requiredWatchMs) * 100
    )
  );

  const handleRetryAd = () => {
    setClaimError(null);
    setAdStatus('loading');
    setAdFailureReason(null);
    setRetryAttempt((prev) => prev + 1);
  };

  const handleClaim = () => {
    const liveRemaining = Math.max(
      0,
      session.requiredWatchMs - (getNowMs() - session.startedAtPerfMs)
    );
    if (liveRemaining > 250) {
      setRemainingMs(liveRemaining);
      setClaimError('Please wait for the timer to reach 0s before claiming.');
      return;
    }

    const result = verifyAndCompleteRewardedAd(session, todayAdsWatched);
    if (!result.completed) {
      if (result.reason === 'closed_early') {
        setRemainingMs(
          Math.max(
            0,
            session.requiredWatchMs - (getNowMs() - session.startedAtPerfMs)
          )
        );
        setClaimError('Please wait for the timer to finish before claiming.');
      } else if (result.reason === 'daily_limit_reached') {
        setClaimError(
          `Daily rewarded ad limit reached (${dailyMaxAds}/${dailyMaxAds}). Resets at midnight.`
        );
      } else {
        setClaimError(
          'This reward session is no longer valid. Please close and try again.'
        );
      }
      return;
    }

    setClaimError(null);
    onComplete(result);
  };

  if (!canRender) {
    return null;
  }

  const modeSubtitle = isLiveSdkConfigured
    ? 'Live Rewarded Ad'
    : 'Fallback Timer Mode';

  const statusLine = (() => {
    if (adStatus === 'loaded') {
      return 'Ad loaded · Complete the timer to claim your bonus.';
    }
    if (adStatus === 'loading') {
      return isLiveSdkConfigured
        ? 'Loading ad · Fallback timer is running.'
        : 'No live rewarded SDK configured · Checking display banner while timer runs.';
    }
    if (adFailureReason === 'offline') {
      return 'Offline · Fallback timer active so you can still claim your bonus.';
    }
    if (adFailureReason === 'network_or_blocked') {
      return 'Ad blocked or DNS/network error · Fallback timer active.';
    }
    if (!isLiveSdkConfigured) {
      return 'No live SDK configured · Fallback timer active.';
    }
    return 'No ad fill available · Fallback timer active.';
  })();

  return (
    <Dialog
      title="Rewarded Ad Bonus"
      subtitle={`${modeSubtitle} · +${session.rewardPoints} pts · Today ${todayAdsWatched} / ${dailyMaxAds}`}
      ariaLabel="Rewarded Ad Bonus"
      closeLabel={
        isCompleted ? 'Close ad dialog' : 'Cancel ad early without reward'
      }
      closeOnBackdrop={false}
      maxWidth="md"
      onClose={() => onCancelEarlyRef.current()}
      bodyClassName="space-y-4 p-5"
    >
      {/* Fixed 300x250 Ad Slot (zero layout shift) */}
      <div className="space-y-2">
        <AdsterraBanner300x250
          enabled
          reserveSlot
          retryAttempt={retryAttempt}
          isLiveSdkConfigured={isLiveSdkConfigured}
          onStatusChange={handleBannerStatusChange}
        />

        {adStatus === 'failed' && !isCompleted && (
          <div className="flex items-center justify-center">
            <Button variant="outline" size="sm" onClick={handleRetryAd}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry Ad (keeps timer running)</span>
            </Button>
          </div>
        )}
      </div>

      {/* Viewing / Fallback Timer & Progress */}
      <div className="rounded-er-md border border-er-border bg-er-surface-alt px-4 py-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-er-primary">
            {isCompleted ? (
              <CheckCircle2
                className="h-4 w-4 text-er-success-fg"
                aria-hidden="true"
              />
            ) : (
              <Timer
                className="h-4 w-4 text-er-brand-soft-fg"
                aria-hidden="true"
              />
            )}
            <span>
              {isCompleted
                ? `Completed (${totalSec}s)`
                : adStatus === 'loaded'
                  ? `Viewing ad (${totalSec}s)`
                  : `Fallback timer (${totalSec}s)`}
            </span>
          </span>
          <span className="er-metric text-sm">
            {isCompleted ? 'Ready' : `${remainingSec}s`}
          </span>
        </div>

        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-er-surface-muted">
          <div
            className="h-full rounded-full bg-er-brand transition-[width] duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <p className="mt-2 text-xs text-er-secondary">
          {isCompleted
            ? `Tap Claim below to add +${session.rewardPoints} bonus points to Total & Weekly Points.`
            : `Keep this window open for ${remainingSec}s to unlock +${session.rewardPoints} bonus points.`}
        </p>
        <p className="er-caption mt-1">{statusLine}</p>
      </div>

      {!isCompleted && (
        <div className="flex items-start gap-2 text-xs text-er-muted">
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-er-warning-fg"
            aria-hidden="true"
          />
          <span>
            Closing before the timer reaches 0s awards 0 points and does not use your daily ad allowance.
          </span>
        </div>
      )}

      {claimError && (
        <p className="text-xs font-medium text-er-error-fg" role="alert">
          {claimError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Button variant="outline" size="md" onClick={onCancelEarly} className="text-xs">
          {isCompleted ? 'Cancel (No Reward)' : 'Close Early (No Reward)'}
        </Button>

        <Button
          variant="primary"
          size="md"
          disabled={!isCompleted}
          onClick={handleClaim}
          className="text-xs"
        >
          <Award className="h-4 w-4" aria-hidden="true" />
          <span>
            {isCompleted
              ? `Claim +${session.rewardPoints} Points`
              : `Wait ${remainingSec}s...`}
          </span>
        </Button>
      </div>
    </Dialog>
  );
}
