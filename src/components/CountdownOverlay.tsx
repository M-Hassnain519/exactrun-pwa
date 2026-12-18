import { useEffect, useRef, useState } from 'react';
import { FastForward, Plus, X } from 'lucide-react';
import { SignalQuality } from '../types/run';
import { playCountdownTick } from '../utils/feedback';
import { AppTheme } from '../utils/theme';
import { BrandLogo } from './BrandLogo';
import { SignalIndicator } from './SignalIndicator';

interface CountdownOverlayProps {
  startTimestamp: number;
  initialDurationMs: number;
  targetKm: number | null;
  goalLabel?: string;
  signalQuality: SignalQuality;
  accuracyMeters: number | null;
  theme: AppTheme;
  onComplete: () => void;
  onSkip: () => void;
  onCancel: () => void;
}

const RING_RADIUS = 84;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function CountdownOverlay({
  startTimestamp,
  initialDurationMs,
  targetKm,
  goalLabel,
  signalQuality,
  accuracyMeters,
  theme,
  onComplete,
  onSkip,
  onCancel,
}: CountdownOverlayProps) {
  const startTimestampRef = useRef<number>(startTimestamp);
  const durationMsRef = useRef<number>(initialDurationMs);
  const rafIdRef = useRef<number | null>(null);
  const finishedRef = useRef<boolean>(false);
  const lastTickSecRef = useRef<number>(Math.ceil(initialDurationMs / 1000));
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const [totalDurationMs, setTotalDurationMs] = useState<number>(initialDurationMs);
  const [remainingMs, setRemainingMs] = useState<number>(() =>
    Math.max(0, initialDurationMs - (performance.now() - startTimestamp))
  );

  useEffect(() => {
    const stopRaf = () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };

    const step = () => {
      if (finishedRef.current) return;

      const elapsedMs = performance.now() - startTimestampRef.current;
      const nextRemainingMs = Math.max(0, durationMsRef.current - elapsedMs);

      if (nextRemainingMs <= 0) {
        finishedRef.current = true;
        stopRaf();
        setRemainingMs(0);
        onCompleteRef.current();
        return;
      }

      const wholeSec = Math.ceil(nextRemainingMs / 1000);
      if (wholeSec < lastTickSecRef.current) {
        lastTickSecRef.current = wholeSec;
        playCountdownTick(false);
      }

      setRemainingMs(nextRemainingMs);
      rafIdRef.current = window.requestAnimationFrame(step);
    };

    rafIdRef.current = window.requestAnimationFrame(step);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !finishedRef.current) {
        stopRaf();
        step();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stopRaf();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const handleAddTenSeconds = () => {
    if (finishedRef.current) return;
    durationMsRef.current += 10_000;
    const elapsedMs = performance.now() - startTimestampRef.current;
    const nextRemainingMs = Math.max(0, durationMsRef.current - elapsedMs);
    lastTickSecRef.current = Math.ceil(nextRemainingMs / 1000);
    setTotalDurationMs(durationMsRef.current);
    setRemainingMs(nextRemainingMs);
  };

  const handleSkip = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    onSkip();
  };

  const handleCancel = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    onCancel();
  };

  const displaySeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const progressRatio =
    totalDurationMs > 0
      ? Math.min(1, Math.max(0, remainingMs / totalDurationMs))
      : 0;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressRatio);
  const isGpsLocked = signalQuality === 'strong' || signalQuality === 'good';

  return (
    <div
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-between bg-[#F8FAFC]/96 px-5 py-8 backdrop-blur-md dark:bg-[#0B111E]/96"
      role="dialog"
      aria-modal="true"
      aria-label="Pre-run GPS countdown"
    >
      <div className="w-full max-w-md space-y-3">
        <div className="flex items-center justify-between">
          <BrandLogo theme={theme} size="lg" />
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {goalLabel || (targetKm ? `Target ${targetKm.toFixed(1)} km` : 'Free Run')}
          </span>
        </div>
        <SignalIndicator quality={signalQuality} accuracyMeters={accuracyMeters} />
      </div>

      <div className="flex flex-col items-center text-center">
        <span className="text-xs font-semibold tracking-wide text-emerald-700 dark:text-emerald-400">
          Starting in
        </span>

        {/* Smooth 60fps real-time progress ring */}
        <div className="relative mt-4 flex h-48 w-48 items-center justify-center">
          <svg
            className="h-full w-full -rotate-90"
            viewBox="0 0 192 192"
            aria-hidden="true"
          >
            <circle
              cx="96"
              cy="96"
              r={RING_RADIUS}
              fill="none"
              className="stroke-slate-200 dark:stroke-slate-800"
              strokeWidth="8"
            />
            <circle
              cx="96"
              cy="96"
              r={RING_RADIUS}
              fill="none"
              stroke="#059669"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <div
              className="font-display text-7xl leading-none font-bold tabular-nums text-slate-900 dark:text-white"
              aria-live="off"
            >
              {displaySeconds}
            </div>
            <span className="mt-1.5 text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
              {(remainingMs / 1000).toFixed(1)}s
            </span>
          </div>
        </div>

        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          {isGpsLocked
            ? 'GPS locked — tap Skip anytime to go now'
            : 'Hold steady for a clean GPS start lock'}
        </p>

        <button
          type="button"
          onClick={handleAddTenSeconds}
          className="mt-5 inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-50 px-5 py-2.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
        >
          <Plus className="h-4 w-4" />
          <span>+10s for GPS Lock</span>
        </button>
      </div>

      <div className="grid w-full max-w-md grid-cols-2 gap-3">
        <button
          type="button"
          onClick={handleCancel}
          className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
          <span>Cancel</span>
        </button>
        <button
          type="button"
          onClick={handleSkip}
          className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          <FastForward className="h-4 w-4" />
          <span>Skip</span>
        </button>
      </div>
    </div>
  );
}
