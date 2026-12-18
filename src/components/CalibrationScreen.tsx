import { useState } from 'react';
import {
  Flame,
  MapPin,
  MapPinOff,
  PauseCircle,
  Play,
  RefreshCw,
  Share2,
  ShieldCheck,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GoalModeType, RunGoalConfig, SignalQuality } from '../types/run';
import {
  CountdownDuration,
  SplitAlertCueMode,
  SplitAlertInterval,
} from '../utils/feedback';
import {
  buildDistanceGoal,
  buildIntervalsGoal,
  buildTargetPaceGoal,
  buildTimeGoal,
  DEFAULT_FREE_GOAL,
  DISTANCE_PRESETS_KM,
  INTERVAL_PRESETS,
  TARGET_PACE_PRESETS,
  TIME_PRESETS_MIN,
} from '../utils/goalMode';
import { RouteMap } from './RouteMap';
import { SignalIndicator } from './SignalIndicator';

interface CalibrationScreenProps {
  signalQuality: SignalQuality;
  accuracyMeters: number | null;
  currentPosition: { lat: number; lng: number; accuracy: number } | null;
  goalConfig: RunGoalConfig;
  onSelectGoalConfig: (goal: RunGoalConfig) => void;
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
  currentStreak: number;
  todayQualifiedStreak: boolean;
  streakFreezeEnabled: boolean;
  streakFreezeUsedThisWeek: boolean;
  streakWarningDismissed: boolean;
  onDismissStreakWarning: () => void;
  onToggleStreakFreeze: () => void;
  onStartRun: () => void;
  onRetryGps: () => void;
  gpsError: string | null;
}

const GOAL_TABS: Array<{ mode: GoalModeType; label: string }> = [
  { mode: 'free', label: 'Free Run' },
  { mode: 'distance', label: 'Distance' },
  { mode: 'time', label: 'Time' },
  { mode: 'target_pace', label: 'Target Pace' },
  { mode: 'intervals', label: 'Intervals' },
];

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

