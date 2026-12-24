import type {
  CoachPlanSession,
  CoachSessionStatus,
  CoachTrainingPlan,
  CoachWorkoutKind,
} from '../types/coach';
import type {
  ScheduleDayPlan,
  ScheduledWorkoutType,
  WeekDayKey,
  WeeklySchedule,
} from '../types/run';
import {
  coachPlanToWeeklySchedule,
  loadCoachPlans,
  saveCoachPlans,
} from './coachStorage';
import { addDaysToDateKey, getLocalDateKey, getMondayWeekKey } from './gamification';
import {
  clearWeeklyScheduleForScope,
  getLegacyWeeklyScheduleRaw,
  isLegacyScheduleMigrated,
  isPlaceholderWeeklySchedule,
  loadWeeklyScheduleForScope,
  markLegacyScheduleMigrated,
  sanitizeWeeklySchedule,
  saveWeeklyScheduleForScope,
  WEEK_DAYS,
} from './weeklySchedule';

export const PROFILE_CUSTOM_PLAN_ID = 'profile_weekly_schedule';
export const WEEK_4_PRESET_PLAN_ID = 'preset_week_4';
export const MAX_PLAN_TOMBSTONES = 40;

const PLAN_TOMBSTONE_KEY_PREFIX = 'exactrun_coach_plan_tombstones_v1_';
const VALID_TOMBSTONE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const UNSAFE_TOMBSTONE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type PlanTombstoneMap = Record<string, string>;

export type PlanOrigin = 'ai_coach' | 'profile' | 'preset';

export interface UnifiedScheduleState {
  plans: CoachTrainingPlan[];
  activePlanId: string | null;
  activeWeekNumber: number;
  activeSchedule: WeeklySchedule | null;
}

function getTombstoneScopeKey(uid: string | null | undefined): string {
  return typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid) ? uid : 'guest';
}

function parseIsoMs(iso: string | null | undefined): number {
  if (typeof iso !== 'string' || iso.length < 10 || iso.length > 40) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function isSafeTombstonePlanId(id: string): boolean {
  return VALID_TOMBSTONE_ID_REGEX.test(id) && !UNSAFE_TOMBSTONE_KEYS.has(id);
}

/**
 * Validates and caps a plan deletion tombstone map (newest MAX_PLAN_TOMBSTONES entries kept).
 */
export function sanitizePlanTombstones(raw: unknown): PlanTombstoneMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const entries: Array<[string, string, number]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isSafeTombstonePlanId(key)) continue;
    const ms = parseIsoMs(typeof value === 'string' ? value : null);
    if (!ms) continue;
    entries.push([key, new Date(ms).toISOString(), ms]);
  }
  entries.sort((a, b) => b[2] - a[2]);
  const bounded: PlanTombstoneMap = {};
  for (const [id, iso] of entries.slice(0, MAX_PLAN_TOMBSTONES)) {
    bounded[id] = iso;
  }
  return bounded;
}

