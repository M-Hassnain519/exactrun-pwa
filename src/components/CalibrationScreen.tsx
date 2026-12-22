import { useState } from 'react';
import {
  Activity,
  CalendarDays,
  Check,
  ChevronRight,
  Flame,
  Gauge,
  Hash,
  MapPinOff,
  PauseCircle,
  Play,
  Route,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { RunGoalConfig, ScheduleDayPlan, SignalQuality } from '../types/run';
import {
  CountdownDuration,
  SplitAlertCueMode,
  SplitAlertInterval,
} from '../utils/feedback';
import { MIN_STREAK_DISTANCE_KM } from '../utils/gamification';
import {
  buildDistanceGoal,
  buildIntervalsGoal,
  buildTargetPaceGoal,
  DEFAULT_FREE_GOAL,
} from '../utils/goalMode';
import { formatPace } from '../utils/gpsAccuracyEngine';
import { getDayMeta } from '../utils/weeklySchedule';
import { CoachHomeCard } from './CoachHomeCard';
import { RouteMap } from './RouteMap';
import { ConfigurableRunMode, RunModeConfigModal } from './RunModeConfigModal';
import { SignalIndicator } from './SignalIndicator';
import {
  Button,
  Card,
  Divider,
  InfoChip,
  SectionHeader,
  StatusBadge,
  ToggleButton,
} from './ui';

type RunModeCardId = 'free' | ConfigurableRunMode;

interface CalibrationScreenProps {
  signalQuality: SignalQuality;
  accuracyMeters: number | null;
  isGpsStale?: boolean;
  currentPosition: { lat: number; lng: number; accuracy: number } | null;
  goalConfig: RunGoalConfig;
  onSelectGoalConfig: (goal: RunGoalConfig) => void;
  currentStreak: number;
  todayDistanceKm: number;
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
  onToggleAutoPause: () => void;
  onToggleVoiceAlerts: () => void;
  onOpenRunSettings: () => void;
  onOpenScreenAwakeNotice: () => void;
  streakFreezeEnabled: boolean;
  streakFreezeUsedThisWeek: boolean;
  streakWarningDismissed: boolean;
  onDismissStreakWarning: () => void;
  onToggleStreakFreeze: () => void;
  onStartRun: () => void;
  onRetryGps: () => void;
  gpsError: string | null;
  todaySchedule: ScheduleDayPlan;
  onOpenWeeklySchedule: () => void;
  onOpenCoach: () => void;
  activeCoachPlanSummary?: {
    title: string;
    completedCount: number;
    activeSessions: number;
  } | null;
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
  if (selectedCardId === 'free') return 'Free Run · Open';
  if (selectedCardId === 'benchmark_2k') {
    return `Benchmark · ${formatDistanceBadge(goalConfig.targetDistanceKm ?? 2)}`;
  }
  if (selectedCardId === 'intervals') {
    const rounds = goalConfig.intervalRounds ?? 5;
    const workM = goalConfig.workDistanceMeters ?? 500;
    const restSec = goalConfig.restDurationSec ?? 60;
    const workLabel =
      workM >= 1000 && workM % 1000 === 0 ? `${workM / 1000} km` : `${workM}m`;
    return `Intervals · ${rounds}×${workLabel} (${restSec}s)`;
  }
  if (goalConfig.mode === 'time' && goalConfig.targetDurationSec) {
    return `Tempo · ${Math.round(goalConfig.targetDurationSec / 60)} min`;
  }
  if (goalConfig.mode === 'target_pace' && goalConfig.targetPaceSecPerKm) {
    const dist = goalConfig.targetDistanceKm
      ? `${formatDistanceBadge(goalConfig.targetDistanceKm)} · `
      : '';
    return `Tempo · ${dist}${formatPace(goalConfig.targetPaceSecPerKm)}/km`;
  }
  return 'Tempo / Race';
}

export function CalibrationScreen({
  signalQuality,
  accuracyMeters,
  isGpsStale = false,
  currentPosition,
  goalConfig,
  onSelectGoalConfig,
  currentStreak,
  todayDistanceKm,
  todayQualifiedStreak,
  totalDistanceKm,
  totalRuns,
  longestRunKm,
  countdownSec,
  autoPauseEnabled,
  voiceAlertsEnabled,
  splitAlertInterval,
  splitAlertCueMode,
  onToggleAutoPause,
  onToggleVoiceAlerts,
  onOpenRunSettings,
  onOpenScreenAwakeNotice,
  streakFreezeEnabled,
  streakFreezeUsedThisWeek,
  streakWarningDismissed,
  onDismissStreakWarning,
  onToggleStreakFreeze,
  onStartRun,
  onRetryGps,
  gpsError,
  todaySchedule,
  onOpenWeeklySchedule,
  onOpenCoach,
  activeCoachPlanSummary = null,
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

  const handleApplyModeGoal = (
    mode: ConfigurableRunMode,
    nextGoal: RunGoalConfig
  ) => {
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
    description: string;
    metric: string;
    icon: typeof Route;
  }> = [
    {
      id: 'free',
      title: 'Free Run',
      description: 'Open-ended pace & route tracking',
      metric: getModeMetricBadge('free', effectiveSavedGoals),
      icon: Route,
    },
    {
      id: 'benchmark_2k',
      title: '2 km Benchmark',
      description: 'Timed distance check & split pacing',
      metric: getModeMetricBadge('benchmark_2k', effectiveSavedGoals),
      icon: Timer,
    },
    {
      id: 'intervals',
      title: 'Intervals Training',
      description: 'Work & rest rounds with voice cues',
      metric: getModeMetricBadge('intervals', effectiveSavedGoals),
      icon: Zap,
    },
    {
      id: 'tempo_race',
      title: 'Tempo / Race',
      description: 'Target pace or finish-time coaching',
      metric: getModeMetricBadge('tempo_race', effectiveSavedGoals),
      icon: Gauge,
    },
  ];

  // Derived strictly from existing gamification target (MIN_STREAK_DISTANCE_KM = 2.0) and saved runs today
  const safeTodayKm = Number.isFinite(todayDistanceKm)
    ? Math.max(0, todayDistanceKm)
    : 0;
  const remainingTodayKm = Math.max(0, MIN_STREAK_DISTANCE_KM - safeTodayKm);
  const targetProgressPct = todayQualifiedStreak
    ? 100
    : Math.min(100, Math.round((safeTodayKm / MIN_STREAK_DISTANCE_KM) * 100));

  const countdownLabel = countdownSec === 0 ? 'Off' : `${countdownSec}s`;
  const splitLabel = splitAlertInterval === '500m' ? '500m splits' : '1 km splits';
  const cueModeLabel =
    splitAlertCueMode === 'voice'
      ? 'Voice'
      : splitAlertCueMode === 'beep_vibrate'
        ? 'Beep + Vibrate'
        : 'Vibrate';

  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
      {/* 1–3. Primary Run Controls (Run Mode → Start Run CTA → GPS Readiness) */}
      <div className="flex min-w-0 flex-col gap-4 sm:gap-5 lg:col-span-7 lg:col-start-1 lg:row-start-1">
        {/* 1. Run Mode Selection */}
        <section aria-label="Run mode" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
            <h1 className="er-section-title">Run Mode</h1>
            <span className="font-mono text-xs font-semibold tabular-nums text-er-brand-soft-fg">
              {getCompactHeaderChip(selectedCardId, goalConfig)}
            </span>
          </div>

          <div
            className="grid grid-cols-2 gap-2.5 sm:gap-3"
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
                  className={`group flex min-h-[126px] min-w-0 flex-col justify-between rounded-er-lg border p-3.5 text-left transition-all duration-150 active:scale-[0.985] sm:min-h-[132px] sm:p-4 ${
                    isSelected
                      ? 'border-er-brand bg-er-brand-soft shadow-er-card ring-1 ring-er-brand/25'
                      : 'border-er-border bg-er-surface shadow-er-card hover:border-er-brand-border hover:bg-er-surface-elevated'
                  }`}
                >
                  <div className="flex w-full items-start justify-between gap-1.5">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md transition-colors ${
                        isSelected
                          ? 'bg-er-brand text-er-brand-fg'
                          : 'bg-er-surface-muted text-er-brand-soft-fg group-hover:bg-er-brand-soft'
                      }`}
                    >
                      <Icon
                        className="h-5 w-5"
                        strokeWidth={2.15}
                        aria-hidden="true"
                      />
                    </span>

                    <InfoChip
                      tone={isSelected ? 'brand' : 'neutral'}
                      tabular
                      className="shrink-0 px-1.5 py-0.5 text-[10px] sm:px-2 sm:text-[11px]"
                    >
                      {mode.metric}
                    </InfoChip>
                  </div>

                  <div className="mt-3 min-w-0 space-y-1">
                    <div className="flex items-start justify-between gap-1.5">
                      <span className="text-[13px] leading-snug font-bold text-er-primary sm:text-[15px]">
                        {mode.title}
                      </span>
                      {isSelected && (
                        <span
                          className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-er-brand text-er-brand-fg sm:h-5 sm:w-5"
                          aria-label="Selected"
                        >
                          <Check className="h-2.5 w-2.5 sm:h-3 sm:w-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] leading-snug text-er-muted sm:text-xs">
                      {mode.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Start Run Primary Action */}
        <div className="space-y-2.5">
          {isGpsBlocked && (
            <div
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-er-md border border-er-error-border bg-er-error-bg px-4 py-2.5"
              role="alert"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-er-error-fg">
                <MapPinOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="leading-snug">
                  {gpsError || 'Location permission is blocked. Enable GPS to track your run.'}
                </span>
              </div>
              <Button variant="destructive" size="sm" onClick={onRetryGps}>
                Enable GPS
              </Button>
            </div>
          )}

          <Button
            variant="primary"
            size="lg"
            fullWidth
            onClick={isGpsBlocked ? onRetryGps : onStartRun}
            className={`min-h-[56px] rounded-er-lg font-display text-xl font-bold tracking-wide ${
              isGpsBlocked
                ? 'bg-amber-600 text-white shadow-[0_8px_20px_-6px_rgba(217,119,6,0.45)] hover:bg-amber-700 active:bg-amber-800 dark:bg-amber-500 dark:text-[#04140F] dark:hover:bg-amber-400'
                : ''
            }`}
          >
            <Play className="h-5 w-5 fill-current" aria-hidden="true" />
            <span>{isGpsBlocked ? 'ENABLE GPS TO START' : 'START RUN'}</span>
          </Button>
        </div>

        {/* 3. GPS Readiness & Accuracy Status */}
        <section aria-label="GPS readiness">
          <SignalIndicator
            quality={signalQuality}
            accuracyMeters={accuracyMeters}
            isStale={isGpsStale}
          />
        </section>
      </div>

      {/* 4. Single Live Map Instance (mobile: after GPS status; desktop: right column spanning rows 1–2) */}
      <section
        aria-label="Current location map"
        className="min-w-0 lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1"
      >
        <Card padding="none" className="overflow-hidden">
          <div className="hidden items-center justify-between border-b border-er-border px-4 py-3 lg:flex">
            <span className="text-xs font-semibold text-er-primary">
              Location Preview
            </span>
            <span className="er-caption">Live GPS view</span>
          </div>
          <RouteMap
            route={[]}
            currentPosition={currentPosition}
            mode="calibration"
            className="h-[240px] w-full rounded-none border-0 shadow-none sm:h-[280px] lg:h-[520px]"
          />
        </Card>
      </section>

      {/* 5–6. Today's Schedule Strip, Target & Secondary Run Settings */}
      <div className="flex min-w-0 flex-col gap-4 sm:gap-5 lg:col-span-7 lg:col-start-1 lg:row-start-2">
        {/* Slim 1-line Weekly Schedule summary strip */}
        <button
          type="button"
          onClick={onOpenWeeklySchedule}
          aria-label="Edit weekly schedule in Profile"
          className="flex min-h-[42px] w-full items-center justify-between gap-3 rounded-er-md border border-er-border bg-er-surface px-3.5 py-2 text-left transition-colors hover:border-er-brand-border hover:bg-er-surface-alt"
        >
          <span className="flex min-w-0 items-center gap-2 text-xs">
            <CalendarDays
              className="h-3.5 w-3.5 shrink-0 text-er-brand-soft-fg"
              aria-hidden="true"
            />
            <span className="shrink-0 font-semibold text-er-muted">
              {getDayMeta(todaySchedule.day).shortLabel}:
            </span>
            <span className="truncate font-semibold text-er-primary">
              {todaySchedule.title}
            </span>
            {todaySchedule.details && (
              <span className="hidden truncate text-er-muted sm:inline">
                · {todaySchedule.details}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-0.5 text-xs font-semibold text-er-brand-soft-fg whitespace-nowrap">
            <span>Schedule</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </button>

        {/* 5. Today's Target & Progress */}
        <Card as="section" aria-label="Today's running target and totals" padding="md">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md bg-er-brand-soft text-er-brand-soft-fg">
                <Activity className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="er-label text-er-secondary">Today&apos;s Target</div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="font-display text-2xl leading-none font-bold tabular-nums text-er-primary sm:text-3xl">
                    {MIN_STREAK_DISTANCE_KM.toFixed(1)} km
                  </span>
                  <span className="er-caption">daily streak goal</span>
                </div>
              </div>
            </div>

            <StatusBadge
              tone={todayQualifiedStreak ? 'success' : 'warning'}
              icon={<Flame className="h-3.5 w-3.5" />}
            >
              Day {currentStreak}
              {todayQualifiedStreak ? ' · Done' : ''}
            </StatusBadge>
          </div>

          <div className="mt-4 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span className="font-mono font-semibold tabular-nums text-er-primary">
                {safeTodayKm.toFixed(2)} km completed
              </span>
              <span className="font-mono font-medium tabular-nums text-er-muted">
                {todayQualifiedStreak || remainingTodayKm === 0
                  ? 'Target reached today'
                  : `${remainingTodayKm.toFixed(2)} km remaining`}
              </span>
            </div>

            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-er-surface-muted"
              role="progressbar"
              aria-label="Daily target progress"
              aria-valuenow={targetProgressPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-er-brand transition-all duration-200"
                style={{ width: `${targetProgressPct}%` }}
              />
            </div>
          </div>

          <Divider className="my-4" />

          <div className="grid grid-cols-3 gap-2 text-center sm:gap-3">
            <div className="min-w-0 rounded-er-md bg-er-surface-alt px-2 py-2.5">
              <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-er-muted">
                <Route className="h-3 w-3 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
                <span className="truncate">Total</span>
              </div>
              <div className="er-metric mt-0.5 truncate text-sm sm:text-base">
                {totalDistanceKm.toFixed(2)}
                <span className="ml-0.5 font-sans text-[11px] font-medium text-er-muted">
                  km
                </span>
              </div>
            </div>

            <div className="min-w-0 rounded-er-md bg-er-surface-alt px-2 py-2.5">
              <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-er-muted">
                <Hash className="h-3 w-3 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
                <span className="truncate">Runs</span>
              </div>
              <div className="er-metric mt-0.5 text-sm sm:text-base">
                {totalRuns}
              </div>
            </div>

            <div className="min-w-0 rounded-er-md bg-er-surface-alt px-2 py-2.5">
              <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-er-muted">
                <Trophy className="h-3 w-3 shrink-0 text-er-warning-fg" aria-hidden="true" />
                <span className="truncate">Longest</span>
              </div>
              <div className="er-metric mt-0.5 truncate text-sm sm:text-base">
                {longestRunKm.toFixed(2)}
                <span className="ml-0.5 font-sans text-[11px] font-medium text-er-muted">
                  km
                </span>
              </div>
            </div>
          </div>

          {showStreakRiskRow && (
            <>
              <Divider className="my-3.5" />
              <div
                className="flex flex-wrap items-center justify-between gap-2 text-xs"
                role="status"
              >
                <span className="min-w-0 flex-1 text-er-warning-fg font-medium">
                  {streakFreezeEnabled
                    ? streakFreezeUsedThisWeek
                      ? 'Freeze used · 2.0+ km keeps your streak'
                      : 'Rest Day Freeze armed for this week'
                    : 'Run 2.0+ km today to keep your streak'}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!streakFreezeEnabled ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={onToggleStreakFreeze}
                      className="border-er-warning-border bg-er-warning-bg text-er-warning-fg"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Freeze</span>
                    </Button>
                  ) : (
                    <StatusBadge
                      tone="success"
                      icon={<ShieldCheck className="h-3.5 w-3.5" />}
                    >
                      Freeze On
                    </StatusBadge>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={onDismissStreakWarning}
                    aria-label="Dismiss streak reminder"
                    className="min-h-[38px] min-w-[38px] text-er-muted"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>

        {/* ExactRun AI Running Coach Entry Card */}
        <CoachHomeCard
          onOpenCoach={onOpenCoach}
          activePlanSummary={activeCoachPlanSummary}
        />

        {/* 6. Secondary Settings & Run Preferences */}
        <Card as="section" aria-label="Run preferences" padding="md">
          <SectionHeader
            title="Run Settings"
            description={`${countdownLabel} countdown · ${splitLabel} · ${cueModeLabel}`}
            icon={<SlidersHorizontal className="h-4 w-4" />}
            action={
              <Button variant="outline" size="sm" onClick={onOpenRunSettings}>
                Customize
              </Button>
            }
          />

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <ToggleButton
              pressed={voiceAlertsEnabled}
              onToggle={onToggleVoiceAlerts}
              icon={
                voiceAlertsEnabled ? (
                  <Volume2 className="h-4 w-4" />
                ) : (
                  <VolumeX className="h-4 w-4" />
                )
              }
              className="min-h-[42px] flex-1 basis-[132px]"
            >
              Voice: {voiceAlertsEnabled ? 'On' : 'Off'}
            </ToggleButton>

            <ToggleButton
              pressed={autoPauseEnabled}
              onToggle={onToggleAutoPause}
              icon={<PauseCircle className="h-4 w-4" />}
              className="min-h-[42px] flex-1 basis-[132px]"
            >
              Auto-Pause: {autoPauseEnabled ? 'On' : 'Off'}
            </ToggleButton>
          </div>

          <Divider className="my-3.5" />

          <button
            type="button"
            onClick={onOpenScreenAwakeNotice}
            className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-er-md px-2 py-1.5 text-left transition-colors hover:bg-er-surface-muted"
          >
            <span className="flex min-w-0 items-center gap-2.5 text-xs font-medium text-er-secondary">
              <Smartphone
                className="h-4 w-4 shrink-0 text-er-brand-soft-fg"
                aria-hidden="true"
              />
              <span className="truncate">
                Screen Awake keeps GPS reliable during runs
              </span>
            </span>
            <span className="shrink-0 text-xs font-semibold text-er-brand-soft-fg whitespace-nowrap">
              View Tip
            </span>
          </button>
        </Card>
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
