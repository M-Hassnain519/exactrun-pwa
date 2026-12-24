import {
  ScheduleDayPlan,
  ScheduledWorkoutType,
  WeekDayKey,
  WeeklySchedule,
} from '../types/run';

const WEEKLY_SCHEDULE_STORAGE_KEY = 'exactrun_weekly_schedule_v1';
const WEEKLY_SCHEDULE_SCOPED_PREFIX = 'exactrun_weekly_schedule_v1_';
const WEEKLY_SCHEDULE_MIGRATED_PREFIX = 'exactrun_weekly_schedule_migrated_v1_';

function normalizeScheduleScope(uid: string | null | undefined): string {
  return typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid) ? uid : 'guest';
}

export const MAX_REST_DAYS_PER_WEEK = 2;

export const WEEK_DAYS: Array<{
  key: WeekDayKey;
  shortLabel: string;
  fullLabel: string;
  jsDay: number;
}> = [
  { key: 'mon', shortLabel: 'Mon', fullLabel: 'Monday', jsDay: 1 },
  { key: 'tue', shortLabel: 'Tue', fullLabel: 'Tuesday', jsDay: 2 },
  { key: 'wed', shortLabel: 'Wed', fullLabel: 'Wednesday', jsDay: 3 },
  { key: 'thu', shortLabel: 'Thu', fullLabel: 'Thursday', jsDay: 4 },
  { key: 'fri', shortLabel: 'Fri', fullLabel: 'Friday', jsDay: 5 },
  { key: 'sat', shortLabel: 'Sat', fullLabel: 'Saturday', jsDay: 6 },
  { key: 'sun', shortLabel: 'Sun', fullLabel: 'Sunday', jsDay: 0 },
];

export const WORKOUT_TYPE_OPTIONS: Array<{
  value: ScheduledWorkoutType;
  label: string;
}> = [
  { value: 'easy', label: 'Easy Run' },
  { value: 'intervals', label: 'Intervals' },
  { value: 'tempo', label: 'Tempo / Race' },
  { value: 'long', label: 'Long Run' },
  { value: 'recovery', label: 'Recovery' },
  { value: 'assessment', label: 'Assessment' },
  { value: 'rest', label: 'Rest Day' },
];

const VALID_WORKOUT_TYPES = new Set<ScheduledWorkoutType>([
  'easy',
  'intervals',
  'tempo',
  'long',
  'recovery',
  'assessment',
  'rest',
]);

export function createDefaultScheduleDays(): ScheduleDayPlan[] {
  return [
    {
      day: 'mon',
      type: 'rest',
      title: 'Rest Day',
      details: 'Recovery & light stretching',
    },
    {
      day: 'tue',
      type: 'easy',
      title: 'Easy Run',
      details: '3.0 km relaxed conversational pace',
    },
    {
      day: 'wed',
      type: 'tempo',
      title: 'Tempo Run',
      details: '3.0–4.0 km steady threshold effort',
    },
    {
      day: 'thu',
      type: 'easy',
      title: 'Easy Run',
      details: '2.5–3.0 km aerobic maintenance',
    },
    {
      day: 'fri',
      type: 'rest',
      title: 'Rest Day',
      details: 'Mobility & hydration',
    },
    {
      day: 'sat',
      type: 'easy',
      title: 'Moderate Run',
      details: '3.5–4.0 km steady pacing',
    },
    {
      day: 'sun',
      type: 'long',
      title: 'Long Run',
      details: '5.0 km comfortable endurance pace',
    },
  ];
}

