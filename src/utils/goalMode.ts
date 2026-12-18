import { GoalModeType, RunGoalConfig } from '../types/run';
import { formatDuration, formatPace } from './gpsAccuracyEngine';

export const GOAL_CONFIG_STORAGE_KEY = 'exactrun_goal_config_v1';

export interface IntervalLiveState {
  phase: 'work' | 'rest' | 'done';
  round: number;
  totalRounds: number;
  phaseStartDistM: number;
  phaseStartElapsedSec: number;
}

export interface LiveGoalProgress {
  mode: GoalModeType;
  title: string;
  progressPct: number;
  leftLabel: string;
  rightLabel: string;
  aheadBehindLabel: string | null;
  aheadBehindState: 'ahead' | 'behind' | 'on_pace' | null;
  intervalPhase?: 'work' | 'rest' | 'done';
  isTargetCompleted: boolean;
}

export const DEFAULT_FREE_GOAL: RunGoalConfig = {
  mode: 'free',
  targetDistanceKm: null,
  targetDurationSec: null,
  targetPaceSecPerKm: null,
  label: 'Free Run',
};

export const DISTANCE_PRESETS_KM = [1, 2, 3, 5, 10];
export const TIME_PRESETS_MIN = [15, 20, 30, 45];

export interface TargetPacePreset {
  id: string;
  label: string;
  targetDistanceKm: number | null;
  targetDurationSec: number | null;
  targetPaceSecPerKm: number;
}

export const TARGET_PACE_PRESETS: TargetPacePreset[] = [
  {
    id: '2k_12m',
    label: '2.0 km in 12:00',
    targetDistanceKm: 2,
    targetDurationSec: 720,
    targetPaceSecPerKm: 360,
  },
  {
    id: '5k_25m',
    label: '5.0 km in 25:00',
    targetDistanceKm: 5,
    targetDurationSec: 1500,
    targetPaceSecPerKm: 300,
  },
  {
    id: '5k_30m',
    label: '5.0 km in 30:00',
    targetDistanceKm: 5,
    targetDurationSec: 1800,
    targetPaceSecPerKm: 360,
  },
  {
    id: 'pace_530',
    label: '5:30 /km Open',
    targetDistanceKm: null,
    targetDurationSec: null,
    targetPaceSecPerKm: 330,
  },
];

export interface IntervalPreset {
  id: string;
  label: string;
  rounds: number;
  workDistanceMeters: number;
  restDurationSec: number;
}

export const INTERVAL_PRESETS: IntervalPreset[] = [
  {
    id: '5x500_60',
    label: '5×500m · 60s rest',
    rounds: 5,
    workDistanceMeters: 500,
    restDurationSec: 60,
  },
  {
    id: '4x400_60',
    label: '4×400m · 60s rest',
    rounds: 4,
    workDistanceMeters: 400,
    restDurationSec: 60,
  },
  {
    id: '6x500_90',
    label: '6×500m · 90s rest',
    rounds: 6,
    workDistanceMeters: 500,
    restDurationSec: 90,
  },
  {
    id: '4x1k_90',
    label: '4×1 km · 90s rest',
    rounds: 4,
    workDistanceMeters: 1000,
    restDurationSec: 90,
  },
];

export function buildDistanceGoal(distanceKm: number): RunGoalConfig {
  const safeKm = Number(Math.min(200, Math.max(0.2, distanceKm)).toFixed(2));
  return {
    mode: 'distance',
    targetDistanceKm: safeKm,
    targetDurationSec: null,
    targetPaceSecPerKm: null,
    label: `${safeKm % 1 === 0 ? safeKm.toFixed(0) : safeKm} km Goal`,
  };
}

export function buildTimeGoal(minutes: number): RunGoalConfig {
  const safeMin = Math.round(Math.min(360, Math.max(1, minutes)));
  return {
    mode: 'time',
    targetDistanceKm: null,
    targetDurationSec: safeMin * 60,
    targetPaceSecPerKm: null,
    label: `${safeMin} min Goal`,
  };
}

export function buildTargetPaceGoal(params: {
  targetDistanceKm: number | null;
  targetDurationSec: number | null;
  targetPaceSecPerKm: number;
}): RunGoalConfig {
  const safePace = Math.round(Math.min(1800, Math.max(120, params.targetPaceSecPerKm)));
  const safeDist =
    typeof params.targetDistanceKm === 'number' && params.targetDistanceKm > 0
      ? Number(Math.min(200, Math.max(0.2, params.targetDistanceKm)).toFixed(2))
      : null;
  const safeDur =
    typeof params.targetDurationSec === 'number' && params.targetDurationSec > 0
      ? Math.round(params.targetDurationSec)
      : safeDist
      ? Math.round(safeDist * safePace)
      : null;

  const label =
    safeDist && safeDur
      ? `${safeDist.toFixed(1)} km in ${formatDuration(safeDur)}`
      : `${formatPace(safePace)}/km Pace`;

  return {
    mode: 'target_pace',
    targetDistanceKm: safeDist,
    targetDurationSec: safeDur,
    targetPaceSecPerKm: safePace,
    label,
  };
}

