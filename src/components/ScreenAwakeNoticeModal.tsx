import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Smartphone, X } from 'lucide-react';

interface ScreenAwakeNoticeModalProps {
  onDismiss: () => void;
}

export function ScreenAwakeNoticeModal({
  onDismiss,
}: ScreenAwakeNoticeModalProps) {
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onDismiss]);

  const modalContent = (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="screen-awake-notice-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onDismiss();
        }
      }}
    >
      <div className="relative z-[1] flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0F172A]">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="screen-awake-notice-title"
                className="font-display text-lg font-bold leading-snug text-slate-900 dark:text-white"
              >
                Keep Screen On During Runs
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recommended for reliable GPS tracking
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close notice"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3.5 overflow-y-auto overscroll-contain px-5 py-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <p>
            After starting a run,{' '}
            <span className="font-semibold text-slate-900 dark:text-white">
              locking or turning off your screen or minimizing the app is not preferred
            </span>
            , as mobile browsers can pause or throttle background GPS updates.
          </p>

          <p>
            Keep{' '}
            <span className="font-semibold text-slate-900 dark:text-white">
              Screen Awake
            </span>{' '}
            enabled and leave your screen on while running so ExactRun can record your distance, pace, and splits accurately.
          </p>

          <p className="border-t border-slate-100 pt-3.5 dark:border-slate-800">
            <span className="font-semibold text-slate-900 dark:text-white">
              If any location or GPS issue occurs:
            </span>{' '}
            do not lock or minimize your phone. Keep the screen on and stay in ExactRun so your GPS signal can recover smoothly.
          </p>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[44px] w-full rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600 sm:w-auto"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