export function createWeek4PresetDays(): ScheduleDayPlan[] {
  return [
    {
      day: 'mon',
      type: 'rest',
      title: 'Rest Day',
      details: 'Full recovery & mobility',
    },
    {
      day: 'tue',
      type: 'easy',
      title: 'Easy Aerobic Run',
      details: '3.0–4.0 km relaxed conversational pace',
    },
    {
      day: 'wed',
      type: 'intervals',
      title: 'Week 4 Intervals',
      details: '5×500m brisk efforts · 60s walk/jog rest',
    },
    {
      day: 'thu',
      type: 'easy',
      title: 'Easy Recovery Run',
      details: '2.5–3.5 km light cadence shakeout',
    },
    {
      day: 'fri',
      type: 'rest',
      title: 'Rest Day',
      details: 'Legs fresh for Week 4 assessment',
    },
    {
      day: 'sat',
      type: 'assessment',
      title: 'Week 4 Assessment',
      details: '2 km Benchmark time trial · even splits',
    },
    {
      day: 'sun',
      type: 'long',
      title: 'Endurance Long Run',
      details: '5.0–6.0 km comfortable steady effort',
    },
  ];
}

export function buildWeek4PresetSchedule(
  nowIso: string = new Date().toISOString()
): WeeklySchedule {
  return {
    days: createWeek4PresetDays(),
    updatedAtIso: nowIso,
    presetName: 'Week 4 Preset',
  };
}

export const DEFAULT_WEEKLY_SCHEDULE: WeeklySchedule = {
  days: createDefaultScheduleDays(),
  updatedAtIso: '2025-01-01T00:00:00.000Z',
  presetName: null,
};

export function countRestDays(days: ScheduleDayPlan[]): number {
  return days.filter((d) => d.type === 'rest').length;
}

export function getDayMeta(day: WeekDayKey) {
  return WEEK_DAYS.find((d) => d.key === day) ?? WEEK_DAYS[0];
}

export function getTodayWeekDayKey(date: Date = new Date()): WeekDayKey {
  const jsDay = date.getDay();
  const match = WEEK_DAYS.find((d) => d.jsDay === jsDay);
  return match ? match.key : 'mon';
}

export function getTodayScheduleDay(
  schedule: WeeklySchedule,
  date: Date = new Date()
): ScheduleDayPlan {
  const todayKey = getTodayWeekDayKey(date);
  return (
    schedule.days.find((d) => d.day === todayKey) ??
    DEFAULT_WEEKLY_SCHEDULE.days[0]
  );
}

export function getWorkoutTypeLabel(type: ScheduledWorkoutType): string {
  const match = WORKOUT_TYPE_OPTIONS.find((opt) => opt.value === type);
  return match ? match.label : 'Easy Run';
}

export function isPlanWeekAlreadyScheduled(
  schedule: WeeklySchedule,
  planId: string,
  weekNumber = 1
): boolean {
  if (!planId || !schedule) return false;
  if (
    schedule.sourcePlanId === planId &&
    (schedule.sourceWeekNumber ?? 1) === weekNumber
  ) {
    return true;
  }
  return schedule.days.some(
    (d) => d.sourcePlanId === planId && (d.weekNumber ?? 1) === weekNumber
  );
}

export function validateWeeklySchedule(
  days: ScheduleDayPlan[],
  options?: { allowExtraRestDays?: boolean }
): { valid: true } | { valid: false; error: string } {
  if (!Array.isArray(days) || days.length !== 7) {
    return { valid: false, error: 'Schedule must contain all 7 days (Mon–Sun).' };
  }

  const seen = new Set<WeekDayKey>();
  let restCount = 0;

  for (const item of days) {
    if (!WEEK_DAYS.some((d) => d.key === item.day) || seen.has(item.day)) {
      return { valid: false, error: 'Schedule must include each weekday once.' };
    }
    seen.add(item.day);

    if (!VALID_WORKOUT_TYPES.has(item.type)) {
      return { valid: false, error: 'Invalid workout type selected.' };
    }

    if (item.type === 'rest') {
      restCount += 1;
    }

    const title = (item.title || '').trim();
    if (title.length === 0) {
      return {
        valid: false,
        error: `Enter a workout title for ${getDayMeta(item.day).fullLabel}.`,
      };
    }
    if (title.length > 60) {
      return {
        valid: false,
        error: `Title for ${getDayMeta(item.day).fullLabel} must be 60 characters or fewer.`,
      };
    }
    if ((item.details || '').length > 140) {
      return {
        valid: false,
        error: `Details for ${getDayMeta(item.day).fullLabel} must be 140 characters or fewer.`,
      };
    }
  }

  if (!options?.allowExtraRestDays && restCount > MAX_REST_DAYS_PER_WEEK) {
    return {
      valid: false,
      error: `Maximum ${MAX_REST_DAYS_PER_WEEK} rest days per week are allowed.`,
    };
  }

  return { valid: true };
}

