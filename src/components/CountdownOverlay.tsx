import { useEffect, useRef, useState } from 'react';
import { FastForward, Plus, X } from 'lucide-react';
import { SignalQuality } from '../types/run';
import { playCountdownTick } from '../utils/feedback';
import { AppTheme } from '../utils/theme';
import { BrandLogo } from './BrandLogo';
import { SignalIndicator } from './SignalIndicator';
import { Button } from './ui';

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
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-between bg-er-bg/96 px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Pre-run GPS countdown"
    >
      <div className="w-full max-w-md space-y-3">
        <div className="flex items-center justify-between gap-2">
          <BrandLogo theme={theme} size="lg" />
          <span className="truncate text-xs font-medium text-er-muted">
            {goalLabel || (targetKm ? `Target ${targetKm.toFixed(1)} km` : 'Free Run')}
          </span>
        </div>
        <SignalIndicator quality={signalQuality} accuracyMeters={accuracyMeters} />
      </div>

      <div className="flex flex-col items-center text-center">
        <span className="text-xs font-semibold tracking-wide text-er-brand-soft-fg">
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
              className="stroke-er-border"
              strokeWidth="8"
            />
            <circle
              cx="96"
              cy="96"
              r={RING_RADIUS}
              fill="none"
              className="stroke-er-brand"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <div
              className="font-display text-7xl leading-none font-bold tabular-nums text-er-primary"
              aria-live="off"
            >
              {displaySeconds}
            </div>
            <span className="er-caption mt-1.5 font-mono tabular-nums">
              {(remainingMs / 1000).toFixed(1)}s
            </span>
          </div>
        </div>

        <p className="mt-4 text-sm text-er-secondary">
          {isGpsLocked
            ? 'GPS locked — tap Skip anytime to go now'
            : 'Hold steady for a clean GPS start lock'}
        </p>

        <Button
          variant="secondary"
          size="lg"
          onClick={handleAddTenSeconds}
          className="mt-5"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>+10s for GPS Lock</span>
        </Button>
      </div>

      <div className="grid w-full max-w-md grid-cols-2 gap-3">
        <Button variant="outline" size="lg" onClick={handleCancel}>
          <X className="h-4 w-4" aria-hidden="true" />
          <span>Cancel</span>
        </Button>
        <Button variant="primary" size="lg" onClick={handleSkip}>
          <FastForward className="h-4 w-4" aria-hidden="true" />
          <span>Skip</span>
        </Button>
      </div>
    </div>
  );
}
