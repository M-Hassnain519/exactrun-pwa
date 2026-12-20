import { useState } from 'react';
import {
  Activity,
  Check,
  Flame,
  Gauge,
  Hash,
  MapPinOff,
  PauseCircle,
  Pencil,
  Play,
  Route,
  ShieldCheck,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { RunGoalConfig, SignalQuality } from '../types/run';
import {
  CountdownDuration,
  SplitAlertCueMode,
  SplitAlertInterval,
} from '../utils/feedback';
import {
  buildDistanceGoal,
  buildIntervalsGoal,
  buildTargetPaceGoal,
  DEFAULT_FREE_GOAL,
} from '../utils/goalMode';
import { formatPace } from '../utils/gpsAccuracyEngine';
import { RouteMap } from './RouteMap';
import { ConfigurableRunMode, RunModeConfigModal } from './RunModeConfigModal';

type RunModeCardId = 'free' | ConfigurableRunMode;

interface CalibrationScreenProps {
  signalQuality: SignalQuality;
  accuracyMeters: number | null;
  currentPosition: { lat: number; lng: number; accuracy: number } | null;
  goalConfig: RunGoalConfig;
  onSelectGoalConfig: (goal: RunGoalConfig) => void;
  currentStreak: number;
  todayQualifiedStreak: boolean;
  totalDistanceKm: number;
  totalRuns: number;
  longestRunKm: number;
  countdownSec: CountdownDuration;
  autoPauseEnabled: boolean;
  voiceAlertsEnabled: boolean;
  splitAlertInterval: SplitAlertInterval;
  splitAlertCueMode: SplitAlertCueMode;
  onSelectSplitAlertInterval: (interval: SplitAlertInterval) => void;
  onOpenRunSettings: () => void;
  streakFreezeEnabled: boolean;
  streakFreezeUsedThisWeek: boolean;
  streakWarningDismissed: boolean;
  onDismissStreakWarning: () => void;
  onToggleStreakFreeze: () => void;
  onStartRun: () => void;
  onRetryGps: () => void;
  gpsError: string | null;
}

const DEFAULT_BENCHMARK_GOAL = buildDistanceGoal(2);
const DEFAULT_INTERVALS_GOAL = buildIntervalsGoal({
  rounds: 5,
  workDistanceMeters: 500,
  restDurationSec: 60,
});
const DEFAULT_TEMPO_GOAL = buildTargetPaceGoal({
  targetDistanceKm: null,
  targetDurationSec: null,
  targetPaceSecPerKm: 360,
});

function resolveSelectedCardId(goalConfig: RunGoalConfig): RunModeCardId {
  if (goalConfig.mode === 'distance') return 'benchmark_2k';
  if (goalConfig.mode === 'intervals') return 'intervals';
  if (goalConfig.mode === 'target_pace' || goalConfig.mode === 'time') {
    return 'tempo_race';
  }
  return 'free';
}

function formatDistanceBadge(distanceKm: number): string {
  return Number.isInteger(Math.round(distanceKm * 100) / 10)
    ? `${distanceKm.toFixed(1)} km`
    : `${distanceKm.toFixed(2)} km`;
}

function getModeMetricBadge(
  cardId: RunModeCardId,
  savedGoals: Record<ConfigurableRunMode, RunGoalConfig>
): string {
  if (cardId === 'free') {
    return 'Open';
  }
  if (cardId === 'benchmark_2k') {
    const goal = savedGoals.benchmark_2k;
    return formatDistanceBadge(goal.targetDistanceKm ?? 2);
  }
  if (cardId === 'intervals') {
    const goal = savedGoals.intervals;
    const rounds = goal.intervalRounds ?? 5;
    const workM = goal.workDistanceMeters ?? 500;
    const workLabel =
      workM >= 1000 && workM % 1000 === 0 ? `${workM / 1000} km` : `${workM}m`;
    return `${rounds}×${workLabel}`;
  }
  const goal = savedGoals.tempo_race;
  if (goal.mode === 'time' && goal.targetDurationSec) {
    return `${Math.round(goal.targetDurationSec / 60)} min`;
  }
  if (goal.mode === 'target_pace' && goal.targetPaceSecPerKm) {
    return `${formatPace(goal.targetPaceSecPerKm)}/km`;
  }
  return '6:00/km';
}

function getCompactHeaderChip(
  selectedCardId: RunModeCardId,
  goalConfig: RunGoalConfig
): string {
  if (selectedCardId === 'free') return 'Open';
  if (selectedCardId === 'benchmark_2k') {
    return formatDistanceBadge(goalConfig.targetDistanceKm ?? 2);
  }
  if (selectedCardId === 'intervals') {
    const rounds = goalConfig.intervalRounds ?? 5;
    const workM = goalConfig.workDistanceMeters ?? 500;
    const restSec = goalConfig.restDurationSec ?? 60;
    const workLabel =
      workM >= 1000 && workM % 1000 === 0 ? `${workM / 1000} km` : `${workM}m`;
    return `${rounds}×${workLabel} · ${restSec}s`;
  }
  if (goalConfig.mode === 'time' && goalConfig.targetDurationSec) {
    return `${Math.round(goalConfig.targetDurationSec / 60)} min`;
  }
  if (goalConfig.mode === 'target_pace' && goalConfig.targetPaceSecPerKm) {
    const dist = goalConfig.targetDistanceKm
      ? `${formatDistanceBadge(goalConfig.targetDistanceKm)} · `
      : '';
    return `${dist}${formatPace(goalConfig.targetPaceSecPerKm)}/km`;
  }
  return 'Tempo';
}

export function CalibrationScreen({
  signalQuality,
  currentPosition,
  goalConfig,
  onSelectGoalConfig,
  currentStreak,
  todayQualifiedStreak,
  totalDistanceKm,
  totalRuns,
  longestRunKm,
  countdownSec,
  autoPauseEnabled,
  voiceAlertsEnabled,
  splitAlertInterval,
  onOpenRunSettings,
  streakFreezeEnabled,
  streakFreezeUsedThisWeek,
  streakWarningDismissed,
  onDismissStreakWarning,
  onToggleStreakFreeze,
  onStartRun,
  onRetryGps,
  gpsError,
}: CalibrationScreenProps) {
  const isGpsBlocked =
    signalQuality === 'denied' || signalQuality === 'unavailable';
  const showStreakRiskRow =
    currentStreak > 0 && !todayQualifiedStreak && !streakWarningDismissed;
  const selectedCardId = resolveSelectedCardId(goalConfig);

  const [modalMode, setModalMode] = useState<ConfigurableRunMode | null>(null);
  const [savedModeGoals, setSavedModeGoals] = useState<
    Record<ConfigurableRunMode, RunGoalConfig>
  >(() => ({
    benchmark_2k:
      goalConfig.mode === 'distance' ? goalConfig : DEFAULT_BENCHMARK_GOAL,
    intervals:
      goalConfig.mode === 'intervals' ? goalConfig : DEFAULT_INTERVALS_GOAL,
    tempo_race:
      goalConfig.mode === 'target_pace' || goalConfig.mode === 'time'
        ? goalConfig
        : DEFAULT_TEMPO_GOAL,
  }));

  const effectiveSavedGoals: Record<ConfigurableRunMode, RunGoalConfig> = {
    benchmark_2k:
      goalConfig.mode === 'distance' ? goalConfig : savedModeGoals.benchmark_2k,
    intervals:
      goalConfig.mode === 'intervals' ? goalConfig : savedModeGoals.intervals,
    tempo_race:
      goalConfig.mode === 'target_pace' || goalConfig.mode === 'time'
        ? goalConfig
        : savedModeGoals.tempo_race,
  };

  const handleSelectCard = (cardId: RunModeCardId) => {
    if (cardId === 'free') {
      setModalMode(null);
      onSelectGoalConfig(DEFAULT_FREE_GOAL);
      return;
    }
    setModalMode(cardId);
  };

  const handleApplyModeGoal = (mode: ConfigurableRunMode, nextGoal: RunGoalConfig) => {
    setSavedModeGoals((prev) => ({
      ...prev,
      [mode]: nextGoal,
    }));
    onSelectGoalConfig(nextGoal);
    setModalMode(null);
  };

  const modeCards: Array<{
    id: RunModeCardId;
    title: string;
    metric: string;
    icon: typeof Route;
  }> = [
    {
      id: 'free',
      title: 'Free Run',
      metric: getModeMetricBadge('free', effectiveSavedGoals),
      icon: Route,
    },
    {
      id: 'benchmark_2k',
      title: '2 km Benchmark',
      metric: getModeMetricBadge('benchmark_2k', effectiveSavedGoals),
      icon: Timer,
    },
    {
      id: 'intervals',
      title: 'Intervals',
      metric: getModeMetricBadge('intervals', effectiveSavedGoals),
      icon: Zap,
    },
    {
      id: 'tempo_race',
      title: 'Tempo / Race',
      metric: getModeMetricBadge('tempo_race', effectiveSavedGoals),
      icon: Gauge,
    },
  ];

  const countdownLabel = countdownSec === 0 ? 'Off' : `${countdownSec}s`;
  const splitLabel = voiceAlertsEnabled
    ? splitAlertInterval === '500m'
      ? '500m'
      : '1 km'
    : 'Off';

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch lg:gap-6">
      {/* Primary Sports-HUD Column */}
      <div className="flex flex-col gap-4 lg:col-span-7">
        {/* Compact Icon-First Target Card */}
        <section
          aria-label="Today's running target and totals"
          className="relative overflow-hidden rounded-3xl border border-emerald-700/20 bg-gradient-to-br from-[#0B3A2B] via-[#0A2C21] to-[#081F18] p-4 text-white shadow-[0_14px_34px_-18px_rgba(6,78,59,0.65)] sm:p-5 dark:border-emerald-500/25 dark:from-[#0E3125] dark:via-[#0C251D] dark:to-[#091813]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/25">
                <Activity className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <div className="text-[10px] font-bold tracking-[0.16em] text-emerald-300/85 uppercase">
                  Today&apos;s Target
                </div>
                <div className="font-display text-3xl font-bold leading-none tracking-tight text-white tabular-nums sm:text-4xl">
                  2.0 km+
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 tabular-nums whitespace-nowrap">
              <Flame className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Day {currentStreak}</span>
              {todayQualifiedStreak && (
                <Check className="ml-0.5 h-3.5 w-3.5 text-emerald-300" aria-label="Completed today" />
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-emerald-400/15 pt-3 font-mono text-xs font-semibold text-emerald-100/85 tabular-nums">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Route className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              {totalDistanceKm.toFixed(2)} km
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Hash className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              {totalRuns} {totalRuns === 1 ? 'run' : 'runs'}
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Trophy className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              {longestRunKm.toFixed(2)} km
            </span>
          </div>

          {showStreakRiskRow && (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-emerald-400/15 pt-2.5 text-xs"
              role="status"
            >
              <span className="min-w-0 flex-1 text-amber-200/95">
                {streakFreezeEnabled
                  ? streakFreezeUsedThisWeek
                    ? 'Freeze used · 2.0+ km keeps streak'
                    : 'Rest Day Freeze armed'
                  : '2.0+ km keeps your streak'}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {!streakFreezeEnabled ? (
                  <button
                    type="button"
                    onClick={onToggleStreakFreeze}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-amber-300/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-100 transition-colors hover:bg-amber-500/25 whitespace-nowrap"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Freeze</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 whitespace-nowrap">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>On</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={onDismissStreakWarning}
                  aria-label="Dismiss streak reminder"
                  className="flex min-h-[30px] min-w-[30px] items-center justify-center rounded-full text-emerald-200/70 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Icon-First 2x2 Run Mode Selector (4 Modes Only — No Custom Mode) */}
        <section aria-label="Run mode" className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="text-[11px] font-bold tracking-[0.14em] text-slate-600 uppercase dark:text-emerald-300/85">
              Run Mode
            </h2>
            <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
              {getCompactHeaderChip(selectedCardId, goalConfig)}
            </span>
          </div>

          <div
            className="grid grid-cols-2 gap-3"
            role="radiogroup"
            aria-label="Run goal mode"
          >
            {modeCards.map((mode) => {
              const Icon = mode.icon;
              const isSelected = selectedCardId === mode.id;

              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSelectCard(mode.id)}
                  className={`group flex min-h-[112px] flex-col justify-between rounded-2xl border p-4 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 active:scale-[0.98] ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/90 shadow-[0_8px_22px_-12px_rgba(16,185,129,0.45)] dark:border-emerald-500 dark:bg-[#0F2A21] dark:shadow-[0_0_0_1px_rgba(16,185,129,0.22),0_12px_26px_-14px_rgba(16,185,129,0.4)]'
                      : 'border-[#DCE7E2] bg-white hover:border-emerald-300 hover:bg-emerald-50/40 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:hover:border-emerald-500/45 dark:hover:bg-[#10261F]'
                  }`}
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                        isSelected
                          ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#04140F]'
                          : 'bg-[#EFF5F2] text-emerald-700 group-hover:bg-emerald-100 dark:bg-[#091612] dark:text-emerald-400 dark:group-hover:bg-emerald-500/15'
                      }`}
                    >
                      <Icon className="h-[22px] w-[22px]" strokeWidth={2.25} aria-hidden="true" />
                    </span>

                    <span
                      className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums whitespace-nowrap transition-colors ${
                        isSelected
                          ? 'bg-emerald-600/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : 'bg-[#EFF5F2] text-slate-600 dark:bg-[#091612] dark:text-[#8FA89F]'
                      }`}
                    >
                      {mode.metric}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span
                      className={`truncate text-sm font-bold leading-tight sm:text-[15px] ${
                        isSelected
                          ? 'text-emerald-950 dark:text-white'
                          : 'text-slate-900 dark:text-[#F4FAF7]'
                      }`}
                    >
                      {mode.title}
                    </span>
                    {isSelected && (
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#04140F]">
                        <Check className="h-3 w-3" strokeWidth={3} aria-label="Selected" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Compact Icon-First Quick Settings Strip */}
        <button
          type="button"
          onClick={onOpenRunSettings}
          aria-label="Edit run settings"
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-[#DCE7E2] bg-white px-4 py-2.5 text-left transition-colors hover:border-emerald-400 hover:bg-emerald-50/40 focus-visible:outline-2 focus-visible:outline-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:hover:border-emerald-500/45 dark:hover:bg-[#10261F]"
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-slate-700 tabular-nums dark:text-[#CBE0D8]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <PauseCircle
                className={`h-4 w-4 ${
                  autoPauseEnabled
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-[#6E8A80]'
                }`}
                aria-hidden="true"
              />
              <span>{autoPauseEnabled ? 'On' : 'Off'}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Timer
                className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>{countdownLabel}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {voiceAlertsEnabled ? (
                <Volume2
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
              ) : (
                <VolumeX
                  className="h-4 w-4 text-slate-400 dark:text-[#6E8A80]"
                  aria-hidden="true"
                />
              )}
              <span>{splitLabel}</span>
            </span>
          </div>

          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EFF5F2] text-emerald-700 transition-colors dark:bg-[#091612] dark:text-emerald-400"
            aria-hidden="true"
          >
            <Pencil className="h-4 w-4" />
          </span>
        </button>

        {/* Compact GPS Blocked Warning (only when blocked) */}
        {isGpsBlocked && (
          <div
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 dark:border-rose-500/35 dark:bg-rose-950/40"
            role="alert"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-rose-700 dark:text-rose-200">
              <MapPinOff className="h-4 w-4 shrink-0" />
              <span className="truncate leading-snug">
                {gpsError || 'GPS blocked'}
              </span>
            </div>
            <button
              type="button"
              onClick={onRetryGps}
              className="inline-flex min-h-[36px] shrink-0 items-center justify-center rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 whitespace-nowrap"
            >
              Enable GPS
            </button>
          </div>
        )}

        {/* Primary Full-Width CTA */}
        <button
          type="button"
          onClick={isGpsBlocked ? onRetryGps : onStartRun}
          className={`flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-2xl px-6 py-4 font-display text-xl font-bold tracking-wide transition-all active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 ${
            isGpsBlocked
              ? 'bg-amber-600 text-white shadow-[0_12px_28px_-10px_rgba(217,119,6,0.55)] hover:bg-amber-700 dark:bg-amber-500 dark:text-[#04140F] dark:hover:bg-amber-400'
              : 'bg-emerald-600 text-white shadow-[0_12px_28px_-10px_rgba(5,150,105,0.65)] hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#04140F] dark:shadow-[0_14px_34px_-12px_rgba(16,185,129,0.6)] dark:hover:bg-emerald-400'
          }`}
        >
          <Play className="h-5 w-5 fill-current" aria-hidden="true" />
          <span>{isGpsBlocked ? 'ENABLE GPS TO START' : 'START RUN'}</span>
        </button>
      </div>

      {/* Live Map Column */}
      <div className="flex flex-col lg:col-span-5">
        <RouteMap
          route={[]}
          currentPosition={currentPosition}
          mode="calibration"
          className="min-h-[260px] flex-1 overflow-hidden rounded-3xl border border-[#DCE7E2] lg:min-h-[470px] dark:border-[#1A352C]"
        />
      </div>

      {modalMode && (
        <RunModeConfigModal
          mode={modalMode}
          currentGoal={effectiveSavedGoals[modalMode]}
          onApply={(nextGoal) => handleApplyModeGoal(modalMode, nextGoal)}
          onClose={() => setModalMode(null)}
        />
      )}
    </div>
  );
}
