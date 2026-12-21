import { AnimatePresence, motion } from 'motion/react';
import { SplitRecord } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';

interface SplitBannerProps {
  split: SplitRecord | null;
  interval?: '500m' | '1km';
  onDismiss: () => void;
}

export function SplitBanner({
  split,
  interval = '1km',
  onDismiss,
}: SplitBannerProps) {
  const headline = split
    ? interval === '500m'
      ? `Split #${split.kmIndex} · ${(split.kmIndex * 0.5).toFixed(1)} km Complete`
      : `Kilometer ${split.kmIndex} Complete`
    : '';

  return (
    <AnimatePresence>
      {split && (
        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -16 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="fixed top-[max(1rem,env(safe-area-inset-top))] right-4 left-4 z-50 mx-auto max-w-lg"
          role="status"
          aria-live="polite"
        >
          <button
            type="button"
            onClick={onDismiss}
            className="flex min-h-[64px] w-full items-center justify-between gap-4 rounded-er-lg border border-er-brand-border bg-er-surface/95 px-4 py-3 text-left shadow-er-elevated backdrop-blur-md transition-colors hover:bg-er-surface-elevated sm:px-5"
          >
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-er-brand-soft-fg">
                {headline}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-er-secondary tabular-nums sm:text-sm">
                <span>Split {formatDuration(split.splitDurationSec)}</span>
                <span aria-hidden="true" className="text-er-border-strong">·</span>
                <span className="text-er-muted">
                  Total {formatDuration(split.cumulativeDurationSec)}
                </span>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="flex items-baseline justify-end gap-1 whitespace-nowrap">
                <span className="er-metric text-xl leading-none text-er-brand-soft-fg sm:text-2xl">
                  {formatPace(split.paceSecPerKm)}
                </span>
                <span className="text-[11px] font-semibold text-er-muted">
                  /km
                </span>
              </div>
              <div className="er-caption mt-0.5">Split pace</div>
            </div>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
