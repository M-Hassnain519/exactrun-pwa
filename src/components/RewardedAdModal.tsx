import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, CheckCircle2, Play, ShieldAlert, X } from 'lucide-react';
import { isRewardedAdsEnabled } from '../utils/adConfig';
import {
  RewardedAdCompletionResult,
  RewardedAdSession,
  verifyAndCompleteRewardedAd,
} from '../utils/adService';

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

  const isPreviewMode = session.mode === 'preview';

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Rewarded Ad Player"
    >
      <div className="relative z-[1] flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#FFFFFF] shadow-2xl dark:border-slate-800 dark:bg-[#0F172A]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-[#FFFFFF] px-5 py-3.5 dark:border-slate-800 dark:bg-[#0F172A]">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Rewarded Ad Bonus
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isPreviewMode ? 'Preview Mode · Test Ad' : 'Sponsored Rewarded Slot'}
              {' · '}
              Today {todayAdsWatched} / {dailyMaxAds}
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
          {/* Preview / Ad Slot Frame */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center dark:border-slate-800 dark:bg-slate-950">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-600/20 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-950/60 dark:text-emerald-400">
              {isCompleted ? (
                <CheckCircle2 className="h-6 w-6" />
              ) : (
                <Play className="h-6 w-6" />
              )}
            </div>

            <div className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
              {isPreviewMode
                ? 'Preview Rewarded Flow (Non-Monetized)'
                : session.adUnitId
                ? `Sponsored Rewarded Slot · ${session.adUnitId}`
                : 'Sponsored Rewarded Slot'}
            </div>

            <div className="mt-2 font-mono text-4xl font-bold tabular-nums text-slate-900 dark:text-white">
              {isCompleted ? '0s' : `${remainingSec}s`}
            </div>

            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
              {isCompleted
                ? `Completed (${totalSec}s). Tap Claim below to add +${session.rewardPoints} points.`
                : `Watch to completion to unlock +${session.rewardPoints} bonus points.`}
            </p>

            {/* Progress Bar */}
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-600 transition-[width] duration-150 dark:bg-emerald-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {isPreviewMode && (
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Preview mode simulates the {totalSec}-second rewarded flow safely before live AdSense/AdMob unit IDs are added.
              </p>
            )}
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