export function buildIntervalsGoal(params: {
  rounds: number;
  workDistanceMeters: number;
  restDurationSec: number;
}): RunGoalConfig {
  const rounds = Math.round(Math.min(20, Math.max(1, params.rounds)));
  const workDistanceMeters = Math.round(
    Math.min(5000, Math.max(100, params.workDistanceMeters))
  );
  const restDurationSec = Math.round(
    Math.min(600, Math.max(10, params.restDurationSec))
  );
  const workLabel =
    workDistanceMeters >= 1000 && workDistanceMeters % 1000 === 0
      ? `${workDistanceMeters / 1000}km`
      : `${workDistanceMeters}m`;
  return {
    mode: 'intervals',
    targetDistanceKm: Number(((rounds * workDistanceMeters) / 1000).toFixed(2)),
    targetDurationSec: null,
    targetPaceSecPerKm: null,
    intervalRounds: rounds,
    workDistanceMeters,
    restDurationSec,
    label: `${rounds}×${workLabel} (${restDurationSec}s rest)`,
  };
}

export function sanitizeGoalConfig(raw: unknown): RunGoalConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_FREE_GOAL;
  const g = raw as Partial<RunGoalConfig>;
  if (g.mode === 'distance' && typeof g.targetDistanceKm === 'number' && g.targetDistanceKm > 0) {
    return buildDistanceGoal(g.targetDistanceKm);
  }
  if (g.mode === 'time' && typeof g.targetDurationSec === 'number' && g.targetDurationSec > 0) {
    return buildTimeGoal(g.targetDurationSec / 60);
  }
  if (
    g.mode === 'target_pace' &&
    typeof g.targetPaceSecPerKm === 'number' &&
    g.targetPaceSecPerKm > 0
  ) {
    return buildTargetPaceGoal({
      targetDistanceKm: typeof g.targetDistanceKm === 'number' ? g.targetDistanceKm : null,
      targetDurationSec: typeof g.targetDurationSec === 'number' ? g.targetDurationSec : null,
      targetPaceSecPerKm: g.targetPaceSecPerKm,
    });
  }
  if (
    g.mode === 'intervals' &&
    typeof g.intervalRounds === 'number' &&
    typeof g.workDistanceMeters === 'number' &&
    typeof g.restDurationSec === 'number'
  ) {
    return buildIntervalsGoal({
      rounds: g.intervalRounds,
      workDistanceMeters: g.workDistanceMeters,
      restDurationSec: g.restDurationSec,
    });
  }
  return DEFAULT_FREE_GOAL;
}

