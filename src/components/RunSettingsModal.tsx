import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  PauseCircle,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CountdownDuration,
  SplitAlertCueMode,
  SplitAlertInterval,
} from '../utils/feedback';

interface RunSettingsModalProps {
  countdownSec: CountdownDuration;
  onSelectCountdownSec: (sec: CountdownDuration) => void;
  autoPauseEnabled: boolean;
  onToggleAutoPause: () => void;
  voiceAlertsEnabled: boolean;
  onToggleVoiceAlerts: () => void;
  splitAlertInterval: SplitAlertInterval;
  onSelectSplitAlertInterval: (interval: SplitAlertInterval) => void;
  splitAlertCueMode: SplitAlertCueMode;
  onSelectSplitAlertCueMode: (mode: SplitAlertCueMode) => void;
  onClose: () => void;
}

const COUNTDOWN_OPTIONS: Array<{ label: string; value: CountdownDuration }> = [
  { label: 'Off', value: 0 },
  { label: '3s', value: 3 },
  { label: '5s', value: 5 },
];

const CUE_MODE_OPTIONS: Array<{ label: string; value: SplitAlertCueMode }> = [
  { label: 'Voice Cue', value: 'voice' },
  { label: 'Beep + Vibrate', value: 'beep_vibrate' },
  { label: 'Vibrate Only', value: 'vibrate' },
];

export function RunSettingsModal({
  countdownSec,
  onSelectCountdownSec,
  autoPauseEnabled,
  onToggleAutoPause,
  voiceAlertsEnabled,
  onToggleVoiceAlerts,
  splitAlertInterval,
  onSelectSplitAlertInterval,
  splitAlertCueMode,
  onSelectSplitAlertCueMode,
  onClose,
}: RunSettingsModalProps) {
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Run Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative z-[1] flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0F172A]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-white px-5 py-4 dark:border-slate-800 dark:bg-[#0F172A]">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Run Settings
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Countdown, auto-pause, and split alerts.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close run settings"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Start Countdown */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Start Countdown
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Delay before recording begins
              </span>
            </div>
            <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
              {COUNTDOWN_OPTIONS.map((opt) => {
                const selected = countdownSec === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => onSelectCountdownSec(opt.value)}
                    className={`min-h-[34px] rounded-full px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Auto-Pause */}
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Auto-Pause
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                {autoPauseEnabled
                  ? 'Pauses after 10s stopped'
                  : 'Off for timed/benchmark runs'}
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleAutoPause}
              aria-pressed={autoPauseEnabled}
              className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                autoPauseEnabled
                  ? 'border-emerald-600/30 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <PauseCircle className="h-3.5 w-3.5" />
              <span>{autoPauseEnabled ? 'On' : 'Off'}</span>
            </button>
          </div>

          {/* Split & Goal Alerts */}
          <div className="space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Split &amp; Goal Alerts
              </span>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
                  {(['500m', '1km'] as SplitAlertInterval[]).map((intervalOpt) => {
                    const selected = splitAlertInterval === intervalOpt;
                    return (
                      <button
                        key={intervalOpt}
                        type="button"
                        onClick={() => onSelectSplitAlertInterval(intervalOpt)}
                        className={`min-h-[30px] rounded-full px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                        }`}
                      >
                        {intervalOpt === '500m' ? '500m' : '1 km'}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={onToggleVoiceAlerts}
                  aria-pressed={voiceAlertsEnabled}
                  className={`inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                    voiceAlertsEnabled
                      ? 'border-emerald-600/30 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {voiceAlertsEnabled ? (
                    <>
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>On</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="h-3.5 w-3.5" />
                      <span>Off</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {voiceAlertsEnabled && (
              <div className="flex flex-wrap gap-1.5">
                {CUE_MODE_OPTIONS.map((modeOpt) => {
                  const active = splitAlertCueMode === modeOpt.value;
                  return (
                    <button
                      key={modeOpt.value}
                      type="button"
                      onClick={() => onSelectSplitAlertCueMode(modeOpt.value)}
                      className={`min-h-[34px] flex-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {modeOpt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 justify-end border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-emerald-600 px-6 text-sm font-bold text-white transition-colors hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
