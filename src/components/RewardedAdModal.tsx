import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  Timer,
  X,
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

  // Reset modal-local transient state whenever a new rewarded ad session starts.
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

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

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

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancelEarlyRef.current();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      stopInterval();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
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
        setClaimError('This reward session is no longer valid. Please close and try again.');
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

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Rewarded Ad Bonus"
    >
      <div className="relative z-[1] flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#FFFFFF] shadow-2xl dark:border-slate-800 dark:bg-[#0F172A]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-[#FFFFFF] px-5 py-3.5 dark:border-slate-800 dark:bg-[#0F172A]">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Rewarded Ad Bonus
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {modeSubtitle} · +{session.rewardPoints} pts · Today {todayAdsWatched} / {dailyMaxAds}
            </p>
          </div>

          <button
            type="button"
            onClick={onCancelEarly}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label={isCompleted ? 'Close ad dialog' : 'Cancel ad early without reward'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto overscroll-contain bg-[#FFFFFF] p-5 dark:bg-[#0F172A]">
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
                <button
                  type="button"
                  onClick={handleRetryAd}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry Ad (keeps timer running)</span>
                </button>
              </div>
            )}
          </div>

          {/* Viewing / Fallback Timer & Progress */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                {isCompleted ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Timer className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>
                  {isCompleted
                    ? `Completed (${totalSec}s)`
                    : adStatus === 'loaded'
                      ? `Viewing ad (${totalSec}s)`
                      : `Fallback timer (${totalSec}s)`}
                </span>
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                {isCompleted ? 'Ready' : `${remainingSec}s`}
              </span>
            </div>

            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-600 transition-[width] duration-150 dark:bg-emerald-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              {isCompleted
                ? `Tap Claim below to add +${session.rewardPoints} bonus points to Total & Weekly Points.`
                : `Keep this window open for ${remainingSec}s to unlock +${session.rewardPoints} bonus points.`}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {statusLine}
            </p>
          </div>

          {!isCompleted && (
            <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Closing before the timer reaches 0s awards 0 points and does not use your daily ad allowance.
              </span>
            </div>
          )}

          {claimError && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
              {claimError}
            </p>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={onCancelEarly}
              className="flex min-h-[46px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {isCompleted ? 'Cancel (No Reward)' : 'Close Early (No Reward)'}
            </button>

            <button
              type="button"
              disabled={!isCompleted}
              onClick={handleClaim}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
            >
              <Award className="h-4 w-4" />
              <span>
                {isCompleted
                  ? `Claim +${session.rewardPoints} Points`
                  : `Wait ${remainingSec}s...`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}

