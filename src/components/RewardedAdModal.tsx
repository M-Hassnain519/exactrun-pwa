import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, CheckCircle2, ShieldAlert, Timer, X } from 'lucide-react';
import { isRewardedAdsEnabled } from '../utils/adConfig';
import {
  RewardedAdCompletionResult,
  RewardedAdSession,
  verifyAndCompleteRewardedAd,
} from '../utils/adService';
import AdsterraBanner300x250 from './AdsterraBanner300x250';

interface RewardedAdModalProps {
  session: RewardedAdSession;
  todayAdsWatched: number;
  dailyMaxAds: number;
  onComplete: (result: RewardedAdCompletionResult) => void;
  onCancelEarly: () => void;
}

export function RewardedAdModal({
  session,
  todayAdsWatched,
  dailyMaxAds,
  onComplete,
  onCancelEarly,
}: RewardedAdModalProps) {
  const rafIdRef = useRef<number | null>(null);
  const onCancelEarlyRef = useRef(onCancelEarly);
  useEffect(() => {
    onCancelEarlyRef.current = onCancelEarly;
  }, [onCancelEarly]);

  const [remainingMs, setRemainingMs] = useState<number>(() =>
    Math.max(
      0,
      session.requiredWatchMs -
        ((typeof performance !== 'undefined' ? performance.now() : Date.now()) -
          session.startedAtPerfMs)
    )
  );
  const [claimError, setClaimError] = useState<string | null>(null);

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

    const stopRaf = () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };

    const tick = () => {
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const nextRemaining = Math.max(
        0,
        session.requiredWatchMs - (nowPerf - session.startedAtPerfMs)
      );
      setRemainingMs(nextRemaining);
      if (nextRemaining > 0) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        stopRaf();
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        stopRaf();
        tick();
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
      stopRaf();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [canRender, session.requiredWatchMs, session.startedAtPerfMs]);

  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const totalSec = Math.max(1, Math.round(session.requiredWatchMs / 1000));
  const progressPct = Math.min(
    100,
    Math.max(0, ((session.requiredWatchMs - remainingMs) / session.requiredWatchMs) * 100)
  );

  const handleClaim = () => {
    if (!isCompleted) return;
    const result = verifyAndCompleteRewardedAd(session, todayAdsWatched);
    if (!result.completed) {
      setClaimError(
        result.reason === 'daily_limit_reached'
          ? 'Daily rewarded ad limit reached.'
          : 'Please wait for the ad timer to finish.'
      );
      return;
    }
    onComplete(result);
  };

  if (!canRender) {
    return null;
  }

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
              Sponsored Reward · +{session.rewardPoints} pts · Today {todayAdsWatched} / {dailyMaxAds}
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
          <AdsterraBanner300x250 enabled reserveSlot />

          {/* Viewing Timer & Progress */}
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
                    : `Viewing ad (${totalSec}s)`}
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

