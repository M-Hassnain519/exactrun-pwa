import { useState } from 'react';
import { AlertTriangle, Lock, Pause, PauseCircle, Play, Square, Volume2, VolumeX } from 'lucide-react';
import { RunGoalConfig, SignalQuality, SplitRecord } from '../types/run';
import { SplitAlertInterval } from '../utils/feedback';
import { LiveGoalProgress } from '../utils/goalMode';
import {
  formatDistanceKm,
  formatDuration,
  formatPace,
} from '../utils/gpsAccuracyEngine';
import { formatHalfKmMarkLabel } from '../utils/splits';
import { RouteMap } from './RouteMap';
import { SignalIndicator } from './SignalIndicator';

interface LiveRunScreenProps {
  distanceMeters: number;
  elapsedSec: number;
  totalElapsedSec?: number;
  avgPaceSecPerKm: number | null;
  currentPaceSecPerKm?: number | null;
  liveCalories?: number;
  targetKm: number | null;
  goalConfig?: RunGoalConfig | null;
  goalProgress?: LiveGoalProgress | null;
  signalQuality: SignalQuality;
  accuracyMeters: number | null;
  isGpsStale?: boolean;
  wakeLockActive: boolean;
  voiceAlertsEnabled: boolean;
  splitAlertInterval?: SplitAlertInterval;
  autoPauseEnabled?: boolean;
  isAutoPaused?: boolean;
  isPaused: boolean;
  route: Array<[number, number]>;
  currentPosition: { lat: number; lng: number; accuracy: number } | null;
  splits: SplitRecord[];
  splits500m: SplitRecord[];
  onToggleVoiceAlerts: () => void;
  onTogglePause: () => void;
  onFinishRun: () => void;
}