function cleanOptionalText(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

export function sanitizeWeeklySchedule(raw: unknown): WeeklySchedule {
  const defaults = createDefaultScheduleDays();
  if (!raw || typeof raw !== 'object') {
    return {
      days: defaults,
      updatedAtIso: DEFAULT_WEEKLY_SCHEDULE.updatedAtIso,
      presetName: null,
    };
  }

  const obj = raw as Partial<WeeklySchedule>;
  const rawDays: unknown[] = Array.isArray(obj.days) ? obj.days : [];
  const sourcePlanId = cleanOptionalText(obj.sourcePlanId, 64);
  const sourcePlanTitle = cleanOptionalText(obj.sourcePlanTitle, 100);
  const sourceWeekNumber =
    typeof obj.sourceWeekNumber === 'number' &&
    Number.isFinite(obj.sourceWeekNumber) &&
    obj.sourceWeekNumber >= 1 &&
    obj.sourceWeekNumber <= 12
      ? Math.round(obj.sourceWeekNumber)
      : null;

  const isAiSchedule =
    Boolean(sourcePlanId) ||
    rawDays.some(
      (entry) =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof (entry as Partial<ScheduleDayPlan>).sourcePlanId === 'string' &&
        Boolean((entry as Partial<ScheduleDayPlan>).sourcePlanId?.trim())
    );
  const maxAllowedRestDays = isAiSchedule ? 6 : MAX_REST_DAYS_PER_WEEK;
  let restCount = 0;

  const days: ScheduleDayPlan[] = WEEK_DAYS.map((meta, index) => {
    const found = rawDays.find(
      (entry): entry is Partial<ScheduleDayPlan> =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        (entry as Partial<ScheduleDayPlan>).day === meta.key
    );
    const fallback = defaults[index];
    const candidateType: ScheduledWorkoutType =
      found && typeof found.type === 'string' && VALID_WORKOUT_TYPES.has(found.type as ScheduledWorkoutType)
        ? (found.type as ScheduledWorkoutType)
        : fallback.type;

    let type = candidateType;
    if (type === 'rest') {
      if (restCount >= maxAllowedRestDays) {
        type = 'easy';
      } else {
        restCount += 1;
      }
    }

    const rawTitle =
      found && typeof found.title === 'string' && found.title.trim().length > 0
        ? found.title.trim().slice(0, 60)
        : type === 'rest'
          ? 'Rest Day'
          : fallback.title;
    const rawDetails =
      found && typeof found.details === 'string'
        ? found.details.trim().slice(0, 140)
        : fallback.details;

    const entry: ScheduleDayPlan = {
      day: meta.key,
      type,
      title: rawTitle,
      details: rawDetails,
    };

    if (found) {
      const workoutFormat = cleanOptionalText(found.workoutFormat, 40);
      const roundsSummary = cleanOptionalText(found.roundsSummary, 160);
      const warmup = cleanOptionalText(found.warmup, 220);
      const mainSet = cleanOptionalText(found.mainSet, 320);
      const cooldown = cleanOptionalText(found.cooldown, 220);
      const effortGuidance = cleanOptionalText(found.effortGuidance, 160);
      const dayPlanId = cleanOptionalText(found.sourcePlanId, 64);
      const daySessionId = cleanOptionalText(found.sourceSessionId, 80);
      const durationMin =
        typeof found.durationMin === 'number' && Number.isFinite(found.durationMin)
          ? Math.max(0, Math.min(240, Math.round(found.durationMin)))
          : null;
      const distanceKm =
        typeof found.distanceKm === 'number' &&
        Number.isFinite(found.distanceKm) &&
        found.distanceKm >= 0
          ? Number(Math.min(100, found.distanceKm).toFixed(2))
          : null;
      const weekNumber =
        typeof found.weekNumber === 'number' &&
        Number.isFinite(found.weekNumber) &&
        found.weekNumber >= 1 &&
        found.weekNumber <= 12
          ? Math.round(found.weekNumber)
          : null;

      if (workoutFormat) entry.workoutFormat = workoutFormat;
      if (roundsSummary) entry.roundsSummary = roundsSummary;
      if (durationMin !== null) entry.durationMin = durationMin;
      if (distanceKm !== null) entry.distanceKm = distanceKm;
      if (warmup) entry.warmup = warmup;
      if (mainSet) entry.mainSet = mainSet;
      if (cooldown) entry.cooldown = cooldown;
      if (effortGuidance) entry.effortGuidance = effortGuidance;
      if (dayPlanId) entry.sourcePlanId = dayPlanId;
      if (daySessionId) entry.sourceSessionId = daySessionId;
      if (weekNumber !== null) entry.weekNumber = weekNumber;

      if (
        found.status === 'upcoming' ||
        found.status === 'completed' ||
        found.status === 'skipped'
      ) {
        entry.status = found.status;
      }
      const completedAtIso = cleanOptionalText(found.completedAtIso, 40);
      if (completedAtIso && !Number.isNaN(new Date(completedAtIso).getTime())) {
        entry.completedAtIso = completedAtIso;
      }
      const completedDateKey = cleanOptionalText(found.completedDateKey, 10);
      if (completedDateKey && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(completedDateKey)) {
        entry.completedDateKey = completedDateKey;
      }
      if (
        typeof found.perceivedDifficulty === 'number' &&
        Number.isFinite(found.perceivedDifficulty) &&
        found.perceivedDifficulty >= 1 &&
        found.perceivedDifficulty <= 10
      ) {
        entry.perceivedDifficulty = Math.round(found.perceivedDifficulty);
      }
      const feedbackNote = cleanOptionalText(found.feedbackNote, 300);
      if (feedbackNote) entry.feedbackNote = feedbackNote;
    }

    return entry;
  });

  const updatedAtIso =
    typeof obj.updatedAtIso === 'string' &&
    obj.updatedAtIso.length >= 10 &&
    obj.updatedAtIso.length <= 40 &&
    !Number.isNaN(new Date(obj.updatedAtIso).getTime())
      ? obj.updatedAtIso
      : DEFAULT_WEEKLY_SCHEDULE.updatedAtIso;

  const presetName =
    typeof obj.presetName === 'string' && obj.presetName.trim().length > 0
      ? obj.presetName.trim().slice(0, 48)
      : null;

  const result: WeeklySchedule = { days, updatedAtIso, presetName };
  if (sourcePlanId) result.sourcePlanId = sourcePlanId;
  if (sourcePlanTitle) result.sourcePlanTitle = sourcePlanTitle;
  if (sourceWeekNumber !== null) result.sourceWeekNumber = sourceWeekNumber;
  return result;
}

export function isPlaceholderWeeklySchedule(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return true;
  const obj = raw as Partial<WeeklySchedule>;
  if (!Array.isArray(obj.days) || obj.days.length !== 7) return true;
  if (typeof obj.sourcePlanId === 'string' && obj.sourcePlanId.trim().length > 0) {
    return false;
  }
  if (typeof obj.presetName === 'string' && obj.presetName.trim().length > 0) {
    return false;
  }
  const hasCompletion = obj.days.some(
    (d) => d && (d.status === 'completed' || d.status === 'skipped' || Boolean(d.completedAtIso))
  );
  if (hasCompletion) return false;

  const hasPlanLink = obj.days.some(
    (d) => d && typeof d.sourcePlanId === 'string' && d.sourcePlanId.trim().length > 0
  );
  if (hasPlanLink) return false;

  const defaults = createDefaultScheduleDays();
  const matchesDefaultDays = defaults.every((def) => {
    const match = obj.days!.find((d) => d && d.day === def.day);
    if (!match) return false;
    return (
      match.type === def.type &&
      (match.title || '').trim() === def.title &&
      (match.details || '').trim() === def.details
    );
  });

  if (matchesDefaultDays) {
    return true;
  }

  return false;
}

export function getLegacyWeeklyScheduleRaw(): WeeklySchedule | null {
  try {
    const raw = localStorage.getItem(WEEKLY_SCHEDULE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    if (isPlaceholderWeeklySchedule(parsed)) return null;
    return sanitizeWeeklySchedule(parsed);
  } catch {
    return null;
  }
}

export function isLegacyScheduleMigrated(uid: string | null | undefined): boolean {
  const scope = normalizeScheduleScope(uid);
  try {
    return localStorage.getItem(`${WEEKLY_SCHEDULE_MIGRATED_PREFIX}${scope}`) === '1';
  } catch {
    return false;
  }
}

export function markLegacyScheduleMigrated(uid: string | null | undefined): void {
  const scope = normalizeScheduleScope(uid);
  try {
    localStorage.setItem(`${WEEKLY_SCHEDULE_MIGRATED_PREFIX}${scope}`, '1');
  } catch {
    // Ignore storage errors
  }
}

export function loadWeeklyScheduleForScope(
  uid: string | null | undefined
): WeeklySchedule | null {
  const scope = normalizeScheduleScope(uid);
  try {
    const raw = localStorage.getItem(`${WEEKLY_SCHEDULE_SCOPED_PREFIX}${scope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    if (isPlaceholderWeeklySchedule(parsed)) return null;
    return sanitizeWeeklySchedule(parsed);
  } catch {
    return null;
  }
}

export function saveWeeklyScheduleForScope(
  uid: string | null | undefined,
  schedule: WeeklySchedule
): WeeklySchedule {
  const scope = normalizeScheduleScope(uid);
  const sanitized = sanitizeWeeklySchedule({
    ...schedule,
    updatedAtIso: schedule.updatedAtIso || new Date().toISOString(),
  });
  try {
    localStorage.setItem(
      `${WEEKLY_SCHEDULE_SCOPED_PREFIX}${scope}`,
      JSON.stringify(sanitized)
    );
  } catch {
    // Ignore storage quota errors
  }
  return sanitized;
}

export function clearWeeklyScheduleForScope(uid: string | null | undefined): void {
  const scope = normalizeScheduleScope(uid);
  try {
    localStorage.removeItem(`${WEEKLY_SCHEDULE_SCOPED_PREFIX}${scope}`);
  } catch {
    // Ignore storage errors
  }
}

export function loadWeeklySchedule(): WeeklySchedule {
  try {
    const raw = localStorage.getItem(WEEKLY_SCHEDULE_STORAGE_KEY);
    if (!raw) {
      return {
        days: createDefaultScheduleDays(),
        updatedAtIso: DEFAULT_WEEKLY_SCHEDULE.updatedAtIso,
        presetName: null,
      };
    }
    return sanitizeWeeklySchedule(JSON.parse(raw));
  } catch {
    return {
      days: createDefaultScheduleDays(),
      updatedAtIso: DEFAULT_WEEKLY_SCHEDULE.updatedAtIso,
      presetName: null,
    };
  }
}

export function saveWeeklySchedule(schedule: WeeklySchedule): WeeklySchedule {
  const sanitized = sanitizeWeeklySchedule({
    ...schedule,
    updatedAtIso: schedule.updatedAtIso || new Date().toISOString(),
  });
  try {
    localStorage.setItem(WEEKLY_SCHEDULE_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
  return sanitized;
}
