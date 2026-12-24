import type {
  CoachMessage,
  CoachPlanSession,
  CoachRunContextSummary,
  CoachTrainingPlan,
  CoachWorkoutKind,
} from '../types/coach';
import type {
  GamificationState,
  RunnerProfile,
  RunRecord,
  ScheduleDayPlan,
  ScheduledWorkoutType,
  WeekDayKey,
  WeeklySchedule,
} from '../types/run';
import type { PersonalBestSummary } from './personalBests';
import type { CoachTrendSummary } from './analytics';
import { getDayKeyForLocalDateKey, getEffectiveDayStatus, getPlanOriginLabel } from './unifiedSchedule';
import {
  sanitizeWeeklySchedule,
  WEEK_DAYS,
} from './weeklySchedule';

export const COACH_INTRO_MESSAGE =
  "Hi! I'm ExactRun AI Coach — here for your running questions and personalised guidance on pacing, technique, intervals, recovery, and race prep using your recorded runs, personal bests, and active schedule. Whenever you want a structured multi-day training schedule, switch to Plan Builder. How can I help you run better today?";

const CHAT_KEY_PREFIX = 'exactrun_coach_chat_v1_';
const PLANS_KEY_PREFIX = 'exactrun_coach_plans_v1_';
const CONSENT_KEY_PREFIX = 'exactrun_coach_data_consent_v1_';

const MAX_STORED_MESSAGES = 60;
const MAX_STORED_PLANS = 12;

export function getCoachStorageScope(uid: string | null | undefined): string {
  const safe = typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid) ? uid : 'guest';
  return safe;
}

export function createIntroMessage(): CoachMessage {
  return {
    id: 'coach_intro_msg',
    role: 'assistant',
    text: COACH_INTRO_MESSAGE,
    createdAtIso: new Date().toISOString(),
    category: 'intro',
  };
}

export function loadCoachChatHistory(uid: string | null | undefined): CoachMessage[] {
  const scope = getCoachStorageScope(uid);
  try {
    const raw = localStorage.getItem(`${CHAT_KEY_PREFIX}${scope}`);
    if (!raw) return [createIntroMessage()];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createIntroMessage()];
    }
    const clean = parsed
      .filter(
        (m): m is CoachMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as CoachMessage).id === 'string' &&
          ((m as CoachMessage).role === 'user' || (m as CoachMessage).role === 'assistant') &&
          typeof (m as CoachMessage).text === 'string'
      )
      .slice(-MAX_STORED_MESSAGES);
    if (clean.length === 0) return [createIntroMessage()];
    // Refresh only an untouched single intro message so real user conversations are never modified.
    if (clean.length === 1 && clean[0].id === 'coach_intro_msg' && clean[0].category === 'intro') {
      return [{ ...clean[0], text: COACH_INTRO_MESSAGE }];
    }
    return clean;
  } catch {
    return [createIntroMessage()];
  }
}

export function saveCoachChatHistory(
  uid: string | null | undefined,
  messages: CoachMessage[]
): CoachMessage[] {
  const scope = getCoachStorageScope(uid);
  const trimmed = messages.slice(-MAX_STORED_MESSAGES);
  try {
    localStorage.setItem(`${CHAT_KEY_PREFIX}${scope}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
  return trimmed;
}

export function clearCoachChatHistory(uid: string | null | undefined): CoachMessage[] {
  const fresh = [createIntroMessage()];
  saveCoachChatHistory(uid, fresh);
  return fresh;
}

export function loadCoachDataConsent(uid: string | null | undefined): boolean {
  const scope = getCoachStorageScope(uid);
  try {
    const raw = localStorage.getItem(`${CONSENT_KEY_PREFIX}${scope}`);
    if (raw === null) return true; // Default enabled so authenticated users get personalized insights; toggleable anytime
    return raw === 'true';
  } catch {
    return true;
  }
}

export function saveCoachDataConsent(
  uid: string | null | undefined,
  allowed: boolean
): void {
  const scope = getCoachStorageScope(uid);
  try {
    localStorage.setItem(`${CONSENT_KEY_PREFIX}${scope}`, allowed ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function loadCoachPlans(uid: string | null | undefined): CoachTrainingPlan[] {
  const scope = getCoachStorageScope(uid);
  try {
    const raw = localStorage.getItem(`${PLANS_KEY_PREFIX}${scope}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p): p is CoachTrainingPlan =>
          Boolean(p) &&
          typeof p === 'object' &&
          typeof (p as CoachTrainingPlan).id === 'string' &&
          typeof (p as CoachTrainingPlan).title === 'string' &&
          Array.isArray((p as CoachTrainingPlan).sessions)
      )
      .slice(0, MAX_STORED_PLANS);
  } catch {
    return [];
  }
}