export function loadPlanTombstones(uid: string | null | undefined): PlanTombstoneMap {
  try {
    const raw = localStorage.getItem(`${PLAN_TOMBSTONE_KEY_PREFIX}${getTombstoneScopeKey(uid)}`);
    if (!raw) return {};
    return sanitizePlanTombstones(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function savePlanTombstones(
  uid: string | null | undefined,
  tombstones: PlanTombstoneMap
): PlanTombstoneMap {
  const clean = sanitizePlanTombstones(tombstones);
  try {
    localStorage.setItem(
      `${PLAN_TOMBSTONE_KEY_PREFIX}${getTombstoneScopeKey(uid)}`,
      JSON.stringify(clean)
    );
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

/**
 * Merges local and cloud tombstone maps keeping the newest deletion timestamp per plan ID.
 */
export function mergePlanTombstones(
  local: PlanTombstoneMap,
  cloud: PlanTombstoneMap
): PlanTombstoneMap {
  const combined: PlanTombstoneMap = { ...sanitizePlanTombstones(cloud) };
  for (const [planId, iso] of Object.entries(sanitizePlanTombstones(local))) {
    const prevMs = parseIsoMs(combined[planId]);
    const nextMs = parseIsoMs(iso);
    if (nextMs >= prevMs) {
      combined[planId] = iso;
    }
  }
  return sanitizePlanTombstones(combined);
}

export function recordPlanDeletionTombstone(
  tombstones: PlanTombstoneMap,
  planId: string,
  nowIso: string = new Date().toISOString()
): PlanTombstoneMap {
  if (!isSafeTombstonePlanId(planId)) return sanitizePlanTombstones(tombstones);
  const existingMs = parseIsoMs(tombstones[planId]);
  const nowMs = parseIsoMs(nowIso) || Date.now();
  const nextIso = new Date(Math.max(nowMs, existingMs + 1)).toISOString();
  return sanitizePlanTombstones({
    ...tombstones,
    [planId]: nextIso,
  });
}

export function shouldSyncTombstonesToCloud(
  merged: PlanTombstoneMap,
  cloud: PlanTombstoneMap
): boolean {
  const cleanMerged = sanitizePlanTombstones(merged);
  const cleanCloud = sanitizePlanTombstones(cloud);
  for (const [planId, iso] of Object.entries(cleanMerged)) {
    const cloudMs = parseIsoMs(cleanCloud[planId]);
    const mergedMs = parseIsoMs(iso);
    if (!cloudMs || mergedMs > cloudMs) {
      return true;
    }
  }
  return false;
}

/**
 * Ensures an explicit re-creation / save of a plan ID that previously had a tombstone
 * produces an updatedAtIso strictly newer than the tombstone timestamp.
 */
export function bumpTimestampAfterTombstone(
  nowIso: string,
  tombstones: PlanTombstoneMap,
  planId: string
): string {
  const nowMs = parseIsoMs(nowIso) || Date.now();
  const deletedMs = parseIsoMs(tombstones[planId]);
  if (!deletedMs || nowMs > deletedMs) {
    return new Date(nowMs).toISOString();
  }
  return new Date(deletedMs + 1000).toISOString();
}

export function isPlanDeletedByTombstone(
  plan: Pick<CoachTrainingPlan, 'id' | 'updatedAtIso'>,
  tombstones: PlanTombstoneMap
): boolean {
  if (!plan || !isSafeTombstonePlanId(plan.id)) return false;
  const deletedIso = tombstones[plan.id];
  if (!deletedIso) return false;
  const deletedMs = parseIsoMs(deletedIso);
  if (!deletedMs) return false;
  const updatedMs = parseIsoMs(plan.updatedAtIso);
  return deletedMs >= updatedMs;
}

export function filterPlansByTombstones(
  plans: CoachTrainingPlan[],
  tombstones: PlanTombstoneMap
): CoachTrainingPlan[] {
  return plans.filter((plan) => !isPlanDeletedByTombstone(plan, tombstones));
}

export function getCandidatePlanIdForSchedule(
  schedule: WeeklySchedule | null | undefined
): string | null {
  if (!schedule) return null;
  if (schedule.sourcePlanId && isSafeTombstonePlanId(schedule.sourcePlanId)) {
    return schedule.sourcePlanId;
  }
  if (schedule.presetName === 'Week 4 Preset') {
    return WEEK_4_PRESET_PLAN_ID;
  }
  return PROFILE_CUSTOM_PLAN_ID;
}

export function isScheduleDeletedByTombstone(
  schedule: WeeklySchedule | null | undefined,
  tombstones: PlanTombstoneMap
): boolean {
  if (!schedule) return false;
  const candidateId = getCandidatePlanIdForSchedule(schedule);
  if (!candidateId) return false;
  const deletedIso = tombstones[candidateId];
  if (!deletedIso) return false;
  const deletedMs = parseIsoMs(deletedIso);
  if (!deletedMs) return false;
  const schedMs = parseIsoMs(schedule.updatedAtIso);
  return deletedMs >= schedMs;
}

export interface LocalWeekDayEntry {
  dayKey: WeekDayKey;
  dateKey: string;
  dayNumber: number;
  shortLabel: string;
  fullLabel: string;
  monthShort: string;
  isToday: boolean;
}

export function getPlanOrigin(plan: Pick<CoachTrainingPlan, 'id'>): PlanOrigin {
  if (plan.id === WEEK_4_PRESET_PLAN_ID) return 'preset';
  if (plan.id === PROFILE_CUSTOM_PLAN_ID) return 'profile';
  return 'ai_coach';
}

export function getPlanOriginLabel(plan: Pick<CoachTrainingPlan, 'id'>): string {
  const origin = getPlanOrigin(plan);
  if (origin === 'preset') return 'Preset Schedule';
  if (origin === 'profile') return 'Custom Schedule';
  return 'AI Coach Plan';
}

function mapScheduleTypeToCoachKind(type: ScheduledWorkoutType): CoachWorkoutKind {
  if (type === 'intervals') return 'intervals';
  if (type === 'tempo') return 'tempo';
  if (type === 'long') return 'long';
  if (type === 'recovery') return 'recovery';
  if (type === 'assessment') return 'assessment';
  if (type === 'rest') return 'rest';
  return 'easy';
}

export function parseScheduleDistanceKm(day: ScheduleDayPlan): number | null {
  if (day.type === 'rest') return null;
  if (
    typeof day.distanceKm === 'number' &&
    Number.isFinite(day.distanceKm) &&
    day.distanceKm > 0
  ) {
    return Number(day.distanceKm.toFixed(2));
  }
  const text = `${day.details || ''} ${day.title || ''}`;
  const rangeMatch = text.match(/(\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)\s*km/i);
  if (rangeMatch) {
    const hi = parseFloat(rangeMatch[2]);
    if (Number.isFinite(hi) && hi > 0 && hi <= 100) return Number(hi.toFixed(2));
  }
  const singleMatch = text.match(/(\d+(?:\.\d+)?)\s*km/i);
  if (singleMatch) {
    const val = parseFloat(singleMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 100) return Number(val.toFixed(2));
  }
  return null;
}

export function parseScheduleDurationMin(day: ScheduleDayPlan): number | null {
  if (day.type === 'rest') return null;
  if (
    typeof day.durationMin === 'number' &&
    Number.isFinite(day.durationMin) &&
    day.durationMin > 0
  ) {
    return Math.round(day.durationMin);
  }
  const text = `${day.details || ''} ${day.title || ''}`;
  const match = text.match(/(\d{1,3})\s*(?:min|mins|minutes)\b/i);
  if (match) {
    const val = parseInt(match[1], 10);
    if (Number.isFinite(val) && val > 0 && val <= 240) return val;
  }
  return null;
}

function normalizeDurationForPlanSession(day: ScheduleDayPlan): number {
  if (day.type === 'rest') return 0;
  const parsed = parseScheduleDurationMin(day);
  if (parsed !== null && parsed >= 5) return Math.min(240, parsed);
  if (day.type === 'long') return 45;
  if (day.type === 'recovery') return 25;
  if (day.type === 'intervals' || day.type === 'tempo' || day.type === 'assessment') {
    return 35;
  }
  return 30;
}

function buildPlanSessionFromScheduleDay(
  planId: string,
  weekNumber: number,
  day: ScheduleDayPlan,
  existing?: CoachPlanSession
): CoachPlanSession {
  const isRest = day.type === 'rest';
  const durationMin = normalizeDurationForPlanSession(day);
  const distanceKm = isRest
    ? null
    : day.distanceKm !== undefined
      ? day.distanceKm
      : parseScheduleDistanceKm(day);
  const detailsText = (day.details || '').trim();
  const effortGuidance = isRest
    ? (detailsText || 'Recovery, hydration, and light mobility').slice(0, 140)
    : (day.effortGuidance?.trim() || detailsText || 'Comfortable steady effort').slice(0, 140);

  return {
    id: existing?.id || day.sourceSessionId || `${planId}_w${weekNumber}_${day.day}`,
    weekNumber,
    day: day.day,
    title: (day.title || (isRest ? 'Rest Day' : 'Running Workout')).trim().slice(0, 80),
    workoutType:
      existing &&
      existing.workoutType === 'speed' &&
      day.type === 'intervals'
        ? 'speed'
        : mapScheduleTypeToCoachKind(day.type),
    workoutFormat:
      day.workoutFormat && day.workoutFormat.trim()
        ? (day.workoutFormat as CoachPlanSession['workoutFormat'])
        : existing?.workoutFormat ?? (isRest ? 'rest' : undefined),
    roundsSummary:
      day.roundsSummary !== undefined
        ? day.roundsSummary
        : existing?.roundsSummary ?? null,
    durationMin,
    distanceKm,
    effortGuidance,
    warmup: isRest
      ? ''
      : (day.warmup?.trim() || existing?.warmup || '5 min brisk walk & easy mobility').slice(0, 220),
    mainSet: isRest
      ? (detailsText || 'Rest and recover for your next session.').slice(0, 320)
      : (day.mainSet?.trim() || detailsText || existing?.mainSet || day.title.trim()).slice(0, 320),
    cooldown: isRest
      ? ''
      : (day.cooldown?.trim() || existing?.cooldown || '5 min easy walk & gentle stretching').slice(0, 220),
    status: day.status ?? existing?.status ?? 'upcoming',
    completedAtIso:
      day.completedAtIso !== undefined
        ? day.completedAtIso
        : existing?.completedAtIso ?? null,
    completedDateKey:
      day.completedDateKey !== undefined
        ? day.completedDateKey
        : existing?.completedDateKey ?? null,
    perceivedDifficulty:
      day.perceivedDifficulty !== undefined
        ? day.perceivedDifficulty
        : existing?.perceivedDifficulty ?? null,
    feedbackNote:
      day.feedbackNote !== undefined
        ? day.feedbackNote
        : existing?.feedbackNote ?? null,
  };
}

function getAvailableWeeks(plan: CoachTrainingPlan): number[] {
  const weeks = Array.from(new Set(plan.sessions.map((s) => s.weekNumber))).sort((a, b) => a - b);
  return weeks.length > 0 ? weeks : [1];
}

function clampActiveWeek(plan: CoachTrainingPlan, requestedWeek: number | null | undefined): number {
  const weeks = getAvailableWeeks(plan);
  if (typeof requestedWeek === 'number' && weeks.includes(requestedWeek)) {
    return requestedWeek;
  }
  return weeks[0];
}

function deduplicateAndSortPlans(plans: CoachTrainingPlan[]): CoachTrainingPlan[] {
  const byId = new Map<string, CoachTrainingPlan>();
  for (const plan of plans) {
    if (!plan || !plan.id || !Array.isArray(plan.sessions)) continue;
    const prev = byId.get(plan.id);
    if (!prev) {
      byId.set(plan.id, plan);
      continue;
    }
    const prevMs = new Date(prev.updatedAtIso).getTime() || 0;
    const nextMs = new Date(plan.updatedAtIso).getTime() || 0;
    if (nextMs >= prevMs) {
      byId.set(plan.id, plan);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime()
  );
}

function projectScheduleFromPlan(
  plan: CoachTrainingPlan,
  weekNumber: number,
  updatedAtIso?: string
): WeeklySchedule {
  const safeWeek = clampActiveWeek(plan, weekNumber);
  const projected = coachPlanToWeeklySchedule(plan, safeWeek);
  return sanitizeWeeklySchedule({
    ...projected,
    updatedAtIso: updatedAtIso || plan.updatedAtIso || new Date().toISOString(),
  });
}

export function convertWeeklyScheduleToPlan(
  schedule: WeeklySchedule,
  options?: {
    planId?: string;
    existingPlan?: CoachTrainingPlan | null;
    nowIso?: string;
  }
): CoachTrainingPlan {
  const clean = sanitizeWeeklySchedule(schedule);
  const isWeek4Preset =
    clean.presetName === 'Week 4 Preset' ||
    options?.planId === WEEK_4_PRESET_PLAN_ID ||
    clean.sourcePlanId === WEEK_4_PRESET_PLAN_ID;
  const planId =
    options?.planId ||
    clean.sourcePlanId ||
    (isWeek4Preset ? WEEK_4_PRESET_PLAN_ID : PROFILE_CUSTOM_PLAN_ID);
  const existing = options?.existingPlan ?? null;
  const updatedAtIso = options?.nowIso || clean.updatedAtIso || new Date().toISOString();
  const createdAtIso = existing?.createdAtIso || clean.updatedAtIso || updatedAtIso;

  const title = isWeek4Preset
    ? 'Week 4 Preset'
    : (clean.sourcePlanTitle || clean.presetName || existing?.title || 'Custom Weekly Schedule').slice(0, 100);

  const sessions = WEEK_DAYS.map((meta) => {
    const dayPlan = clean.days.find((d) => d.day === meta.key) || {
      day: meta.key,
      type: 'rest' as const,
      title: 'Rest Day',
      details: 'Recovery & light stretching',
    };
    const existingSession = existing?.sessions.find(
      (s) =>
        s.weekNumber === 1 &&
        ((dayPlan.sourceSessionId && s.id === dayPlan.sourceSessionId) || s.day === meta.key)
    );
    return buildPlanSessionFromScheduleDay(planId, 1, dayPlan, existingSession);
  });

  const activeDays = sessions
    .filter((s) => s.workoutType !== 'rest')
    .map((s) => s.day);
  const activeDurations = sessions
    .filter((s) => s.workoutType !== 'rest' && s.durationMin > 0)
    .map((s) => s.durationMin);
  const avgDuration =
    activeDurations.length > 0
      ? Math.round(activeDurations.reduce((sum, n) => sum + n, 0) / activeDurations.length)
      : 35;

  const summary = isWeek4Preset
    ? 'Mon/Fri rest with Week 4 intervals on Wednesday and a 2 km assessment on Saturday.'
    : existing?.summary || 'Custom 7-day running schedule created and managed in ExactRun.';

  return {
    id: planId,
    title,
    summary,
    period: 'weekly',
    experience: existing?.experience ?? 'beginner',
    goalDistance: existing?.goalDistance ?? (isWeek4Preset ? '2km' : 'general'),
    progressionNote:
      existing?.progressionNote || 'Syncs automatically between Home, Profile, and AI Coach.',
    safetyNote:
      existing?.safetyNote || 'Listen to your body and reduce effort if you feel unusual pain.',
    basedOnRecordedData: existing?.basedOnRecordedData ?? false,
    availableDays: activeDays.length > 0 ? activeDays : ['tue', 'thu', 'sat'],
    availableMinutesPerSession: Math.min(180, Math.max(15, avgDuration)),
    status: 'approved',
    createdAtIso,
    updatedAtIso,
    sessions,
  };
}

export function reconcileUnifiedSchedule(
  rawPlans: CoachTrainingPlan[],
  candidateSchedule: WeeklySchedule | null,
  options?: { nowIso?: string; tombstones?: PlanTombstoneMap }
): UnifiedScheduleState {
  const nowIso = options?.nowIso || new Date().toISOString();
  const tombstones = options?.tombstones
    ? sanitizePlanTombstones(options.tombstones)
    : {};
  let plans = deduplicateAndSortPlans(
    filterPlansByTombstones(
      rawPlans.filter((p) => p && p.status === 'approved'),
      tombstones
    )
  );

  const sanitizedCandidate =
    candidateSchedule && !isPlaceholderWeeklySchedule(candidateSchedule)
      ? sanitizeWeeklySchedule(candidateSchedule)
      : null;
  const realCandidate =
    sanitizedCandidate && !isScheduleDeletedByTombstone(sanitizedCandidate, tombstones)
      ? sanitizedCandidate
      : null;

  // No real plans and no real schedule → genuine empty state
  if (plans.length === 0 && !realCandidate) {
    return {
      plans: [],
      activePlanId: null,
      activeWeekNumber: 1,
      activeSchedule: null,
    };
  }

  // Real legacy/cloud schedule exists, but no plan doc yet → promote it safely into plans
  if (realCandidate && plans.length === 0) {
    const promoted = convertWeeklyScheduleToPlan(realCandidate, {
      planId: realCandidate.sourcePlanId || undefined,
      nowIso: realCandidate.updatedAtIso || nowIso,
    });
    plans = [promoted];
    return {
      plans,
      activePlanId: promoted.id,
      activeWeekNumber: clampActiveWeek(promoted, realCandidate.sourceWeekNumber ?? 1),
      activeSchedule: projectScheduleFromPlan(
        promoted,
        realCandidate.sourceWeekNumber ?? 1,
        promoted.updatedAtIso
      ),
    };
  }

  // If a real candidate schedule references a plan ID that isn't in plans yet, promote it safely
  // unless it looks stale without metadata.
  if (realCandidate) {
    const refPlanId = realCandidate.sourcePlanId || null;
    const matchedPlan = refPlanId ? plans.find((p) => p.id === refPlanId) : null;

    if (matchedPlan) {
      const targetWeek = clampActiveWeek(matchedPlan, realCandidate.sourceWeekNumber ?? 1);
      const schedMs = new Date(realCandidate.updatedAtIso).getTime() || 0;
      const planMs = new Date(matchedPlan.updatedAtIso).getTime() || 0;

      // If the candidate schedule is strictly newer than the plan document (e.g. edited from another device),
      // fold its day-level edits/completions back into the matching plan week without duplicating.
      if (schedMs > planMs) {
        const updatedPlan = mergeScheduleDaysIntoPlan(
          matchedPlan,
          realCandidate,
          targetWeek,
          realCandidate.updatedAtIso
        );
        plans = deduplicateAndSortPlans(
          plans.map((p) => (p.id === updatedPlan.id ? updatedPlan : p))
        );
        return {
          plans,
          activePlanId: updatedPlan.id,
          activeWeekNumber: targetWeek,
          activeSchedule: projectScheduleFromPlan(updatedPlan, targetWeek, updatedPlan.updatedAtIso),
        };
      }

      return {
        plans,
        activePlanId: matchedPlan.id,
        activeWeekNumber: targetWeek,
        activeSchedule: projectScheduleFromPlan(matchedPlan, targetWeek, matchedPlan.updatedAtIso),
      };
    }

    // Candidate schedule has no sourcePlanId matching an existing plan (e.g., custom Profile schedule)
    if (!refPlanId) {
      const schedMs = new Date(realCandidate.updatedAtIso).getTime() || 0;
      const newestPlan = plans[0];
      const newestPlanMs = new Date(newestPlan.updatedAtIso).getTime() || 0;
      const existingCustom =
        plans.find(
          (p) =>
            p.id === PROFILE_CUSTOM_PLAN_ID ||
            (realCandidate.presetName === 'Week 4 Preset' && p.id === WEEK_4_PRESET_PLAN_ID)
        ) ?? null;
      const promoted = convertWeeklyScheduleToPlan(realCandidate, {
        existingPlan: existingCustom,
        nowIso: realCandidate.updatedAtIso || nowIso,
      });
      plans = deduplicateAndSortPlans([
        promoted,
        ...plans.filter((p) => p.id !== promoted.id),
      ]);
      const chosenPlan = schedMs >= newestPlanMs ? promoted : newestPlan;
      return {
        plans,
        activePlanId: chosenPlan.id,
        activeWeekNumber: 1,
        activeSchedule: projectScheduleFromPlan(chosenPlan, 1, chosenPlan.updatedAtIso),
      };
    }
  }

  // Fallback: newest approved plan drives the single active schedule
  const primary = plans[0];
  return {
    plans,
    activePlanId: primary.id,
    activeWeekNumber: 1,
    activeSchedule: projectScheduleFromPlan(primary, 1, primary.updatedAtIso),
  };
}

function mergeScheduleDaysIntoPlan(
  plan: CoachTrainingPlan,
  schedule: WeeklySchedule,
  weekNumber: number,
  nowIso: string
): CoachTrainingPlan {
  const otherWeekSessions = plan.sessions.filter((s) => s.weekNumber !== weekNumber);
  const currentWeekSessions = plan.sessions.filter((s) => s.weekNumber === weekNumber);

  const nextWeekSessions: CoachPlanSession[] = WEEK_DAYS.map((meta) => {
    const editedDay = schedule.days.find((d) => d.day === meta.key);
    const existingSession = currentWeekSessions.find(
      (s) =>
        (editedDay?.sourceSessionId && s.id === editedDay.sourceSessionId) ||
        s.day === meta.key
    );
    if (!editedDay) {
      return (
        existingSession ?? {
          id: `${plan.id}_w${weekNumber}_${meta.key}`,
          weekNumber,
          day: meta.key,
          title: 'Rest Day',
          workoutType: 'rest',
          durationMin: 0,
          distanceKm: null,
          effortGuidance: 'Recovery & mobility',
          warmup: '',
          mainSet: 'Rest day.',
          cooldown: '',
          status: 'upcoming',
          completedAtIso: null,
          completedDateKey: null,
        }
      );
    }
    return buildPlanSessionFromScheduleDay(plan.id, weekNumber, editedDay, existingSession);
  });

  const allSessions = [...otherWeekSessions, ...nextWeekSessions].sort((a, b) => {
    if (a.weekNumber !== b.weekNumber) return a.weekNumber - b.weekNumber;
    const ai = WEEK_DAYS.findIndex((d) => d.key === a.day);
    const bi = WEEK_DAYS.findIndex((d) => d.key === b.day);
    return ai - bi;
  });

  const activeDays = Array.from(
    new Set(nextWeekSessions.filter((s) => s.workoutType !== 'rest').map((s) => s.day))
  );

  return {
    ...plan,
    availableDays: activeDays.length > 0 ? activeDays : plan.availableDays,
    sessions: allSessions,
    updatedAtIso: nowIso,
  };
}

export function loadUnifiedScheduleState(uid: string | null | undefined): {
  state: UnifiedScheduleState;
  migratedLegacy: boolean;
  migratedPlan: CoachTrainingPlan | null;
} {
  const existingPlans = loadCoachPlans(uid);
  const scopedSchedule = loadWeeklyScheduleForScope(uid);

  let migratedLegacy = false;
  let migratedPlan: CoachTrainingPlan | null = null;
  let candidateSchedule = scopedSchedule;
  let candidatePlans = existingPlans;

  // One-time safe legacy migration from unscoped exactrun_weekly_schedule_v1
  if (!isLegacyScheduleMigrated(uid)) {
    const legacy = getLegacyWeeklyScheduleRaw();
    if (legacy && !scopedSchedule) {
      candidateSchedule = legacy;
      migratedLegacy = true;
      if (!legacy.sourcePlanId || !existingPlans.some((p) => p.id === legacy.sourcePlanId)) {
        migratedPlan = convertWeeklyScheduleToPlan(legacy, {
          planId: legacy.sourcePlanId || undefined,
          nowIso: legacy.updatedAtIso,
        });
        candidatePlans = deduplicateAndSortPlans([migratedPlan, ...existingPlans]);
      }
    }
    markLegacyScheduleMigrated(uid);
  }

  const state = reconcileUnifiedSchedule(candidatePlans, candidateSchedule);
  if (migratedLegacy) {
    persistUnifiedScheduleState(uid, state);
  }
  return { state, migratedLegacy, migratedPlan };
}

export function persistUnifiedScheduleState(
  uid: string | null | undefined,
  state: UnifiedScheduleState
): UnifiedScheduleState {
  const savedPlans = saveCoachPlans(uid, state.plans);
  if (state.activeSchedule && !isPlaceholderWeeklySchedule(state.activeSchedule)) {
    const savedSchedule = saveWeeklyScheduleForScope(uid, state.activeSchedule);
    return {
      ...state,
      plans: savedPlans,
      activeSchedule: savedSchedule,
    };
  }
  clearWeeklyScheduleForScope(uid);
  return {
    ...state,
    plans: savedPlans,
    activeSchedule: null,
  };
}

/**
 * Save edits from Profile's Weekly Schedule editor (or Week 4 Preset).
 * - If editing the currently active plan in place, updates the exact same plan ID without duplicating.
 * - If saving a preset or creating from empty state, reuses stable deterministic plan IDs.
 */
export function applyProfileScheduleEdit(
  state: UnifiedScheduleState,
  draftSchedule: WeeklySchedule,
  nowIso: string = new Date().toISOString()
): {
  nextState: UnifiedScheduleState;
  changedPlan: CoachTrainingPlan;
} {
  const cleanDraft = sanitizeWeeklySchedule({
    ...draftSchedule,
    updatedAtIso: nowIso,
  });

  const isWeek4Preset = cleanDraft.presetName === 'Week 4 Preset';
  const targetPlanId = isWeek4Preset
    ? WEEK_4_PRESET_PLAN_ID
    : cleanDraft.sourcePlanId || state.activePlanId || PROFILE_CUSTOM_PLAN_ID;

  const existingPlan = state.plans.find((p) => p.id === targetPlanId) ?? null;

  let changedPlan: CoachTrainingPlan;
  let activeWeekNumber = 1;

  if (existingPlan && !isWeek4Preset && targetPlanId === existingPlan.id) {
    activeWeekNumber = clampActiveWeek(
      existingPlan,
      cleanDraft.sourceWeekNumber ?? state.activeWeekNumber
    );
    changedPlan = mergeScheduleDaysIntoPlan(existingPlan, cleanDraft, activeWeekNumber, nowIso);
    if (cleanDraft.sourcePlanTitle && cleanDraft.sourcePlanTitle.trim()) {
      changedPlan = {
        ...changedPlan,
        title: cleanDraft.sourcePlanTitle.trim().slice(0, 100),
      };
    }
  } else {
    changedPlan = convertWeeklyScheduleToPlan(cleanDraft, {
      planId: targetPlanId,
      existingPlan,
      nowIso,
    });
    activeWeekNumber = 1;
  }

  const plans = deduplicateAndSortPlans([
    changedPlan,
    ...state.plans.filter((p) => p.id !== changedPlan.id),
  ]);
  const activeSchedule = projectScheduleFromPlan(changedPlan, activeWeekNumber, nowIso);

  return {
    nextState: {
      plans,
      activePlanId: changedPlan.id,
      activeWeekNumber,
      activeSchedule,
    },
    changedPlan,
  };
}

/**
 * Approve an AI Coach draft plan and immediately make it the single active schedule
 * across AI Coach, Profile, and Home (zero duplicate plans or conflicting active schedules).
 */
export function approveAndActivateCoachPlan(
  state: UnifiedScheduleState,
  plan: CoachTrainingPlan,
  weekNumber = 1,
  nowIso: string = new Date().toISOString()
): {
  nextState: UnifiedScheduleState;
  approvedPlan: CoachTrainingPlan;
} {
  const approvedPlan: CoachTrainingPlan = {
    ...plan,
    status: 'approved',
    updatedAtIso: nowIso,
  };
  const safeWeek = clampActiveWeek(approvedPlan, weekNumber);
  const plans = deduplicateAndSortPlans([
    approvedPlan,
    ...state.plans.filter((p) => p.id !== approvedPlan.id),
  ]);
  const activeSchedule = projectScheduleFromPlan(approvedPlan, safeWeek, nowIso);

  return {
    nextState: {
      plans,
      activePlanId: approvedPlan.id,
      activeWeekNumber: safeWeek,
      activeSchedule,
    },
    approvedPlan,
  };
}

export function activatePlanWeek(
  state: UnifiedScheduleState,
  planId: string,
  weekNumber = 1,
  nowIso: string = new Date().toISOString()
): UnifiedScheduleState {
  const target = state.plans.find((p) => p.id === planId);
  if (!target) return state;
  const safeWeek = clampActiveWeek(target, weekNumber);
  const updatedPlan: CoachTrainingPlan = {
    ...target,
    updatedAtIso: nowIso,
  };
  const plans = deduplicateAndSortPlans([
    updatedPlan,
    ...state.plans.filter((p) => p.id !== updatedPlan.id),
  ]);
  return {
    plans,
    activePlanId: updatedPlan.id,
    activeWeekNumber: safeWeek,
    activeSchedule: projectScheduleFromPlan(updatedPlan, safeWeek, nowIso),
  };
}

export function updatePlanInUnifiedState(
  state: UnifiedScheduleState,
  updatedPlan: CoachTrainingPlan,
  nowIso: string = new Date().toISOString()
): {
  nextState: UnifiedScheduleState;
  savedPlan: CoachTrainingPlan;
} {
  const savedPlan: CoachTrainingPlan = {
    ...updatedPlan,
    updatedAtIso: updatedPlan.updatedAtIso || nowIso,
  };
  const exists = state.plans.some((p) => p.id === savedPlan.id);
  const plans = deduplicateAndSortPlans(
    exists
      ? state.plans.map((p) => (p.id === savedPlan.id ? savedPlan : p))
      : [savedPlan, ...state.plans]
  );

  const isActive = state.activePlanId === savedPlan.id;
  const activeWeekNumber = isActive
    ? clampActiveWeek(savedPlan, state.activeWeekNumber)
    : state.activeWeekNumber;
  const activeSchedule = isActive
    ? projectScheduleFromPlan(savedPlan, activeWeekNumber, savedPlan.updatedAtIso)
    : state.activeSchedule;

  return {
    nextState: {
      plans,
      activePlanId: isActive ? savedPlan.id : state.activePlanId,
      activeWeekNumber,
      activeSchedule,
    },
    savedPlan,
  };
}

export function deletePlanFromUnifiedState(
  state: UnifiedScheduleState,
  planId: string,
  nowIso: string = new Date().toISOString()
): {
  nextState: UnifiedScheduleState;
  deletedActivePlan: boolean;
  promotedPlan: CoachTrainingPlan | null;
} {
  const remaining = state.plans.filter((p) => p.id !== planId);
  const deletedActivePlan = state.activePlanId === planId;

  if (!deletedActivePlan) {
    return {
      nextState: {
        ...state,
        plans: remaining,
      },
      deletedActivePlan: false,
      promotedPlan: null,
    };
  }

  const nextActive = remaining.find((p) => p.status === 'approved') ?? null;
  if (!nextActive) {
    return {
      nextState: {
        plans: remaining,
        activePlanId: null,
        activeWeekNumber: 1,
        activeSchedule: null,
      },
      deletedActivePlan: true,
      promotedPlan: null,
    };
  }

  return {
    nextState: {
      plans: remaining,
      activePlanId: nextActive.id,
      activeWeekNumber: 1,
      activeSchedule: projectScheduleFromPlan(nextActive, 1, nowIso),
    },
    deletedActivePlan: true,
    promotedPlan: nextActive,
  };
}

export function setWorkoutCompletionInUnifiedState(
  state: UnifiedScheduleState,
  params: {
    planId?: string | null;
    weekNumber?: number | null;
    sessionId?: string | null;
    day: WeekDayKey;
    status: CoachSessionStatus;
    dateKey?: string;
    perceivedDifficulty?: number | null;
    feedbackNote?: string | null;
    nowIso?: string;
  }
): {
  nextState: UnifiedScheduleState;
  changedPlan: CoachTrainingPlan | null;
} {
  const targetPlanId = params.planId || state.activePlanId;
  if (!targetPlanId) return { nextState: state, changedPlan: null };
  const targetPlan = state.plans.find((p) => p.id === targetPlanId);
  if (!targetPlan) return { nextState: state, changedPlan: null };

  const nowIso = params.nowIso || new Date().toISOString();
  const targetWeek = clampActiveWeek(
    targetPlan,
    params.weekNumber ?? (targetPlan.id === state.activePlanId ? state.activeWeekNumber : 1)
  );
  const localDateKey = params.dateKey || getLocalDateKey(new Date(nowIso));

  let matchedAny = false;
  const updatedSessions = targetPlan.sessions.map((s) => {
    const matchesById = Boolean(params.sessionId && s.id === params.sessionId);
    const matchesByDay =
      !params.sessionId && s.weekNumber === targetWeek && s.day === params.day;
    if (!matchesById && !matchesByDay) return s;
    matchedAny = true;

    if (params.status === 'upcoming') {
      return {
        ...s,
        status: 'upcoming' as const,
        completedAtIso: null,
        completedDateKey: null,
        perceivedDifficulty: null,
        feedbackNote: null,
      };
    }

    return {
      ...s,
      status: params.status,
      completedAtIso: params.status === 'completed' ? nowIso : null,
      completedDateKey: localDateKey,
      perceivedDifficulty:
        params.perceivedDifficulty !== undefined
          ? params.perceivedDifficulty
          : s.perceivedDifficulty ?? null,
      feedbackNote:
        params.feedbackNote !== undefined ? params.feedbackNote : s.feedbackNote ?? null,
    };
  });

  if (!matchedAny) {
    return { nextState: state, changedPlan: null };
  }

  const changedPlan: CoachTrainingPlan = {
    ...targetPlan,
    sessions: updatedSessions,
    updatedAtIso: nowIso,
  };

  const { nextState, savedPlan } = updatePlanInUnifiedState(state, changedPlan, nowIso);
  return { nextState, changedPlan: savedPlan };
}

/**
 * Returns the local calendar week (Mon–Sun) containing `referenceDateKey`.
 */
export function buildLocalWeekDays(referenceDateKey: string): LocalWeekDayEntry[] {
  const safeTodayKey = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(referenceDateKey)
    ? referenceDateKey
    : getLocalDateKey();
  const mondayKey = getMondayWeekKey(safeTodayKey);

  return WEEK_DAYS.map((meta, idx) => {
    const dateKey = addDaysToDateKey(mondayKey, idx);
    const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
    const localMidday = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
    const monthShort = localMidday.toLocaleDateString(undefined, { month: 'short' });
    return {
      dayKey: meta.key,
      dateKey,
      dayNumber: d || 1,
      shortLabel: meta.shortLabel,
      fullLabel: meta.fullLabel,
      monthShort,
      isToday: dateKey === safeTodayKey,
    };
  });
}

/**
 * Local-date-aware workout status for Home display.
 * - For recurring weekly/preset/profile schedules, a completion recorded in a previous calendar week
 *   rolls over to 'upcoming' for the new local week while keeping historical completedAtIso intact.
 * - Within the same calendar week, completed/skipped statuses stay visible across all 7 day tabs.
 */
export function getEffectiveDayStatus(
  day: ScheduleDayPlan,
  targetDateKey: string,
  planPeriod: CoachTrainingPlan['period'] = 'weekly'
): CoachSessionStatus {
  const rawStatus = day.status ?? 'upcoming';
  if (rawStatus === 'upcoming') return 'upcoming';

  const completionDateKey =
    day.completedDateKey ||
    (day.completedAtIso ? getLocalDateKey(day.completedAtIso) : null);

  if (!completionDateKey) {
    return rawStatus;
  }

  if (planPeriod === 'monthly') {
    return rawStatus;
  }

  // Weekly / daily / custom schedules roll over cleanly when entering a new Mon–Sun local week
  return getMondayWeekKey(completionDateKey) === getMondayWeekKey(targetDateKey)
    ? rawStatus
    : 'upcoming';
}

export function getScheduleDayByKey(
  schedule: WeeklySchedule,
  dayKey: WeekDayKey
): ScheduleDayPlan {
  return (
    schedule.days.find((d) => d.day === dayKey) ??
    schedule.days[0]
  );
}

export function formatLocalDateHeading(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return dateKey;
  const localNoon = new Date(y, m - 1, d, 12, 0, 0);
  return localNoon.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function getDayKeyForLocalDateKey(dateKey: string): WeekDayKey {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return 'mon';
  const localNoon = new Date(y, m - 1, d, 12, 0, 0);
  const jsDay = localNoon.getDay();
  return WEEK_DAYS.find((wd) => wd.jsDay === jsDay)?.key ?? 'mon';
}
