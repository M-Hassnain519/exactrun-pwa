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
          className="fixed top-4 right-4 left-4 z-50 mx-auto max-w-lg"
          role="status"
          aria-live="polite"
        >
          <button
            type="button"
            onClick={onDismiss}
            className="flex w-full items-center justify-between gap-4 rounded-2xl border border-emerald-500/40 bg-white/95 px-5 py-3.5 text-left shadow-xl shadow-slate-900/10 backdrop-blur-md focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-emerald-500/30 dark:bg-slate-900/95 dark:shadow-black/40"
          >
            <div>
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {headline}
              </div>
              <div className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
                Elapsed {formatDuration(split.cumulativeDurationSec)}
              </div>
            </div>
            <div className="text-right">
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatPace(split.paceSecPerKm)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">min / km</div>
            </div>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