export function saveCoachPlans(
  uid: string | null | undefined,
  plans: CoachTrainingPlan[]
): CoachTrainingPlan[] {
  const scope = getCoachStorageScope(uid);
  const trimmed = [...plans]
    .sort((a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime())
    .slice(0, MAX_STORED_PLANS);
  try {
    localStorage.setItem(`${PLANS_KEY_PREFIX}${scope}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
  return trimmed;
}

export function buildCoachRunContext(
  runs: RunRecord[],
  profile: RunnerProfile,
  personalBests: PersonalBestSummary,
  gamification: GamificationState,
  trends?: CoachTrendSummary | null
): CoachRunContextSummary {
  const nowMs = Date.now();
  const ms7d = 7 * 24 * 60 * 60 * 1000;
  const ms30d = 30 * 24 * 60 * 60 * 1000;

  let totalDistanceKm = 0;
  let totalDurationSec = 0;
  let longestRunKm = 0;
  let runsLast7Days = 0;
  let distanceLast7DaysKm = 0;
  let runsLast30Days = 0;
  let distanceLast30DaysKm = 0;

  const sortedRuns = [...runs].sort(
    (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
  );

  for (const r of sortedRuns) {
    const dist = Number.isFinite(r.distanceKm) ? Math.max(0, r.distanceKm) : 0;
    const dur = Math.max(0, Number(r.movingDurationSec ?? r.durationSec) || 0);
    totalDistanceKm += dist;
    totalDurationSec += dur;
    if (dist > longestRunKm) longestRunKm = dist;

    const runMs = new Date(r.dateIso).getTime();
    if (!Number.isNaN(runMs)) {
      const ageMs = nowMs - runMs;
      if (ageMs >= 0 && ageMs <= ms7d) {
        runsLast7Days += 1;
        distanceLast7DaysKm += dist;
      }
      if (ageMs >= 0 && ageMs <= ms30d) {
        runsLast30Days += 1;
        distanceLast30DaysKm += dist;
      }
    }
  }

  const avgPaceSecPerKm =
    totalDistanceKm >= 0.05 && totalDurationSec > 0
      ? Math.round(totalDurationSec / totalDistanceKm)
      : null;

  const recentRuns = sortedRuns.slice(0, 10).map((r) => ({
    dateIso: r.dateIso,
    title: String(r.title || 'Run').slice(0, 60),
    distanceKm: Number(Math.max(0, r.distanceKm || 0).toFixed(2)),
    durationSec: Math.round(Math.max(0, Number(r.movingDurationSec ?? r.durationSec) || 0)),
    avgPaceSecPerKm:
      typeof r.avgPaceSecPerKm === 'number' && Number.isFinite(r.avgPaceSecPerKm) && r.avgPaceSecPerKm > 0
        ? Math.round(r.avgPaceSecPerKm)
        : null,
    mode: r.goal?.mode ?? (r.targetKm ? 'distance' : 'free'),
    goalCompleted: Boolean(r.goalCompleted),
  }));

  return {
    dataSource: 'recorded_exactrun',
    totalRuns: runs.length,
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    totalDurationSec: Math.round(totalDurationSec),
    avgPaceSecPerKm,
    longestRunKm: runs.length > 0 ? Number(longestRunKm.toFixed(2)) : null,
    currentStreakDays: Math.max(0, Math.round(gamification.currentStreak)),
    maxStreakDays: Math.max(0, Math.round(gamification.maxStreak)),
    rankTier: gamification.rankTier,
    runsLast7Days,
    distanceLast7DaysKm: Number(distanceLast7DaysKm.toFixed(2)),
    runsLast30Days,
    distanceLast30DaysKm: Number(distanceLast30DaysKm.toFixed(2)),
    personalBests: {
      best1kmSec: personalBests.best1kmSec,
      best2kmSec: personalBests.best2kmSec,
      best5kmSec: personalBests.best5kmSec,
      longestRunKm: personalBests.longestRunKm,
    },
    profileMetrics: {
      age: profile.age,
      weightKg: profile.weightKg,
      heightCm: profile.heightCm,
      gender: profile.gender,
    },
    recentRuns,
    ...(trends ? { trends } : {}),
  };
}

export function buildActiveScheduleCoachSummary(
  schedule: WeeklySchedule | null,
  activePlan: CoachTrainingPlan | null,
  todayDateKey: string
): string | null {
  if (!schedule || !Array.isArray(schedule.days) || schedule.days.length === 0) {
    return null;
  }
  const dayKey = getDayKeyForLocalDateKey(todayDateKey);
  const todayDay = schedule.days.find((d) => d.day === dayKey) ?? null;
  const planTitle = (activePlan?.title || schedule.sourcePlanTitle || schedule.presetName || 'Weekly Schedule')
    .trim()
    .slice(0, 60);
  const originLabel = activePlan ? getPlanOriginLabel(activePlan) : 'Schedule';
  const weekNum = schedule.sourceWeekNumber ?? 1;

  if (!todayDay) {
    return `Plan: "${planTitle}" (${originLabel}, Week ${weekNum}).`.slice(0, 240);
  }

  const effectiveStatus = getEffectiveDayStatus(
    todayDay,
    todayDateKey,
    activePlan?.period ?? 'weekly'
  );
  const targetParts: string[] = [];
  if (todayDay.type !== 'rest') {
    if (typeof todayDay.durationMin === 'number' && todayDay.durationMin > 0) {
      targetParts.push(`${todayDay.durationMin}m`);
    }
    if (typeof todayDay.distanceKm === 'number' && todayDay.distanceKm > 0) {
      targetParts.push(`${todayDay.distanceKm.toFixed(1)}km`);
    }
  }
  const targetSuffix = targetParts.length > 0 ? ` (${targetParts.join(', ')})` : '';
  const statusSuffix =
    todayDay.type === 'rest'
      ? ''
      : effectiveStatus === 'completed'
      ? ' [completed]'
      : effectiveStatus === 'skipped'
      ? ' [skipped]'
      : ' [upcoming]';

  return `Plan: "${planTitle}" (${originLabel}, W${weekNum}). Today (${todayDay.day}): ${todayDay.title} [${todayDay.type}]${targetSuffix}${statusSuffix}.`.slice(
    0,
    240
  );
}

export function computeCoachPlanProgress(plan: CoachTrainingPlan): {
  totalSessions: number;
  activeSessions: number;
  completedCount: number;
  skippedCount: number;
  upcomingCount: number;
  progressPct: number;
} {
  const active = plan.sessions.filter((s) => s.workoutType !== 'rest');
  const pool = active.length > 0 ? active : plan.sessions;
  const completedCount = pool.filter((s) => s.status === 'completed').length;
  const skippedCount = pool.filter((s) => s.status === 'skipped').length;
  const upcomingCount = pool.filter((s) => s.status === 'upcoming').length;
  const progressPct =
    pool.length > 0 ? Math.round((completedCount / pool.length) * 100) : 0;

  return {
    totalSessions: plan.sessions.length,
    activeSessions: pool.length,
    completedCount,
    skippedCount,
    upcomingCount,
    progressPct,
  };
}

export function getUpcomingCoachSessions(
  plan: CoachTrainingPlan,
  limitCount = 4
): CoachPlanSession[] {
  return plan.sessions
    .filter((s) => s.status === 'upcoming' && s.workoutType !== 'rest')
    .slice(0, limitCount);
}

function mapCoachKindToScheduleType(kind: CoachWorkoutKind): ScheduledWorkoutType {
  if (kind === 'intervals' || kind === 'speed') return 'intervals';
  if (kind === 'tempo') return 'tempo';
  if (kind === 'long') return 'long';
  if (kind === 'recovery') return 'recovery';
  if (kind === 'assessment') return 'assessment';
  if (kind === 'rest') return 'rest';
  return 'easy';
}

export function detectLikelyLanguage(text: string): string {
  const sample = (text || '').trim();
  if (!sample) return 'en';
  // Devanagari (Hindi)
  if (/[\u0900-\u097F]/.test(sample)) return 'hi';
  // Arabic script: distinguish Urdu-specific letters from general Arabic
  if (/[\u0600-\u06FF]/.test(sample)) {
    if (/[ٹڈڑںےگپچژ]/.test(sample)) return 'ur';
    return 'ar';
  }
  // Common Roman Urdu tokens & colloquial phrasing
  const lower = sample.toLowerCase();
  const romanUrduHits = (
    lower.match(
      /\b(mera|meri|mere|mujhe|muje|main|mein|hai|hain|hun|hoon|nahi|nhi|karna|karni|karo|karen|kaise|kese|kitna|kitni|roz|rozana|hafta|hafte|bhaagna|bhagna|daurna|daur|chalna|aaram|aram|dard|saans|sans|phool|tang|tangon|ghutna|ghutne|shuru|thoda|zyada|ziada|behtar|acha|accha|theek|thik|chahiye|chahye|batao|banao|bana|do|plan|kya|aur|ya|phir|subah|shaam|paani|pani|bahut|bohat|bht|abhi|kal|aaj|sirf)\b/g
    ) || []
  ).length;
  const strongRomanUrdu =
    /\b(mera|meri|mujhe|muje|nahi|nhi|karna|kaise|kese|hafta|bhaagna|bhagna|daurna|aaram|saans|tangon|ghutne|chahiye|chahye|batao|banao|theek|accha|bohat|zyada|ziada|rozana|phool)\b/.test(
      lower
    );
  if (romanUrduHits >= 2 || strongRomanUrdu) return 'ur-Latn';
  return 'en';
}

export function buildCoachProgressionSummary(plans: CoachTrainingPlan[]): {
  totalPlannedSessions: number;
  completedSessions: number;
  skippedSessions: number;
  averageRpe: number | null;
  latestFeedbackNote: string | null;
  latestOutcome: 'upcoming' | 'completed' | 'skipped' | null;
} {
  let totalPlannedSessions = 0;
  let completedSessions = 0;
  let skippedSessions = 0;
  const rpes: number[] = [];
  let latestMs = 0;
  let latestFeedbackNote: string | null = null;
  let latestOutcome: 'upcoming' | 'completed' | 'skipped' | null = null;

  for (const plan of plans) {
    if (plan.status !== 'approved') continue;
    for (const s of plan.sessions) {
      if (s.workoutType === 'rest') continue;
      totalPlannedSessions += 1;
      if (s.status === 'completed') completedSessions += 1;
      if (s.status === 'skipped') skippedSessions += 1;
      if (
        typeof s.perceivedDifficulty === 'number' &&
        Number.isFinite(s.perceivedDifficulty) &&
        s.perceivedDifficulty >= 1 &&
        s.perceivedDifficulty <= 10
      ) {
        rpes.push(s.perceivedDifficulty);
      }
      if (s.status === 'completed' || s.status === 'skipped') {
        const ts = s.completedAtIso ? new Date(s.completedAtIso).getTime() : new Date(plan.updatedAtIso).getTime();
        if (ts >= latestMs) {
          latestMs = ts;
          latestOutcome = s.status;
          latestFeedbackNote = s.feedbackNote ? s.feedbackNote.slice(0, 200) : null;
        }
      }
    }
  }

  return {
    totalPlannedSessions,
    completedSessions,
    skippedSessions,
    averageRpe:
      rpes.length > 0
        ? Number((rpes.reduce((sum, val) => sum + val, 0) / rpes.length).toFixed(1))
        : null,
    latestFeedbackNote,
    latestOutcome,
  };
}

export function validateCoachPlanForSchedule(
  plan: CoachTrainingPlan,
  weekNumber = 1
): { valid: true; weekSessions: CoachPlanSession[] } | { valid: false; error: string } {
  if (!plan || !plan.id || !Array.isArray(plan.sessions) || plan.sessions.length === 0) {
    return { valid: false, error: 'This training plan has no workout sessions to add.' };
  }
  const weekSessions = plan.sessions.filter((s) => s.weekNumber === weekNumber);
  if (weekSessions.length === 0) {
    return { valid: false, error: `No sessions found for Week ${weekNumber} of this plan.` };
  }
  for (const s of weekSessions) {
    if (!s.title || !s.title.trim()) {
      return { valid: false, error: 'One or more workouts in this plan are missing a title.' };
    }
    if (!WEEK_DAYS.some((d) => d.key === s.day)) {
      return { valid: false, error: 'One or more workouts have an invalid weekday.' };
    }
  }
  return { valid: true, weekSessions };
}

export function coachPlanToWeeklySchedule(
  plan: CoachTrainingPlan,
  weekNumber = 1
): WeeklySchedule {
  const weekSessions = plan.sessions.filter((s) => s.weekNumber === weekNumber);
  const byDay = new Map<WeekDayKey, CoachPlanSession>();
  for (const s of weekSessions) {
    if (!byDay.has(s.day)) {
      byDay.set(s.day, s);
    }
  }

  const days: ScheduleDayPlan[] = WEEK_DAYS.map((meta) => {
    const matched = byDay.get(meta.key);
    if (!matched) {
      return {
        day: meta.key,
        type: 'rest',
        title: 'Rest Day',
        details: 'Recovery, hydration, and light mobility',
        workoutFormat: 'rest',
        durationMin: 0,
        distanceKm: null,
        warmup: null,
        mainSet: 'Take the day off from running to recover and absorb your training.',
        cooldown: null,
        effortGuidance: 'Easy daily movement only',
        sourcePlanId: plan.id,
        sourceSessionId: null,
        weekNumber,
      };
    }

    const mappedType = mapCoachKindToScheduleType(matched.workoutType);
    const distPart =
      mappedType !== 'rest' && matched.distanceKm !== null && matched.distanceKm > 0
        ? `${matched.distanceKm.toFixed(1)} km · `
        : '';
    const durPart = mappedType !== 'rest' && matched.durationMin > 0 ? `${matched.durationMin} min · ` : '';
    const primarySummary = matched.roundsSummary?.trim()
      ? `${matched.roundsSummary.trim()}`
      : matched.effortGuidance.trim();
    const details = `${durPart}${distPart}${primarySummary}`.replace(/\s*·\s*$/, '').slice(0, 140);

    return {
      day: meta.key,
      type: mappedType,
      title: matched.title.slice(0, 60),
      details: details || (mappedType === 'rest' ? 'Full recovery & mobility' : 'Follow workout details'),
      workoutFormat: matched.workoutFormat ?? matched.workoutType,
      roundsSummary: matched.roundsSummary ?? null,
      durationMin: mappedType === 'rest' ? 0 : matched.durationMin,
      distanceKm: mappedType === 'rest' ? null : matched.distanceKm,
      warmup: matched.warmup || null,
      mainSet: matched.mainSet || null,
      cooldown: matched.cooldown || null,
      effortGuidance: matched.effortGuidance || null,
      sourcePlanId: plan.id,
      sourceSessionId: matched.id,
      weekNumber,
      status: matched.status ?? 'upcoming',
      completedAtIso: matched.completedAtIso ?? null,
      completedDateKey: matched.completedDateKey ?? null,
      perceivedDifficulty: matched.perceivedDifficulty ?? null,
      feedbackNote: matched.feedbackNote ?? null,
    };
  });

  return sanitizeWeeklySchedule({
    days,
    updatedAtIso: new Date().toISOString(),
    presetName: `${plan.title.slice(0, 38)} (W${weekNumber})`.slice(0, 48),
    sourcePlanId: plan.id,
    sourcePlanTitle: plan.title.slice(0, 100),
    sourceWeekNumber: weekNumber,
  });
}
