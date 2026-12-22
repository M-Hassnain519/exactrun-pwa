import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  Gauge,
  Lock,
  Pause,
  PauseCircle,
  Play,
  Square,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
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
import {
  Button,
  Card,
  Divider,
  InfoChip,
  SegmentedControl,
  StatusBadge,
  ToggleButton,
} from './ui';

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
  const [isFinishing, setIsFinishing] = useState(false);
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
  const activeSplits = splitInterval === '500m' ? splits500m : splits;
  const hasSplits = splits500m.length > 0 || splits.length > 0;
  const modeLabel =
    goalConfig && goalConfig.mode !== 'free' ? goalConfig.label : 'Free Run';
  const isGpsReliableForSpeed =
    signalQuality === 'strong' || signalQuality === 'good';
  const showCurrentPace =
    currentPaceSecPerKm !== null &&
    Number.isFinite(currentPaceSecPerKm) &&
    currentPaceSecPerKm > 0 &&
    !isPaused &&
    !isAutoPaused;
  const rawSpeedKmh =
    showCurrentPace && isGpsReliableForSpeed && !isGpsStale
      ? 3600 / currentPaceSecPerKm
      : null;
  const displaySpeedKmh =
    rawSpeedKmh !== null &&
    Number.isFinite(rawSpeedKmh) &&
    rawSpeedKmh > 0 &&
    rawSpeedKmh <= 45
      ? rawSpeedKmh.toFixed(1)
      : null;

  const handlePauseToggle = () => {
    setConfirmFinish(false);
    setIsFinishing(false);
    onTogglePause();
  };

  const handleConfirmFinish = () => {
    if (isFinishing) return;
    setIsFinishing(true);
    onFinishRun();
  };

  const sessionStatusBadge = isPaused ? (
    <StatusBadge tone="warning" icon={<Pause className="h-3 w-3" />}>
      Paused
    </StatusBadge>
  ) : isAutoPaused ? (
    <StatusBadge tone="warning" icon={<PauseCircle className="h-3 w-3" />}>
      Auto-Paused
    </StatusBadge>
  ) : goalProgress?.intervalPhase === 'rest' ? (
    <StatusBadge tone="info" icon={<Timer className="h-3 w-3" />}>
      Rest Interval
    </StatusBadge>
  ) : goalProgress?.isTargetCompleted ? (
    <StatusBadge tone="success" icon={<CheckCircle2 className="h-3 w-3" />}>
      Goal Reached
    </StatusBadge>
  ) : null;

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* Compact GPS status & session indicators bar */}
      <Card
        as="section"
        aria-label="Live GPS and running indicators"
        padding="sm"
        className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3"
      >
        <div className="min-w-0">
          <SignalIndicator
            quality={signalQuality}
            accuracyMeters={accuracyMeters}
            isStale={isGpsStale}
            compact
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ToggleButton
            pressed={voiceAlertsEnabled}
            onToggle={onToggleVoiceAlerts}
            icon={
              voiceAlertsEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )
            }
            className="min-h-[38px] px-2.5 text-[11px] sm:px-3 sm:text-xs"
          >
            {voiceAlertsEnabled
              ? `Voice ${splitAlertInterval === '500m' ? '500m' : '1 km'}`
              : 'Muted'}
          </ToggleButton>

          <InfoChip
            tone={wakeLockActive ? 'brand' : 'neutral'}
            icon={<Lock className="h-3 w-3" />}
            className="py-1"
          >
            {wakeLockActive ? 'Screen Awake' : 'Standard Sleep'}
          </InfoChip>

          {autoPauseEnabled && (
            <InfoChip
              tone={isAutoPaused && !isPaused ? 'warning' : 'neutral'}
              icon={<PauseCircle className="h-3 w-3" />}
              className="py-1"
            >
              {isAutoPaused && !isPaused ? 'Auto-Paused' : 'Auto-Pause'}
            </InfoChip>
          )}
        </div>
      </Card>

      {/* Contextual GPS / Auto-Pause status notices */}
      {isAutoPaused && !isPaused && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-er-md border border-er-warning-border bg-er-warning-bg px-3.5 py-2.5 text-xs font-semibold text-er-warning-fg sm:text-sm"
          role="status"
        >
          <div className="flex min-w-0 items-center gap-2">
            <PauseCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="leading-snug">
              Auto-paused while stopped. Start moving to resume tracking.
            </span>
          </div>
          <StatusBadge tone="warning">Auto-Paused</StatusBadge>
        </div>
      )}

      {isGpsLostOrBlocked && !isPaused && (
        <div
          className="flex items-center gap-2.5 rounded-er-md border border-er-error-border bg-er-error-bg px-3.5 py-2.5 text-xs font-medium text-er-error-fg sm:text-sm"
          role="alert"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="leading-snug">
            {signalQuality === 'denied'
              ? 'Location permission blocked. Re-enable GPS permission to continue tracking distance.'
              : 'GPS is unavailable on this device or browser. Your elapsed time is still saved.'}
          </span>
        </div>
      )}

      {!isGpsLostOrBlocked && isWeakSignal && !isPaused && !isAutoPaused && (
        <div
          className="flex items-center gap-2.5 rounded-er-md border border-er-warning-border bg-er-warning-bg px-3.5 py-2.5 text-xs font-medium text-er-warning-fg sm:text-sm"
          role="status"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="leading-snug">
            Weak GPS (&gt;15 m). Distance paused until signal recovers.
          </span>
        </div>
      )}

      {!isGpsLostOrBlocked &&
        !isWeakSignal &&
        isGpsStale &&
        !isPaused &&
        !isAutoPaused && (
          <div
            className="flex items-center gap-2.5 rounded-er-md border border-er-warning-border bg-er-warning-bg px-3.5 py-2.5 text-xs font-medium text-er-warning-fg sm:text-sm"
            role="status"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="leading-snug">
              Reconnecting GPS after screen lock or signal pause. Your run draft is saved locally.
            </span>
          </div>
        )}

      {/* Primary metrics + Controls + Live Route Map */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch lg:gap-5">
        {/* Left / Top: Distraction-free live metrics & single authoritative controls */}
        <Card
          as="section"
          aria-label="Live running metrics"
          padding="md"
          className={`flex min-w-0 flex-col justify-between gap-5 transition-colors sm:p-6 lg:col-span-5 ${
            isPaused || isAutoPaused ? 'border-er-warning-border' : ''
          }`}
        >
          {/* 1. Primary Metric: Exact Distance */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-er-muted">
                <span>Distance</span>
                <span aria-hidden="true">·</span>
                <span className="truncate text-er-secondary">{modeLabel}</span>
              </div>
              {sessionStatusBadge}
            </div>

            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-display text-[clamp(3.35rem,15vw,4.75rem)] leading-none font-bold tracking-tight tabular-nums text-er-primary">
                {formatDistanceKm(distanceMeters)}
              </span>
              <span className="text-lg font-bold text-er-brand-soft-fg sm:text-xl">
                km
              </span>
            </div>

            {/* Goal / Benchmark / Interval / Tempo progress */}
            {goalProgress ? (
              <div className="mt-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="font-semibold text-er-primary">
                    {goalProgress.title}
                  </span>
                  <div className="flex items-center gap-2">
                    {goalProgress.aheadBehindLabel && (
                      <span
                        className={`font-mono text-xs font-bold whitespace-nowrap ${
                          goalProgress.aheadBehindState === 'ahead'
                            ? 'text-er-success-fg'
                            : goalProgress.aheadBehindState === 'behind'
                              ? 'text-er-warning-fg'
                              : 'text-er-info-fg'
                        }`}
                      >
                        {goalProgress.aheadBehindLabel}
                      </span>
                    )}
                    <span className="text-er-muted whitespace-nowrap">
                      {goalProgress.rightLabel}
                    </span>
                  </div>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-er-surface-muted"
                  role="progressbar"
                  aria-label="Run goal progress"
                  aria-valuenow={Math.round(goalProgress.progressPct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      goalProgress.intervalPhase === 'rest'
                        ? 'bg-sky-500 dark:bg-sky-400'
                        : 'bg-er-brand'
                    }`}
                    style={{ width: `${goalProgress.progressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-er-muted">
                  <span>{goalProgress.leftLabel}</span>
                  <span>{Math.round(goalProgress.progressPct)}%</span>
                </div>
              </div>
            ) : (
              fallbackPct !== null &&
              fallbackRemainingKm !== null &&
              targetKm !== null && (
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs tabular-nums text-er-muted">
                    <span>Target {targetKm.toFixed(1)} km</span>
                    <span className="font-medium text-er-secondary">
                      {fallbackRemainingKm > 0
                        ? `${fallbackRemainingKm.toFixed(3)} km left`
                        : 'Target reached'}
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-er-surface-muted"
                    role="progressbar"
                    aria-label="Target distance progress"
                    aria-valuenow={Math.round(fallbackPct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-er-brand transition-[width] duration-300"
                      style={{ width: `${fallbackPct}%` }}
                    />
                  </div>
                </div>
              )
            )}
          </div>

          <Divider />

          {/* 2. Secondary Metrics: Balanced Elapsed Time & Avg Pace (single-line safe at 320px) */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div className="min-w-0">
              <div className="er-label text-er-muted">
                {showTotalElapsed ? 'Moving Time' : 'Elapsed Time'}
              </div>
              <div className="er-metric mt-1 text-xl leading-tight whitespace-nowrap sm:text-[1.75rem]">
                {formatDuration(elapsedSec)}
              </div>
              <div className="er-caption mt-0.5 tabular-nums whitespace-nowrap">
                {showTotalElapsed
                  ? `Total ${formatDuration(totalElapsedSec)}`
                  : 'mm:ss'}
              </div>
            </div>

            <div className="min-w-0 border-l border-er-divider pl-3 sm:pl-4">
              <div className="er-label text-er-muted">Avg Pace</div>
              <div className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
                <span className="font-mono text-[19px] leading-tight font-bold tabular-nums text-er-brand-soft-fg sm:text-[1.75rem]">
                  {formatPace(avgPaceSecPerKm)}
                </span>
                <span className="text-[11px] font-semibold text-er-muted sm:text-xs">
                  /km
                </span>
              </div>
              <div className="er-caption mt-0.5 whitespace-nowrap">
                session average
              </div>
            </div>
          </div>

          <Divider />

          {/* 3. Tertiary Stats: Current Pace, Calories & dedicated Speed row */}
          <div className="space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
                <span className="font-semibold text-er-muted">Current Pace</span>
                <span className="font-mono text-sm font-bold tabular-nums text-er-primary">
                  {showCurrentPace ? formatPace(currentPaceSecPerKm) : '--:--'}
                </span>
                <span className="text-er-muted whitespace-nowrap">/km</span>
              </div>

              <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                <Flame
                  className="h-3.5 w-3.5 shrink-0 text-er-warning-fg"
                  aria-hidden="true"
                />
                <span className="font-semibold text-er-muted">Calories</span>
                <span className="font-mono text-sm font-bold tabular-nums text-er-primary">
                  {liveCalories}
                </span>
                <span className="text-er-muted whitespace-nowrap">kcal</span>
              </div>
            </div>

            <div className="flex min-w-0 items-center justify-between gap-2 rounded-er-sm bg-er-surface-alt px-3 py-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <Gauge
                  className="h-3.5 w-3.5 shrink-0 text-er-brand-soft-fg"
                  aria-hidden="true"
                />
                <span className="font-semibold text-er-muted">Speed</span>
              </div>
              <div className="flex shrink-0 items-baseline gap-1 whitespace-nowrap">
                <span className="font-mono text-sm font-bold tabular-nums text-er-primary">
                  {displaySpeedKmh !== null ? displaySpeedKmh : '--'}
                </span>
                <span className="text-er-muted whitespace-nowrap">km/h</span>
              </div>
            </div>
          </div>

          {/* 4. Session Controls (single authoritative Pause/Resume + safe Finish confirmation) */}
          <div className="pt-1">
            {!confirmFinish ? (
              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant={isPaused ? 'primary' : 'outline'}
                  size="lg"
                  fullWidth
                  onClick={handlePauseToggle}
                  className={`min-h-[56px] text-base font-bold ${
                    isPaused
                      ? ''
                      : 'border-er-border-strong bg-er-surface-muted text-er-primary hover:bg-er-surface-elevated'
                  }`}
                >
                  {isPaused ? (
                    <>
                      <Play className="h-4.5 w-4.5 fill-current" aria-hidden="true" />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Pause className="h-4.5 w-4.5" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  )}
                </Button>

                <Button
                  variant="destructiveSoft"
                  size="lg"
                  fullWidth
                  onClick={() => setConfirmFinish(true)}
                  className="min-h-[56px] text-base font-semibold"
                >
                  <Square className="h-4 w-4" aria-hidden="true" />
                  <span>Finish</span>
                </Button>
              </div>
            ) : (
              <div
                className="space-y-2.5 rounded-er-md border border-er-error-border bg-er-error-bg p-3"
                role="alertdialog"
                aria-label="Confirm finishing run"
              >
                <p className="text-center text-xs font-semibold text-er-error-fg">
                  Finish and save this run?
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    variant="outline"
                    size="md"
                    fullWidth
                    disabled={isFinishing}
                    onClick={() => setConfirmFinish(false)}
                    className="min-h-[48px] bg-er-surface"
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    size="md"
                    fullWidth
                    disabled={isFinishing}
                    onClick={handleConfirmFinish}
                    className="min-h-[48px]"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>{isFinishing ? 'Finishing…' : 'Finish Run'}</span>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Right / Bottom: Single Live Route Map + Splits */}
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
          <RouteMap
            route={route}
            currentPosition={currentPosition}
            mode="live"
            className="h-[280px] w-full sm:h-[340px] lg:min-h-[420px] lg:flex-1"
          />

          {hasSplits && (
            <Card as="section" aria-label="Completed splits" padding="md">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="er-section-title text-sm">
                  {splitInterval === '500m' ? '500m Splits' : '1 km Splits'}
                </h2>
                <SegmentedControl<'500m' | '1km'>
                  ariaLabel="Split distance interval"
                  size="sm"
                  value={splitInterval}
                  onChange={setSplitInterval}
                  options={[
                    { value: '500m', label: '500m' },
                    { value: '1km', label: '1 km' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {activeSplits.map((s) => (
                  <div
                    key={`${splitInterval}-${s.kmIndex}`}
                    className="min-w-0 rounded-er-md border border-er-border bg-er-surface-alt px-3 py-2.5"
                  >
                    <div className="er-caption truncate tabular-nums">
                      {splitInterval === '500m'
                        ? `#${s.kmIndex} · ${formatHalfKmMarkLabel(s)}`
                        : `Kilometer ${s.kmIndex}`}
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1 whitespace-nowrap">
                      <span className="font-mono text-base font-bold tabular-nums text-er-brand-soft-fg">
                        {formatPace(s.paceSecPerKm)}
                      </span>
                      <span className="text-[11px] font-medium text-er-muted">
                        /km
                      </span>
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-er-secondary">
                      {formatDuration(s.splitDurationSec)}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
