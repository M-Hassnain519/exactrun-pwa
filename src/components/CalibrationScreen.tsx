import {
  MapPin,
  MapPinOff,
  Play,
  RefreshCw,
  Share2,
  Smartphone,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SignalQuality } from '../types/run';
import { CountdownDuration } from '../utils/feedback';
import { RouteMap } from './RouteMap';
import { SignalIndicator } from './SignalIndicator';

interface CalibrationScreenProps {
  signalQuality: SignalQuality;
  accuracyMeters: number | null;
  currentPosition: { lat: number; lng: number; accuracy: number } | null;
  targetKm: number | null;
  onSelectTargetKm: (km: number | null) => void;
  countdownSec: CountdownDuration;
  onSelectCountdownSec: (sec: CountdownDuration) => void;
  voiceAlertsEnabled: boolean;
  onToggleVoiceAlerts: () => void;
  onStartRun: () => void;
  onRetryGps: () => void;
  gpsError: string | null;
}

const TARGET_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: '1 km', value: 1 },
  { label: '2 km', value: 2 },
  { label: '3 km', value: 3 },
  { label: '5 km', value: 5 },
  { label: '10 km', value: 10 },
  { label: 'Open Run', value: null },
];

const COUNTDOWN_OPTIONS: Array<{ label: string; value: CountdownDuration }> = [
  { label: 'Off', value: 0 },
  { label: '3s', value: 3 },
  { label: '5s', value: 5 },
];

export function CalibrationScreen({
  signalQuality,
  accuracyMeters,
  currentPosition,
  targetKm,
  onSelectTargetKm,
  countdownSec,
  onSelectCountdownSec,
  voiceAlertsEnabled,
  onToggleVoiceAlerts,
  onStartRun,
  onRetryGps,
  gpsError,
}: CalibrationScreenProps) {
  const isGpsLocked = signalQuality === 'strong' || signalQuality === 'good';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Left column: Clean controls & single START RUN CTA */}
        <div className="flex flex-col justify-between gap-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance] dark:text-white">
                Ready to Run
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Lock GPS, pick a target, and record every exact run with ExactRun.
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  GPS Status
                </span>
                {signalQuality === 'acquiring' && (
                  <button
                    type="button"
                    onClick={onRetryGps}
                    className="inline-flex min-h-[32px] items-center gap-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Refresh GPS</span>
                  </button>
                )}
              </div>
              <SignalIndicator quality={signalQuality} accuracyMeters={accuracyMeters} />
              {(signalQuality === 'denied' || signalQuality === 'unavailable') ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 dark:border-rose-900/60 dark:bg-rose-950/40"
                  role="alert"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
                    <MapPinOff className="h-4 w-4 shrink-0" />
                    <span className="leading-snug">
                      {gpsError || 'Location access is blocked. Allow GPS to track runs.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onRetryGps}
                    className="inline-flex min-h-[36px] shrink-0 items-center justify-center rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-rose-600 whitespace-nowrap"
                  >
                    Enable GPS
                  </button>
                </div>
              ) : (
                gpsError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
                    {gpsError}
                  </p>
                )
              )}
              <p className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                <span>
                  Screen-off GPS tip: on Android/mobile, set battery usage to Unrestricted / No restriction for uninterrupted background tracking.
                </span>
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Target Distance
              </span>
              <div className="grid grid-cols-3 gap-2">
                {TARGET_OPTIONS.map((opt) => {
                  const selected = targetKm === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => onSelectTargetKm(opt.value)}
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-700 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Countdown & Voice Controls */}
            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Start Countdown
                </span>
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
                  {COUNTDOWN_OPTIONS.map((opt) => {
                    const selected = countdownSec === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => onSelectCountdownSec(opt.value)}
                        className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  1 km Voice Alerts
                </span>
                <button
                  type="button"
                  onClick={onToggleVoiceAlerts}
                  aria-pressed={voiceAlertsEnabled}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                    voiceAlertsEnabled
                      ? 'border-emerald-600/30 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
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
                      <span>Muted</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Single prominent primary CTA */}
          <div className="pt-1">
            <button
              type="button"
              onClick={onStartRun}
              className="flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-600 px-6 py-3.5 text-base font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              <Play className="h-5 w-5 fill-white" />
              <span>
                {isGpsLocked ? 'START RUN' : 'START RUN (GPS Acquiring)'}
              </span>
            </button>
          </div>
        </div>

        {/* Right column: Map + 3-Step Visual Quick Guide */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          <RouteMap
            route={[]}
            currentPosition={currentPosition}
            mode="calibration"
            className="min-h-[290px] flex-1 lg:min-h-[430px]"
          />

          {/* Concise 3-Step Quick Guide */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded-xl border border-slate-200 bg-white px-3 py-3 shadow-2xs sm:px-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <MapPin className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold">1. Lock GPS</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                Wait for sub-15m lock outdoors
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-3 shadow-2xs sm:px-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <Timer className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold">2. Run</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                Track distance, pace &amp; 500m splits
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-3 shadow-2xs sm:px-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <Share2 className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold">3. Track &amp; Share</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                Save runs &amp; export route cards
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
