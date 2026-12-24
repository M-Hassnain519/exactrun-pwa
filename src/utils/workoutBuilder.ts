import type {
  CustomWorkout,
  CustomWorkoutCategory,
  WorkoutPreviewResult,
  WorkoutPreviewStep,
} from '../types/community';
import type { RunGoalConfig, ScheduleDayPlan, WeekDayKey } from '../types/run';
import { formatPace } from './gpsAccuracyEngine';
import { buildIntervalsGoal, buildTargetPaceGoal } from './goalMode';

const WORKOUTS_KEY_PREFIX = 'exactrun_custom_workouts_v1_';
const MAX_CUSTOM_WORKOUTS = 20;

function getScope(uid: string | null | undefined): string {
  return typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid) ? uid : 'guest';
}

export const RACE_PREP_TEMPLATES: CustomWorkout[] = [
  {
    id: 'tpl_run_walk_foundation',
    title: 'Run/Walk Foundation',
    category: 'run_walk',
    rounds: 6,
    workValue: 120,
    workUnit: 'seconds',
    recoveryValue: 60,
    recoveryUnit: 'seconds',
    targetPaceSecPerKm: null,
    warmupMin: 5,
    cooldownMin: 5,
    notes: 'Easy conversational jogging alternated with brisk walking to build aerobic durability gently.',
    isTemplate: true,
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tpl_2k_benchmark_sharpen',
    title: '2 km Benchmark Sharpen',
    category: 'race_prep',
    rounds: 4,
    workValue: 500,
    workUnit: 'meters',
    recoveryValue: 90,
    recoveryUnit: 'seconds',
    targetPaceSecPerKm: 330,
    warmupMin: 6,
    cooldownMin: 5,
    notes: 'Controlled repeats at goal 2 km rhythm. Keep the first two reps smooth and finish strong.',
    isTemplate: true,
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tpl_5k_cruise_intervals',
    title: '5K Cruise Intervals',
    category: 'race_prep',
    rounds: 4,
    workValue: 1000,
    workUnit: 'meters',
    recoveryValue: 90,
    recoveryUnit: 'seconds',
    targetPaceSecPerKm: 345,
    warmupMin: 8,
    cooldownMin: 6,
    notes: 'Steady threshold repeats preparing your legs and breathing for sustained 5 km pacing.',
    isTemplate: true,
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tpl_speed_400s',
    title: '400m Rhythm Repeats',
    category: 'intervals',
    rounds: 6,
    workValue: 400,
    workUnit: 'meters',
    recoveryValue: 75,
    recoveryUnit: 'seconds',
    targetPaceSecPerKm: 315,
    warmupMin: 8,
    cooldownMin: 6,
    notes: 'Crisp, relaxed turnover with tall posture and full easy walk/jog recovery between reps.',
    isTemplate: true,
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'tpl_10k_tempo_blocks',
    title: '10K Tempo Blocks',
    category: 'tempo',
    rounds: 3,
    workValue: 480,
    workUnit: 'seconds',
    recoveryValue: 120,
    recoveryUnit: 'seconds',
    targetPaceSecPerKm: 360,
    warmupMin: 8,
    cooldownMin: 6,
    notes: 'Comfortably hard 8-minute cruise blocks to build 10 km pace endurance without overloading.',
    isTemplate: true,
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  },
];

export function formatIntervalValue(value: number, unit: CustomWorkout['workUnit']): string {
  if (unit === 'meters') {
    return value >= 1000 && value % 1000 === 0 ? `${value / 1000} km` : `${Math.round(value)} m`;
  }
  const sec = Math.max(0, Math.round(value));
  if (sec >= 60 && sec % 60 === 0) return `${sec / 60} min`;
  if (sec >= 60) return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  return `${sec}s`;
}