export function LiveRunScreen({
  distanceMeters,
  elapsedSec,
  totalElapsedSec = elapsedSec,
  avgPaceSecPerKm,
  currentPaceSecPerKm = null,
  liveCalories = 0,
  targetKm,
  goalConfig,
  goalProgress,
  signalQuality,
  accuracyMeters,
  isGpsStale = false,
  wakeLockActive,
  voiceAlertsEnabled,
  splitAlertInterval = '1km',
  autoPauseEnabled = false,
  isAutoPaused = false,
  isPaused,
  route,
  currentPosition,
  splits,
  splits500m,
  onToggleVoiceAlerts,
  onTogglePause,
  onFinishRun,
}: LiveRunScreenProps) {
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [splitInterval, setSplitInterval] = useState<'500m' | '1km'>('500m');

  const distanceKm = distanceMeters / 1000;
  const fallbackPct =
    !goalProgress && targetKm && targetKm > 0
      ? Math.min(100, (distanceKm / targetKm) * 100)
      : null;
  const fallbackRemainingKm =
    !goalProgress && targetKm && targetKm > 0
      ? Math.max(0, targetKm - distanceKm)
      : null;

  const isWeakSignal = signalQuality === 'weak';
  const isGpsLostOrBlocked =
    signalQuality === 'denied' || signalQuality === 'unavailable';
  const showTotalElapsed =
    autoPauseEnabled || totalElapsedSec - elapsedSec >= 2;

  return (
    <div className="space-y-5">
      {/* Compact top telemetry bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-2.5 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
        <SignalIndicator
          quality={signalQuality}
          accuracyMeters={accuracyMeters}
          isStale={isGpsStale}
          compact
        />
        <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={onToggleVoiceAlerts}
            aria-pressed={voiceAlertsEnabled}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              voiceAlertsEnabled
                ? 'border-emerald-600/30 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {voiceAlertsEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            <span>
              {voiceAlertsEnabled
                ? `${splitAlertInterval === '500m' ? '500m' : '1 km'} On`
                : 'Muted'}
            </span>
          </button>

          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-slate-500 dark:text-slate-400">
            <Lock className={`h-3.5 w-3.5 ${wakeLockActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`} />
            <span>{wakeLockActive ? 'Screen Awake' : 'Standard Sleep'}</span>
          </span>
        </div>
      </div>

      {/* AUTO-PAUSED Banner */}
      {isAutoPaused && !isPaused && (
        <div
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-200"
          role="status"
        >
          <div className="flex items-center gap-2.5">
            <PauseCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              AUTO-PAUSED — Timer paused while stopped. Move to auto-resume.
            </span>
          </div>
          <span className="rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-amber-900 whitespace-nowrap dark:bg-amber-500/20 dark:text-amber-300">
            AUTO-PAUSED
          </span>
        </div>
      )}

      {/* Blocked, weak, or reconnecting GPS notice */}
      {isGpsLostOrBlocked && !isPaused && (
        <div
          className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/50 dark:text-rose-200"
          role="alert"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <span>
            {signalQuality === 'denied'
              ? 'Location permission blocked. Re-enable GPS permission to continue tracking distance.'
              : 'GPS is unavailable on this device or browser. Your elapsed time is still saved.'}
          </span>
        </div>
      )}
      {!isGpsLostOrBlocked && isWeakSignal && !isPaused && !isAutoPaused && (
        <div
          className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-200"
          role="status"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            Weak GPS (&gt;15 m). Distance paused until signal recovers.
          </span>
        </div>
      )}
      {!isGpsLostOrBlocked && !isWeakSignal && isGpsStale && !isPaused && !isAutoPaused && (
        <div
          className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-200"
          role="status"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            Reconnecting GPS after screen lock or signal pause. Your run draft is saved locally.
          </span>
        </div>
      )}

      {/* Distraction-free live metrics & map */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        <div className="flex flex-col justify-between gap-6 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6 lg:col-span-5 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:shadow-[0_12px_32px_-16px_rgba(16,185,129,0.2)]">
          {/* Core Anchor: Exact Distance */}
          <div className="border-b border-slate-100 pb-5 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Distance{goalConfig && goalConfig.mode !== 'free' ? ` · ${goalConfig.label}` : ''}</span>
              {isPaused ? (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                  Paused
                </span>
              ) : isAutoPaused ? (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                  AUTO-PAUSED
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex items-baseline gap-2.5">
              <span className="font-display text-6xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-7xl dark:text-white">
                {formatDistanceKm(distanceMeters)}
              </span>
              <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400">km</span>
            </div>

            {goalProgress ? (
              <div className="mt-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {goalProgress.title}
                  </span>
                  <div className="flex items-center gap-2">
                    {goalProgress.aheadBehindLabel && (
                      <span
                        className={`font-mono text-xs font-bold ${
                          goalProgress.aheadBehindState === 'ahead'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : goalProgress.aheadBehindState === 'behind'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        {goalProgress.aheadBehindLabel}
                      </span>
                    )}
                    <span className="text-slate-500 dark:text-slate-400">
                      {goalProgress.rightLabel}
                    </span>
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      goalProgress.intervalPhase === 'rest'
                        ? 'bg-sky-500 dark:bg-sky-400'
                        : goalProgress.isTargetCompleted
                        ? 'bg-emerald-500 dark:bg-emerald-400'
                        : 'bg-emerald-600 dark:bg-emerald-500'
                    }`}
                    style={{ width: `${goalProgress.progressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>{goalProgress.leftLabel}</span>
                  <span>{Math.round(goalProgress.progressPct)}%</span>
                </div>
              </div>
            ) : (
              fallbackPct !== null &&
              fallbackRemainingKm !== null &&
              targetKm !== null && (
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    <span>Target {targetKm.toFixed(1)} km</span>
                    <span>
                      {fallbackRemainingKm > 0
                        ? `${fallbackRemainingKm.toFixed(3)} km left`
                        : 'Target reached'}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-[width] duration-300 dark:bg-emerald-500"
                      style={{ width: `${fallbackPct}%` }}
                    />
                  </div>
                </div>
              )
            )}
          </div>

          {/* Core Metrics: Avg Pace, Time & Calories */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/75">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Avg Pace</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 sm:text-2xl dark:text-emerald-400">
                {formatPace(avgPaceSecPerKm)}
              </div>
              <div className="truncate text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {currentPaceSecPerKm !== null && !isPaused && !isAutoPaused
                  ? `Now ${formatPace(currentPaceSecPerKm)}`
                  : '/km'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/75">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {showTotalElapsed ? 'Moving Time' : 'Time'}
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 sm:text-2xl dark:text-white">
                {formatDuration(elapsedSec)}
              </div>
              <div className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {showTotalElapsed
                  ? `Total ${formatDuration(totalElapsedSec)}`
                  : 'elapsed'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/75">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Calories</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 sm:text-2xl dark:text-white">
                {liveCalories}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">kcal</div>
            </div>
          </div>

          {/* Pause / Resume / Finish controls */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setConfirmFinish(false);
                onTogglePause();
              }}
              className={`flex min-h-[54px] items-center justify-center gap-2 rounded-full border px-4 py-3 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                isPaused
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400'
                  : 'border-slate-200 bg-slate-100 text-slate-900 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {isPaused ? (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="h-4 w-4" />
                  <span>Pause</span>
                </>
              )}
            </button>

            {!confirmFinish ? (
              <button
                type="button"
                onClick={() => setConfirmFinish(true)}
                className="flex min-h-[54px] items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-rose-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-rose-500/40 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
              >
                <Square className="h-4 w-4" />
                <span>Finish</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onFinishRun}
                className="flex min-h-[54px] items-center justify-center gap-2 rounded-full bg-rose-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-rose-500"
              >
                <Square className="h-4 w-4 fill-white" />
                <span>Confirm Stop</span>
              </button>
            )}
          </div>
        </div>

        {/* Right column: Map + Splits */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          <RouteMap
            route={route}
            currentPosition={currentPosition}
            mode="live"
            className="min-h-[320px] flex-1 lg:min-h-[420px]"
          />

          {(splits500m.length > 0 || splits.length > 0) && (
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {splitInterval === '500m' ? '500m Splits' : '1 km Splits'}
                </div>
                <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setSplitInterval('500m')}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      splitInterval === '500m'
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    500m
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitInterval('1km')}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      splitInterval === '1km'
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    1 km
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(splitInterval === '500m' ? splits500m : splits).map((s) => (
                  <div
                    key={`${splitInterval}-${s.kmIndex}`}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/70"
                  >
                    <div className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {splitInterval === '500m'
                        ? `#${s.kmIndex} · ${formatHalfKmMarkLabel(s)}`
                        : `Kilometer ${s.kmIndex}`}
                    </div>
                    <div className="font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatPace(s.paceSecPerKm)}
                      <span className="ml-1 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        /km
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {formatDuration(s.splitDurationSec)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