export function loadGoalConfig(): RunGoalConfig {
  try {
    const raw = localStorage.getItem(GOAL_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_FREE_GOAL;
    return sanitizeGoalConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_FREE_GOAL;
  }
}

export function saveGoalConfig(goal: RunGoalConfig): void {
  try {
    localStorage.setItem(GOAL_CONFIG_STORAGE_KEY, JSON.stringify(goal));
  } catch {
    // Ignore storage errors
  }
}

function formatPaceDeltaSec(deltaSec: number): {
  label: string;
  state: 'ahead' | 'behind' | 'on_pace';
} {
  const rounded = Math.round(deltaSec);
  if (Math.abs(rounded) <= 3) {
    return { label: 'On Pace', state: 'on_pace' };
  }
  const abs = Math.abs(rounded);
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  const formatted = `${mins}:${String(secs).padStart(2, '0')}`;
  if (rounded < 0) {
    return { label: `-${formatted}/km Ahead`, state: 'ahead' };
  }
  return { label: `+${formatted}/km Behind`, state: 'behind' };
}

export function computeLiveGoalProgress(params: {
  goal: RunGoalConfig;
  distanceMeters: number;
  elapsedSec: number;
  avgPaceSecPerKm: number | null;
  intervalState?: IntervalLiveState | null;
}): LiveGoalProgress | null {
  const { goal, distanceMeters, elapsedSec, avgPaceSecPerKm, intervalState } = params;
  if (goal.mode === 'free') return null;

  const distanceKm = distanceMeters / 1000;
  const effectivePace =
    avgPaceSecPerKm ??
    (distanceMeters >= 60 && elapsedSec >= 12 ? elapsedSec / (distanceMeters / 1000) : null);

  let aheadBehindLabel: string | null = null;
  let aheadBehindState: 'ahead' | 'behind' | 'on_pace' | null = null;

  if (
    typeof goal.targetPaceSecPerKm === 'number' &&
    goal.targetPaceSecPerKm > 0 &&
    effectivePace !== null &&
    Number.isFinite(effectivePace)
  ) {
    const delta = formatPaceDeltaSec(effectivePace - goal.targetPaceSecPerKm);
    aheadBehindLabel = delta.label;
    aheadBehindState = delta.state;
  }

  if (goal.mode === 'distance') {
    const targetKm = goal.targetDistanceKm ?? 5;
    const progressPct = Math.min(100, (distanceKm / Math.max(0.05, targetKm)) * 100);
    const remainingKm = Math.max(0, targetKm - distanceKm);
    return {
      mode: 'distance',
      title: `Target ${targetKm.toFixed(1)} km`,
      progressPct,
      leftLabel: `${distanceKm.toFixed(2)} / ${targetKm.toFixed(1)} km`,
      rightLabel:
        remainingKm > 0 ? `${remainingKm.toFixed(2)} km left` : 'Target reached',
      aheadBehindLabel,
      aheadBehindState,
      isTargetCompleted: distanceKm >= targetKm,
    };
  }

  if (goal.mode === 'time') {
    const targetSec = goal.targetDurationSec ?? 1200;
    const progressPct = Math.min(100, (elapsedSec / Math.max(1, targetSec)) * 100);
    const remainingSec = Math.max(0, targetSec - elapsedSec);
    return {
      mode: 'time',
      title: `Time Goal ${formatDuration(targetSec)}`,
      progressPct,
      leftLabel: `${formatDuration(elapsedSec)} / ${formatDuration(targetSec)}`,
      rightLabel:
        remainingSec > 0 ? `${formatDuration(remainingSec)} left` : 'Time reached',
      aheadBehindLabel,
      aheadBehindState,
      isTargetCompleted: elapsedSec >= targetSec,
    };
  }

  if (goal.mode === 'target_pace') {
    const targetPace = goal.targetPaceSecPerKm ?? 360;
    const targetKm = goal.targetDistanceKm ?? null;
    const targetDur = goal.targetDurationSec ?? null;

    if (targetKm && targetKm > 0) {
      const progressPct = Math.min(100, (distanceKm / targetKm) * 100);
      const remainingKm = Math.max(0, targetKm - distanceKm);
      return {
        mode: 'target_pace',
        title: `Target ${targetKm.toFixed(1)} km @ ${formatPace(targetPace)}/km`,
        progressPct,
        leftLabel:
          targetDur !== null
            ? `Goal ${formatDuration(targetDur)}`
            : `Target ${formatPace(targetPace)}/km`,
        rightLabel:
          remainingKm > 0 ? `${remainingKm.toFixed(2)} km left` : 'Goal reached',
        aheadBehindLabel,
        aheadBehindState,
        isTargetCompleted: distanceKm >= targetKm,
      };
    }

    return {
      mode: 'target_pace',
      title: `Target Pace ${formatPace(targetPace)}/km`,
      progressPct: effectivePace
        ? Math.min(100, Math.max(12, (targetPace / effectivePace) * 100))
        : 0,
      leftLabel: `Current ${formatPace(effectivePace)}/km`,
      rightLabel: `Goal ${formatPace(targetPace)}/km`,
      aheadBehindLabel,
      aheadBehindState,
      isTargetCompleted: false,
    };
  }

  // Intervals mode
  const totalRounds = goal.intervalRounds ?? 5;
  const workMeters = goal.workDistanceMeters ?? 500;
  const restSec = goal.restDurationSec ?? 60;
  const live = intervalState ?? {
    phase: 'work',
    round: 1,
    totalRounds,
    phaseStartDistM: 0,
    phaseStartElapsedSec: 0,
  };

  if (live.phase === 'done') {
    return {
      mode: 'intervals',
      title: `Intervals Complete (${totalRounds}/${totalRounds})`,
      progressPct: 100,
      leftLabel: `${totalRounds}×${workMeters}m finished`,
      rightLabel: 'Cool down or Finish',
      aheadBehindLabel: null,
      aheadBehindState: null,
      intervalPhase: 'done',
      isTargetCompleted: true,
    };
  }

  if (live.phase === 'rest') {
    const phaseElapsed = Math.max(0, elapsedSec - live.phaseStartElapsedSec);
    const remainingRest = Math.max(0, restSec - phaseElapsed);
    const progressPct = Math.min(100, (phaseElapsed / Math.max(1, restSec)) * 100);
    return {
      mode: 'intervals',
      title: `Rest ${live.round}/${totalRounds}`,
      progressPct,
      leftLabel: `Recover · Round ${live.round}/${totalRounds}`,
      rightLabel: `${Math.ceil(remainingRest)}s left`,
      aheadBehindLabel: null,
      aheadBehindState: null,
      intervalPhase: 'rest',
      isTargetCompleted: false,
    };
  }

  const workDoneM = Math.max(0, distanceMeters - live.phaseStartDistM);
  const remainingWorkM = Math.max(0, workMeters - workDoneM);
  const progressPct = Math.min(100, (workDoneM / Math.max(10, workMeters)) * 100);
  return {
    mode: 'intervals',
    title: `Work ${live.round}/${totalRounds} · ${workMeters}m`,
    progressPct,
    leftLabel: `${Math.round(workDoneM)} / ${workMeters}m`,
    rightLabel: `${Math.round(remainingWorkM)}m left`,
    aheadBehindLabel: null,
    aheadBehindState: null,
    intervalPhase: 'work',
    isTargetCompleted: false,
  };
}