export function validateCustomWorkout(
  draft: Partial<CustomWorkout>
): { valid: true; workout: CustomWorkout } | { valid: false; error: string } {
  const title = (draft.title || '').trim().slice(0, 60);
  if (!title) {
    return { valid: false, error: 'Give your workout a clear name.' };
  }

  const validCats: CustomWorkoutCategory[] = ['intervals', 'run_walk', 'tempo', 'race_prep'];
  const category: CustomWorkoutCategory =
    draft.category && validCats.includes(draft.category) ? draft.category : 'intervals';

  const rounds = Math.round(Number(draft.rounds));
  if (!Number.isFinite(rounds) || rounds < 1 || rounds > 20) {
    return { valid: false, error: 'Repetitions must be between 1 and 20.' };
  }

  const workUnit: CustomWorkout['workUnit'] =
    draft.workUnit === 'seconds' ? 'seconds' : 'meters';
  const workValue = Math.round(Number(draft.workValue));
  if (workUnit === 'meters' && (!Number.isFinite(workValue) || workValue < 50 || workValue > 5000)) {
    return { valid: false, error: 'Work distance must be between 50 m and 5,000 m.' };
  }
  if (workUnit === 'seconds' && (!Number.isFinite(workValue) || workValue < 15 || workValue > 3600)) {
    return { valid: false, error: 'Work duration must be between 15 seconds and 60 minutes.' };
  }

  const recoveryUnit: CustomWorkout['recoveryUnit'] =
    draft.recoveryUnit === 'meters' ? 'meters' : 'seconds';
  const recoveryValue = Math.round(Number(draft.recoveryValue));
  if (recoveryUnit === 'seconds' && (!Number.isFinite(recoveryValue) || recoveryValue < 15 || recoveryValue > 900)) {
    return { valid: false, error: 'Recovery time must be between 15 seconds and 15 minutes.' };
  }
  if (recoveryUnit === 'meters' && (!Number.isFinite(recoveryValue) || recoveryValue < 50 || recoveryValue > 2000)) {
    return { valid: false, error: 'Recovery distance must be between 50 m and 2,000 m.' };
  }

  let targetPaceSecPerKm: number | null = null;
  if (draft.targetPaceSecPerKm !== null && draft.targetPaceSecPerKm !== undefined) {
    const rawPace = Math.round(Number(draft.targetPaceSecPerKm));
    if (!Number.isFinite(rawPace) || rawPace < 150 || rawPace > 1200) {
      return { valid: false, error: 'Target pace must be between 2:30 and 20:00 /km.' };
    }
    targetPaceSecPerKm = rawPace;
  }

  const warmupMin = Math.round(Number(draft.warmupMin ?? 5));
  const cooldownMin = Math.round(Number(draft.cooldownMin ?? 5));
  if (!Number.isFinite(warmupMin) || warmupMin < 0 || warmupMin > 30) {
    return { valid: false, error: 'Warm-up must be between 0 and 30 minutes.' };
  }
  if (!Number.isFinite(cooldownMin) || cooldownMin < 0 || cooldownMin > 30) {
    return { valid: false, error: 'Cool-down must be between 0 and 30 minutes.' };
  }

  const nowIso = new Date().toISOString();
  const safeId =
    typeof draft.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(draft.id) && !draft.isTemplate
      ? draft.id
      : `wk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const notes = (draft.notes || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, 240);

  return {
    valid: true,
    workout: {
      id: safeId,
      title,
      category,
      rounds,
      workValue,
      workUnit,
      recoveryValue,
      recoveryUnit,
      targetPaceSecPerKm,
      warmupMin,
      cooldownMin,
      notes,
      createdAtIso: draft.createdAtIso && !draft.isTemplate ? draft.createdAtIso : nowIso,
      updatedAtIso: nowIso,
    },
  };
}

export function buildWorkoutPreview(
  workout: CustomWorkout,
  profileAge: number | null = null
): WorkoutPreviewResult {
  const defaultPaceSec = workout.targetPaceSecPerKm ?? (workout.category === 'run_walk' ? 420 : 360);
  const workSecEach =
    workout.workUnit === 'seconds'
      ? workout.workValue
      : (workout.workValue / 1000) * defaultPaceSec;
  const recoverySecEach =
    workout.recoveryUnit === 'seconds'
      ? workout.recoveryValue
      : (workout.recoveryValue / 1000) * 540; // ~9:00/km easy walk/jog recovery estimate

  const totalMainSec =
    workout.rounds * workSecEach + Math.max(0, workout.rounds - 1) * recoverySecEach;
  const estimatedMinutes = Math.max(
    5,
    Math.round(workout.warmupMin + totalMainSec / 60 + workout.cooldownMin)
  );

  const workDistKm =
    workout.workUnit === 'meters'
      ? (workout.rounds * workout.workValue) / 1000
      : (workout.rounds * workout.workValue) / defaultPaceSec;
  const estimatedDistanceKm = Number(workDistKm.toFixed(2));

  const workLabel = formatIntervalValue(workout.workValue, workout.workUnit);
  const recLabel = formatIntervalValue(workout.recoveryValue, workout.recoveryUnit);
  const paceSuffix = workout.targetPaceSecPerKm
    ? ` @ ~${formatPace(workout.targetPaceSecPerKm)} /km`
    : '';

  const steps: WorkoutPreviewStep[] = [];
  if (workout.warmupMin > 0) {
    steps.push({
      kind: 'warmup',
      label: 'Warm-Up',
      detail: `${workout.warmupMin} min easy jog or brisk walk + dynamic mobility`,
    });
  }
  steps.push({
    kind: 'work',
    label: `Main Set · ${workout.rounds}× ${workLabel}`,
    detail:
      workout.category === 'run_walk'
        ? `Run comfortably for ${workLabel}${paceSuffix}`
        : `Steady controlled effort for ${workLabel}${paceSuffix}`,
  });
  if (workout.rounds > 1) {
    steps.push({
      kind: 'recovery',
      label: `Recovery Between Reps`,
      detail: `${recLabel} easy walk or very slow jog between rounds`,
    });
  }
  if (workout.cooldownMin > 0) {
    steps.push({
      kind: 'cooldown',
      label: 'Cool-Down',
      detail: `${workout.cooldownMin} min easy walk and gentle calf/hip stretching`,
    });
  }

  let ageGuidance =
    'Progress gradually (no more than ~10% volume per week) and follow hard sessions with an easy or rest day.';
  let recommendedDaysPerWeek = '1–2 quality sessions/week';

  if (typeof profileAge === 'number' && Number.isFinite(profileAge)) {
    if (profileAge < 18) {
      ageGuidance =
        'Youth runner guidance: prioritize fun, smooth form, and generous recovery over max-effort sprints. Keep intensity moderate and avoid excessive back-to-back hard days.';
      recommendedDaysPerWeek = '1 light structured session/week';
    } else if (profileAge >= 60) {
      ageGuidance =
        'Masters 60+ guidance: extend warm-up to 8–10 min, favor brisk walk recoveries, and allow 48–72 hours of easy recovery between interval days.';
      recommendedDaysPerWeek = '1 quality session every 5–7 days';
    } else if (profileAge >= 40) {
      ageGuidance =
        'Masters 40+ guidance: allow extra warm-up mobility and at least 48 hours of easy/rest recovery after intense repeats to support tendon adaptation.';
      recommendedDaysPerWeek = '1–2 quality sessions/week with 48h recovery';
    }
  }

  const recoveryNote =
    workout.category === 'run_walk'
      ? 'Stay conversational during run segments; walk fully during recoveries.'
      : 'Stop early if you feel sharp pain, dizziness, or unusual chest discomfort.';

  return {
    steps,
    estimatedMinutes,
    estimatedDistanceKm,
    workToRestLabel: `${workLabel} on / ${recLabel} recovery`,
    ageGuidance,
    recoveryNote,
    recommendedDaysPerWeek,
  };
}

export function customWorkoutToGoalConfig(workout: CustomWorkout): RunGoalConfig {
  if (workout.workUnit === 'meters' && workout.recoveryUnit === 'seconds') {
    const restSec = Math.min(600, Math.max(10, Math.round(workout.recoveryValue)));
    return buildIntervalsGoal({
      rounds: workout.rounds,
      workDistanceMeters: workout.workValue,
      restDurationSec: restSec,
    });
  }
  if (workout.targetPaceSecPerKm) {
    return buildTargetPaceGoal({
      targetDistanceKm: null,
      targetDurationSec: null,
      targetPaceSecPerKm: workout.targetPaceSecPerKm,
    });
  }
  const preview = buildWorkoutPreview(workout);
  return {
    mode: 'time',
    targetDistanceKm: null,
    targetDurationSec: Math.max(60, preview.estimatedMinutes * 60),
    targetPaceSecPerKm: null,
    label: workout.title.slice(0, 48),
  };
}

export function customWorkoutToScheduleDay(
  workout: CustomWorkout,
  day: WeekDayKey,
  profileAge: number | null = null
): ScheduleDayPlan {
  const preview = buildWorkoutPreview(workout, profileAge);
  const workLabel = formatIntervalValue(workout.workValue, workout.workUnit);
  const recLabel = formatIntervalValue(workout.recoveryValue, workout.recoveryUnit);
  const pacePart = workout.targetPaceSecPerKm
    ? ` @ ${formatPace(workout.targetPaceSecPerKm)}/km`
    : '';
  const summary = `${workout.rounds}×${workLabel}${pacePart} · ${recLabel} recovery`;

  const mappedType =
    workout.category === 'tempo'
      ? 'tempo'
      : workout.category === 'run_walk'
      ? 'easy'
      : 'intervals';

  return {
    day,
    type: mappedType,
    title: workout.title.slice(0, 60),
    details: `${preview.estimatedMinutes} min · ${summary}`.slice(0, 140),
    workoutFormat:
      workout.category === 'run_walk'
        ? 'run_walk'
        : workout.workUnit === 'meters'
        ? 'distance_intervals'
        : 'time_rounds',
    roundsSummary: summary.slice(0, 140),
    durationMin: preview.estimatedMinutes,
    distanceKm: preview.estimatedDistanceKm,
    warmup: workout.warmupMin > 0 ? `${workout.warmupMin} min easy warm-up` : null,
    mainSet: `${summary}${workout.notes ? `. ${workout.notes}` : ''}`.slice(0, 320),
    cooldown: workout.cooldownMin > 0 ? `${workout.cooldownMin} min easy cool-down & stretch` : null,
    effortGuidance: preview.recoveryNote.slice(0, 140),
    status: 'upcoming',
    completedAtIso: null,
    completedDateKey: null,
  };
}

export function loadLocalCustomWorkouts(uid: string | null | undefined): CustomWorkout[] {
  const scope = getScope(uid);
  try {
    const raw = localStorage.getItem(`${WORKOUTS_KEY_PREFIX}${scope}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((w): w is CustomWorkout => Boolean(w) && typeof w === 'object' && typeof (w as CustomWorkout).id === 'string')
      .slice(0, MAX_CUSTOM_WORKOUTS);
  } catch {
    return [];
  }
}

export function saveLocalCustomWorkouts(
  uid: string | null | undefined,
  workouts: CustomWorkout[]
): CustomWorkout[] {
  const scope = getScope(uid);
  const trimmed = [...workouts]
    .sort((a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime())
    .slice(0, MAX_CUSTOM_WORKOUTS);
  try {
    localStorage.setItem(`${WORKOUTS_KEY_PREFIX}${scope}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors
  }
  return trimmed;
}