export function CalibrationScreen({
  signalQuality,
  accuracyMeters,
  currentPosition,
  goalConfig,
  onSelectGoalConfig,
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
  currentStreak,
  todayQualifiedStreak,
  streakFreezeEnabled,
  streakFreezeUsedThisWeek,
  streakWarningDismissed,
  onDismissStreakWarning,
  onToggleStreakFreeze,
  onStartRun,
  onRetryGps,
  gpsError,
}: CalibrationScreenProps) {
  const isGpsLocked = signalQuality === 'strong' || signalQuality === 'good';

  // Local draft states for custom Goal inputs
  const [showCustom, setShowCustom] = useState(false);
  const [customDistKm, setCustomDistKm] = useState(
    String(goalConfig.targetDistanceKm ?? 5)
  );
  const [customTimeMin, setCustomTimeMin] = useState(
    String(Math.round((goalConfig.targetDurationSec ?? 1500) / 60))
  );
  const [customPaceDistKm, setCustomPaceDistKm] = useState(
    goalConfig.targetDistanceKm ? String(goalConfig.targetDistanceKm) : '2.0'
  );
  const [customPaceMin, setCustomPaceMin] = useState('5');
  const [customPaceSec, setCustomPaceSec] = useState('30');
  const [customRounds, setCustomRounds] = useState(
    String(goalConfig.intervalRounds ?? 5)
  );
  const [customWorkMeters, setCustomWorkMeters] = useState(
    String(goalConfig.workDistanceMeters ?? 500)
  );
  const [customRestSec, setCustomRestSec] = useState(
    String(goalConfig.restDurationSec ?? 60)
  );

  const showStreakRiskBanner =
    currentStreak > 0 && !todayQualifiedStreak && !streakWarningDismissed;

  const handleSelectModeTab = (mode: GoalModeType) => {
    setShowCustom(false);
    if (mode === 'free') {
      onSelectGoalConfig(DEFAULT_FREE_GOAL);
    } else if (mode === 'distance') {
      onSelectGoalConfig(buildDistanceGoal(5));
    } else if (mode === 'time') {
      onSelectGoalConfig(buildTimeGoal(20));
    } else if (mode === 'target_pace') {
      const p = TARGET_PACE_PRESETS[0];
      onSelectGoalConfig(
        buildTargetPaceGoal({
          targetDistanceKm: p.targetDistanceKm,
          targetDurationSec: p.targetDurationSec,
          targetPaceSecPerKm: p.targetPaceSecPerKm,
        })
      );
    } else if (mode === 'intervals') {
      const preset = INTERVAL_PRESETS[0];
      onSelectGoalConfig(
        buildIntervalsGoal({
          rounds: preset.rounds,
          workDistanceMeters: preset.workDistanceMeters,
          restDurationSec: preset.restDurationSec,
        })
      );
    }
  };

  const applyCustomDistance = () => {
    const val = parseFloat(customDistKm);
    if (Number.isFinite(val) && val >= 0.2) {
      onSelectGoalConfig(buildDistanceGoal(val));
      setShowCustom(false);
    }
  };

  const applyCustomTime = () => {
    const val = parseInt(customTimeMin, 10);
    if (Number.isFinite(val) && val >= 1) {
      onSelectGoalConfig(buildTimeGoal(val));
      setShowCustom(false);
    }
  };

  const applyCustomTargetPace = () => {
    const mins = Math.max(2, Math.min(25, parseInt(customPaceMin, 10) || 5));
    const secs = Math.max(0, Math.min(59, parseInt(customPaceSec, 10) || 0));
    const paceSecPerKm = mins * 60 + secs;
    const distVal = parseFloat(customPaceDistKm);
    const distKm =
      Number.isFinite(distVal) && distVal >= 0.2 ? Number(distVal.toFixed(2)) : null;
    onSelectGoalConfig(
      buildTargetPaceGoal({
        targetDistanceKm: distKm,
        targetDurationSec: distKm ? Math.round(distKm * paceSecPerKm) : null,
        targetPaceSecPerKm: paceSecPerKm,
      })
    );
    setShowCustom(false);
  };

  const applyCustomIntervals = () => {
    const rounds = parseInt(customRounds, 10) || 5;
    const workMeters = parseInt(customWorkMeters, 10) || 500;
    const restSec = parseInt(customRestSec, 10) || 60;
    onSelectGoalConfig(
      buildIntervalsGoal({
        rounds,
        workDistanceMeters: workMeters,
        restDurationSec: restSec,
      })
    );
    setShowCustom(false);
  };

  return (
    <div className="space-y-5">
      {/* Gentle, dismissible Streak Protection Warning */}
      {showStreakRiskBanner && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs dark:border-amber-500/35 dark:bg-amber-950/45"
          role="status"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5 text-amber-900 dark:text-amber-200">
            <Flame className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
            <div className="min-w-0">
              <span className="font-semibold">
                Protect your {currentStreak}-day streak:
              </span>{' '}
              <span className="text-amber-800 dark:text-amber-300/90">
                Complete a 2.0+ km run today
                {streakFreezeEnabled
                  ? streakFreezeUsedThisWeek
                    ? ' (this week’s Rest Day Freeze was already used).'
                    : ' — 1 weekly Rest Day Freeze is armed.'
                  : ' or enable 1 Rest Day Freeze/week.'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!streakFreezeEnabled ? (
              <button
                type="button"
                onClick={onToggleStreakFreeze}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap dark:border-amber-500/40 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Enable 1 Rest Day/wk</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 whitespace-nowrap dark:text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Freeze Active</span>
              </span>
            )}
            <button
              type="button"
              onClick={onDismissStreakWarning}
              aria-label="Dismiss streak warning for today"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full text-amber-700 transition-colors hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Left column: Clean controls & single START RUN CTA */}
        <div className="flex flex-col justify-between gap-6 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6 lg:col-span-5 dark:border-slate-800/90 dark:bg-[#11192B] dark:shadow-[0_12px_32px_-16px_rgba(16,185,129,0.2)]">
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance] dark:text-white">
                Ready to Run
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Lock GPS, choose a Goal Mode, and track every exact kilometer.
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
            </div>

            {/* Goal Mode Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Goal Mode
                </span>
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {goalConfig.label}
                </span>
              </div>

              <div
                className="flex gap-1.5 overflow-x-auto pb-0.5"
                data-no-swipe="true"
                role="tablist"
                aria-label="Run goal mode"
              >
                {GOAL_TABS.map((tab) => {
                  const selected = goalConfig.mode === tab.mode;
                  return (
                    <button
                      key={tab.mode}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => handleSelectModeTab(tab.mode)}
                      className={`min-h-[38px] shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                        selected
                          ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {goalConfig.mode === 'free' && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Open GPS session with no fixed distance or pace limit.
                </p>
              )}

              {goalConfig.mode === 'distance' && (
                <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex flex-wrap gap-1.5">
                    {DISTANCE_PRESETS_KM.map((km) => {
                      const active = goalConfig.targetDistanceKm === km && !showCustom;
                      return (
                        <button
                          key={km}
                          type="button"
                          onClick={() => {
                            setShowCustom(false);
                            onSelectGoalConfig(buildDistanceGoal(km));
                          }}
                          className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          {km} km
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setShowCustom((v) => !v)}
                      className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        showCustom
                          ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {showCustom && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.1"
                        min="0.2"
                        max="200"
                        value={customDistKm}
                        onChange={(e) => setCustomDistKm(e.target.value)}
                        aria-label="Custom target distance in km"
                        className="min-h-[38px] w-24 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="text-xs text-slate-500">km</span>
                      <button
                        type="button"
                        onClick={applyCustomDistance}
                        className="ml-auto min-h-[38px] rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
                      >
                        Apply
                      </button>
                    </div>
                  )}
                </div>
              )}

              {goalConfig.mode === 'time' && (
                <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex flex-wrap gap-1.5">
                    {TIME_PRESETS_MIN.map((mins) => {
                      const active =
                        goalConfig.targetDurationSec === mins * 60 && !showCustom;
                      return (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => {
                            setShowCustom(false);
                            onSelectGoalConfig(buildTimeGoal(mins));
                          }}
                          className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          {mins} min
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setShowCustom((v) => !v)}
                      className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        showCustom
                          ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {showCustom && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="360"
                        value={customTimeMin}
                        onChange={(e) => setCustomTimeMin(e.target.value)}
                        aria-label="Custom target minutes"
                        className="min-h-[38px] w-24 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="text-xs text-slate-500">minutes</span>
                      <button
                        type="button"
                        onClick={applyCustomTime}
                        className="ml-auto min-h-[38px] rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
                      >
                        Apply
                      </button>
                    </div>
                  )}
                </div>
              )}

              {goalConfig.mode === 'target_pace' && (
                <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex flex-wrap gap-1.5">
                    {TARGET_PACE_PRESETS.map((p) => {
                      const active =
                        !showCustom &&
                        goalConfig.targetDistanceKm === p.targetDistanceKm &&
                        goalConfig.targetPaceSecPerKm === p.targetPaceSecPerKm;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setShowCustom(false);
                            onSelectGoalConfig(
                              buildTargetPaceGoal({
                                targetDistanceKm: p.targetDistanceKm,
                                targetDurationSec: p.targetDurationSec,
                                targetPaceSecPerKm: p.targetPaceSecPerKm,
                              })
                            );
                          }}
                          className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setShowCustom((v) => !v)}
                      className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        showCustom
                          ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {showCustom && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.5"
                        min="0"
                        max="100"
                        placeholder="km"
                        value={customPaceDistKm}
                        onChange={(e) => setCustomPaceDistKm(e.target.value)}
                        aria-label="Distance in km (0 for open)"
                        className="min-h-[38px] w-16 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="text-slate-500">km @</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="2"
                        max="25"
                        value={customPaceMin}
                        onChange={(e) => setCustomPaceMin(e.target.value)}
                        aria-label="Pace minutes"
                        className="min-h-[38px] w-14 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span>:</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        max="59"
                        value={customPaceSec}
                        onChange={(e) => setCustomPaceSec(e.target.value)}
                        aria-label="Pace seconds"
                        className="min-h-[38px] w-14 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="text-slate-500">/km</span>
                      <button
                        type="button"
                        onClick={applyCustomTargetPace}
                        className="ml-auto min-h-[38px] rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
                      >
                        Apply
                      </button>
                    </div>
                  )}
                </div>
              )}

              {goalConfig.mode === 'intervals' && (
                <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex flex-wrap gap-1.5">
                    {INTERVAL_PRESETS.map((preset) => {
                      const active =
                        !showCustom &&
                        goalConfig.intervalRounds === preset.rounds &&
                        goalConfig.workDistanceMeters === preset.workDistanceMeters &&
                        goalConfig.restDurationSec === preset.restDurationSec;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setShowCustom(false);
                            onSelectGoalConfig(
                              buildIntervalsGoal({
                                rounds: preset.rounds,
                                workDistanceMeters: preset.workDistanceMeters,
                                restDurationSec: preset.restDurationSec,
                              })
                            );
                          }}
                          className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setShowCustom((v) => !v)}
                      className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        showCustom
                          ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {showCustom && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="20"
                        value={customRounds}
                        onChange={(e) => setCustomRounds(e.target.value)}
                        aria-label="Interval rounds"
                        className="min-h-[38px] w-14 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="text-slate-500">×</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        step="50"
                        min="100"
                        max="5000"
                        value={customWorkMeters}
                        onChange={(e) => setCustomWorkMeters(e.target.value)}
                        aria-label="Work distance meters"
                        className="min-h-[38px] w-18 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="text-slate-500">m ·</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        step="10"
                        min="10"
                        max="600"
                        value={customRestSec}
                        onChange={(e) => setCustomRestSec(e.target.value)}
                        aria-label="Rest seconds"
                        className="min-h-[38px] w-14 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="text-slate-500">s rest</span>
                      <button
                        type="button"
                        onClick={applyCustomIntervals}
                        className="ml-auto min-h-[38px] rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
                      >
                        Apply
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Compact Countdown, Smart Auto-Pause & Split Alerts Controls */}
            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Start Countdown
                </span>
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

              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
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

              {/* Split Alerts Settings */}
              <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800/80 dark:bg-slate-950/50">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Split &amp; Goal Alerts
                  </span>
                  <div className="flex items-center gap-1.5">
                    <div className="inline-flex rounded-full border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
                      {(['500m', '1km'] as SplitAlertInterval[]).map((intervalOpt) => {
                        const selected = splitAlertInterval === intervalOpt;
                        return (
                          <button
                            key={intervalOpt}
                            type="button"
                            onClick={() => onSelectSplitAlertInterval(intervalOpt)}
                            className={`min-h-[28px] rounded-full px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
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
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {CUE_MODE_OPTIONS.map((modeOpt) => {
                      const active = splitAlertCueMode === modeOpt.value;
                      return (
                        <button
                          key={modeOpt.value}
                          type="button"
                          onClick={() => onSelectSplitAlertCueMode(modeOpt.value)}
                          className={`min-h-[28px] flex-1 rounded-full border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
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
          </div>

          {/* Single prominent primary CTA */}
          <div className="pt-1">
            <button
              type="button"
              onClick={onStartRun}
              className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-full bg-emerald-600 px-6 py-3.5 text-base font-bold text-white shadow-[0_8px_22px_-6px_rgba(5,150,105,0.5)] transition-all hover:bg-emerald-700 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:text-slate-950 dark:shadow-[0_10px_28px_-6px_rgba(16,185,129,0.5)] dark:hover:bg-emerald-400"
            >
              <Play className="h-5 w-5 fill-current" />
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
            <div className="rounded-2xl border border-slate-200/90 bg-white px-3 py-3 shadow-2xs sm:px-4 dark:border-slate-800/90 dark:bg-[#11192B]">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <MapPin className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold">1. Lock GPS</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                Wait for sub-15m lock outdoors
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white px-3 py-3 shadow-2xs sm:px-4 dark:border-slate-800/90 dark:bg-[#11192B]">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <Timer className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold">2. Run</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                Track goals, pace &amp; 500m splits
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white px-3 py-3 shadow-2xs sm:px-4 dark:border-slate-800/90 dark:bg-[#11192B]">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <Share2 className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold">3. Track &amp; Share</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400 sm:text-xs">
                Beat PBs &amp; export route cards
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
