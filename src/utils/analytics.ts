import type { RunRecord } from '../types/run';
import { addDaysToDateKey, getLocalDateKey, getMondayWeekKey } from './gamification';
import type { PersonalBestSummary } from './personalBests';

export type AnalyticsDatasetState = 'empty' | 'small' | 'rich';

export type PaceTrendDirection = 'improving' | 'steady' | 'slower' | 'insufficient_data';

export interface WeeklyDistanceBucket {
  weekKey: string;
  label: string;
  distanceKm: number;
  runsCount: number;
  durationSec: number;
  avgPaceSecPerKm: number | null;
  isCurrentWeek: boolean;
}

export interface MonthlyDistanceBucket {
  monthKey: string;
  label: string;
  distanceKm: number;
  runsCount: number;
  durationSec: number;
  avgPaceSecPerKm: number | null;
  isCurrentMonth: boolean;
}

export interface WeekComparison {
  currentWeek: WeeklyDistanceBucket;
  previousWeek: WeeklyDistanceBucket;
  distanceDeltaKm: number;
  distanceDeltaPct: number | null;
  runsDelta: number;
  durationDeltaSec: number;
  paceDeltaSecPerKm: number | null;
}

export interface PaceTrendPoint {
  runId: string;
  dateKey: string;
  label: string;
  title: string;
  paceSecPerKm: number;
  distanceKm: number;
}

export interface PaceTrendSummary {
  points: PaceTrendPoint[];
  direction: PaceTrendDirection;
  recentAvgPaceSecPerKm: number | null;
  earlierAvgPaceSecPerKm: number | null;
  deltaSecPerKm: number | null;
}

export interface SplitIndexStat {
  kmIndex: number;
  sampleCount: number;
  avgDurationSec: number;
  fastestDurationSec: number;
}

export interface SplitAnalysisSummary {
  totalFullSplits: number;
  runsWithSplits: number;
  fastestKmSec: number | null;
  slowestKmSec: number | null;
  avgFullKmPaceSec: number | null;
  paceSpreadSec: number | null;
  negativeSplitRuns: number;
  positiveSplitRuns: number;
  evenSplitRuns: number;
  byKmIndex: SplitIndexStat[];
}

export interface ConsistencyDayCell {
  dateKey: string;
  dayNumber: number;
  distanceKm: number;
  runsCount: number;
  intensity: 0 | 1 | 2 | 3 | 4;
  isFuture: boolean;
  isToday: boolean;
}

export interface ConsistencyCalendarSummary {
  days: ConsistencyDayCell[];
  weeks: ConsistencyDayCell[][];
  activeDaysLast84: number;
  activeDaysLast30: number;
  currentStreakDays: number;
  longestStreakDays: number;
}

export interface ProgressTimelinePoint {
  runId: string;
  dateKey: string;
  label: string;
  distanceKm: number;
  cumulativeDistanceKm: number;
  avgPaceSecPerKm: number | null;
}

export interface PerformanceAnalytics {
  datasetState: AnalyticsDatasetState;
  referenceDateKey: string;
  totals: {
    totalRuns: number;
    totalDistanceKm: number;
    totalDurationSec: number;
    longestRunKm: number;
    avgPaceSecPerKm: number | null;
    avgDistancePerRunKm: number | null;
  };
  paceTrend: PaceTrendSummary;
  weeklyDistances: WeeklyDistanceBucket[];
  monthlyDistances: MonthlyDistanceBucket[];
  weekComparison: WeekComparison;
  splitAnalysis: SplitAnalysisSummary;
  consistencyCalendar: ConsistencyCalendarSummary;
  progressTimeline: ProgressTimelinePoint[];
  personalBests: PersonalBestSummary;
}

export interface CoachTrendSummary {
  currentWeekDistanceKm: number;
  previousWeekDistanceKm: number;
  weekDeltaKm: number;
  paceTrendDirection: PaceTrendDirection;
  paceTrendDeltaSecPerKm: number | null;
  activeDaysLast30: number;
  fastestKmSplitSec: number | null;
}

const MIN_VALID_PACE_SEC = 90; // 1:30/km upper human sprint bound
const MAX_VALID_PACE_SEC = 2400; // 40:00/km slow walk floor
const MIN_DISTANCE_FOR_PACE_KM = 0.05;

function parseDateKeyLocal(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  return new Date(y || 2025, (m || 1) - 1, d || 1, 12, 0, 0);
}

function getLocalMonthKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y || 2025, (m || 1) - 1 + deltaMonths, 1, 12, 0, 0);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

function formatShortDayMonth(dateKey: string): string {
  const dt = parseDateKeyLocal(dateKey);
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatShortMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y || 2025, (m || 1) - 1, 1, 12, 0, 0);
  return dt.toLocaleDateString(undefined, { month: 'short' });
}

function getSafeRunDistanceKm(run: RunRecord): number {
  const raw = Number(run.distanceKm);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function getSafeRunDurationSec(run: RunRecord): number {
  const raw = Number(run.movingDurationSec ?? run.durationSec);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function getValidRunPace(run: RunRecord): number | null {
  const dist = getSafeRunDistanceKm(run);
  const dur = getSafeRunDurationSec(run);
  if (dist < MIN_DISTANCE_FOR_PACE_KM || dur <= 0) return null;

  const stored = Number(run.avgPaceSecPerKm);
  const pace =
    Number.isFinite(stored) && stored >= MIN_VALID_PACE_SEC && stored <= MAX_VALID_PACE_SEC
      ? stored
      : dur / dist;

  if (!Number.isFinite(pace) || pace < MIN_VALID_PACE_SEC || pace > MAX_VALID_PACE_SEC) {
    return null;
  }
  return Math.round(pace);
}

function getRunLocalDateKey(run: RunRecord): string | null {
  if (!run.dateIso) return null;
  const parsed = new Date(run.dateIso);
  if (Number.isNaN(parsed.getTime())) return null;
  return getLocalDateKey(parsed);
}

function computeIntensityLevel(distanceKm: number, maxDayDistKm: number): 0 | 1 | 2 | 3 | 4 {
  if (distanceKm <= 0) return 0;
  const ref = Math.max(maxDayDistKm, 4);
  const ratio = distanceKm / ref;
  if (ratio >= 0.75) return 4;
  if (ratio >= 0.45) return 3;
  if (ratio >= 0.2) return 2;
  return 1;
}

export function computePerformanceAnalytics(
  runs: RunRecord[],
  personalBests: PersonalBestSummary,
  options?: {
    referenceDateKey?: string;
    currentStreak?: number;
    longestStreak?: number;
  }
): PerformanceAnalytics {
  const referenceDateKey =
    options?.referenceDateKey && /^\d{4}-\d{2}-\d{2}$/.test(options.referenceDateKey)
      ? options.referenceDateKey
      : getLocalDateKey();

  const validRuns = runs.filter((r) => Boolean(r) && typeof r === 'object');
  const chronological = [...validRuns].sort((a, b) => {
    const aMs = new Date(a.dateIso).getTime() || 0;
    const bMs = new Date(b.dateIso).getTime() || 0;
    return aMs - bMs;
  });

  const datasetState: AnalyticsDatasetState =
    chronological.length === 0
      ? 'empty'
      : chronological.length < 4
      ? 'small'
      : 'rich';

  // --- Totals & Cumulative Progress Timeline ---
  let totalDistanceKm = 0;
  let totalDurationSec = 0;
  let longestRunKm = 0;
  let paceWeightedDist = 0;
  let paceWeightedDur = 0;
  const progressTimeline: ProgressTimelinePoint[] = [];

  const dayMap = new Map<string, { distanceKm: number; runsCount: number }>();
  const weekMap = new Map<string, { distanceKm: number; runsCount: number; durationSec: number }>();
  const monthMap = new Map<string, { distanceKm: number; runsCount: number; durationSec: number }>();

  const pacePoints: PaceTrendPoint[] = [];

  for (const run of chronological) {
    const dist = getSafeRunDistanceKm(run);
    const dur = getSafeRunDurationSec(run);
    const pace = getValidRunPace(run);
    const dateKey = getRunLocalDateKey(run);

    totalDistanceKm += dist;
    totalDurationSec += dur;
    if (dist > longestRunKm) longestRunKm = dist;
    if (dist >= MIN_DISTANCE_FOR_PACE_KM && dur > 0) {
      paceWeightedDist += dist;
      paceWeightedDur += dur;
    }

    if (dateKey) {
      const prevDay = dayMap.get(dateKey) ?? { distanceKm: 0, runsCount: 0 };
      dayMap.set(dateKey, {
        distanceKm: prevDay.distanceKm + dist,
        runsCount: prevDay.runsCount + 1,
      });

      const weekKey = getMondayWeekKey(dateKey);
      const prevWeek = weekMap.get(weekKey) ?? { distanceKm: 0, runsCount: 0, durationSec: 0 };
      weekMap.set(weekKey, {
        distanceKm: prevWeek.distanceKm + dist,
        runsCount: prevWeek.runsCount + 1,
        durationSec: prevWeek.durationSec + dur,
      });

      const monthKey = getLocalMonthKey(dateKey);
      const prevMonth = monthMap.get(monthKey) ?? { distanceKm: 0, runsCount: 0, durationSec: 0 };
      monthMap.set(monthKey, {
        distanceKm: prevMonth.distanceKm + dist,
        runsCount: prevMonth.runsCount + 1,
        durationSec: prevMonth.durationSec + dur,
      });

      progressTimeline.push({
        runId: run.id,
        dateKey,
        label: formatShortDayMonth(dateKey),
        distanceKm: Number(dist.toFixed(2)),
        cumulativeDistanceKm: Number(totalDistanceKm.toFixed(2)),
        avgPaceSecPerKm: pace,
      });

      if (pace !== null) {
        pacePoints.push({
          runId: run.id,
          dateKey,
          label: formatShortDayMonth(dateKey),
          title: run.title || 'Run',
          paceSecPerKm: pace,
          distanceKm: Number(dist.toFixed(2)),
        });
      }
    }
  }

  const avgPaceSecPerKm =
    paceWeightedDist >= MIN_DISTANCE_FOR_PACE_KM && paceWeightedDur > 0
      ? Math.round(paceWeightedDur / paceWeightedDist)
      : null;

  const avgDistancePerRunKm =
    chronological.length > 0
      ? Number((totalDistanceKm / chronological.length).toFixed(2))
      : null;

  // --- Pace Trend ---
  const recentPaceSlice = pacePoints.slice(-16);
  let direction: PaceTrendDirection = 'insufficient_data';
  let recentAvgPaceSecPerKm: number | null = null;
  let earlierAvgPaceSecPerKm: number | null = null;
  let deltaSecPerKm: number | null = null;

  if (recentPaceSlice.length >= 4) {
    const splitIdx = Math.floor(recentPaceSlice.length / 2);
    const earlier = recentPaceSlice.slice(0, splitIdx);
    const recent = recentPaceSlice.slice(splitIdx);
    const avgOf = (arr: PaceTrendPoint[]) =>
      Math.round(arr.reduce((sum, p) => sum + p.paceSecPerKm, 0) / arr.length);

    earlierAvgPaceSecPerKm = avgOf(earlier);
    recentAvgPaceSecPerKm = avgOf(recent);
    deltaSecPerKm = recentAvgPaceSecPerKm - earlierAvgPaceSecPerKm;

    if (deltaSecPerKm <= -5) {
      direction = 'improving';
    } else if (deltaSecPerKm >= 5) {
      direction = 'slower';
    } else {
      direction = 'steady';
    }
  }

  // --- Weekly Distances (last 8 local Mon–Sun weeks) ---
  const currentWeekKey = getMondayWeekKey(referenceDateKey);
  const weeklyDistances: WeeklyDistanceBucket[] = [];
  for (let i = 7; i >= 0; i--) {
    const weekKey = addDaysToDateKey(currentWeekKey, -i * 7);
    const entry = weekMap.get(weekKey) ?? { distanceKm: 0, runsCount: 0, durationSec: 0 };
    const bucketPace =
      entry.distanceKm >= MIN_DISTANCE_FOR_PACE_KM && entry.durationSec > 0
        ? Math.round(entry.durationSec / entry.distanceKm)
        : null;
    weeklyDistances.push({
      weekKey,
      label: formatShortDayMonth(weekKey),
      distanceKm: Number(entry.distanceKm.toFixed(2)),
      runsCount: entry.runsCount,
      durationSec: Math.round(entry.durationSec),
      avgPaceSecPerKm: bucketPace,
      isCurrentWeek: i === 0,
    });
  }

  const currentWeek = weeklyDistances[weeklyDistances.length - 1];
  const previousWeek = weeklyDistances[weeklyDistances.length - 2];
  const distanceDeltaKm = Number((currentWeek.distanceKm - previousWeek.distanceKm).toFixed(2));
  const distanceDeltaPct =
    previousWeek.distanceKm >= 0.05
      ? Math.round(((currentWeek.distanceKm - previousWeek.distanceKm) / previousWeek.distanceKm) * 100)
      : null;
  const paceDeltaSecPerKm =
    currentWeek.avgPaceSecPerKm !== null && previousWeek.avgPaceSecPerKm !== null
      ? currentWeek.avgPaceSecPerKm - previousWeek.avgPaceSecPerKm
      : null;

  const weekComparison: WeekComparison = {
    currentWeek,
    previousWeek,
    distanceDeltaKm,
    distanceDeltaPct,
    runsDelta: currentWeek.runsCount - previousWeek.runsCount,
    durationDeltaSec: currentWeek.durationSec - previousWeek.durationSec,
    paceDeltaSecPerKm,
  };

  // --- Monthly Distances (last 6 local YYYY-MM months) ---
  const currentMonthKey = getLocalMonthKey(referenceDateKey);
  const monthlyDistances: MonthlyDistanceBucket[] = [];
  for (let i = 5; i >= 0; i--) {
    const monthKey = shiftMonthKey(currentMonthKey, -i);
    const entry = monthMap.get(monthKey) ?? { distanceKm: 0, runsCount: 0, durationSec: 0 };
    const bucketPace =
      entry.distanceKm >= MIN_DISTANCE_FOR_PACE_KM && entry.durationSec > 0
        ? Math.round(entry.durationSec / entry.distanceKm)
        : null;
    monthlyDistances.push({
      monthKey,
      label: formatShortMonthLabel(monthKey),
      distanceKm: Number(entry.distanceKm.toFixed(2)),
      runsCount: entry.runsCount,
      durationSec: Math.round(entry.durationSec),
      avgPaceSecPerKm: bucketPace,
      isCurrentMonth: i === 0,
    });
  }

  // --- 1 km Split Analysis (real full non-partial splits only) ---
  let totalFullSplits = 0;
  let runsWithSplits = 0;
  let fastestKmSec: number | null = null;
  let slowestKmSec: number | null = null;
  let totalSplitSec = 0;
  let negativeSplitRuns = 0;
  let positiveSplitRuns = 0;
  let evenSplitRuns = 0;
  const byKmMap = new Map<number, number[]>();

  for (const run of chronological) {
    if (!Array.isArray(run.splits) || run.splits.length === 0) continue;
    const fullSplits = run.splits.filter(
      (s) =>
        s &&
        !s.isPartial &&
        Number.isFinite(s.splitDurationSec) &&
        s.splitDurationSec >= MIN_VALID_PACE_SEC &&
        s.splitDurationSec <= MAX_VALID_PACE_SEC
    );
    if (fullSplits.length === 0) continue;

    runsWithSplits += 1;
    for (const s of fullSplits) {
      const dur = Math.round(s.splitDurationSec);
      totalFullSplits += 1;
      totalSplitSec += dur;
      if (fastestKmSec === null || dur < fastestKmSec) fastestKmSec = dur;
      if (slowestKmSec === null || dur > slowestKmSec) slowestKmSec = dur;
      if (s.kmIndex >= 1 && s.kmIndex <= 10) {
        const list = byKmMap.get(s.kmIndex) ?? [];
        list.push(dur);
        byKmMap.set(s.kmIndex, list);
      }
    }

    if (fullSplits.length >= 2) {
      const mid = Math.floor(fullSplits.length / 2);
      const firstHalf = fullSplits.slice(0, mid);
      const secondHalf = fullSplits.slice(fullSplits.length - mid);
      const firstAvg =
        firstHalf.reduce((sum, s) => sum + s.splitDurationSec, 0) / firstHalf.length;
      const secondAvg =
        secondHalf.reduce((sum, s) => sum + s.splitDurationSec, 0) / secondHalf.length;
      const diff = secondAvg - firstAvg;
      if (diff <= -3) {
        negativeSplitRuns += 1;
      } else if (diff >= 3) {
        positiveSplitRuns += 1;
      } else {
        evenSplitRuns += 1;
      }
    }
  }

  const byKmIndex: SplitIndexStat[] = Array.from(byKmMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([kmIndex, durations]) => ({
      kmIndex,
      sampleCount: durations.length,
      avgDurationSec: Math.round(durations.reduce((sum, d) => sum + d, 0) / durations.length),
      fastestDurationSec: Math.min(...durations),
    }));

  const splitAnalysis: SplitAnalysisSummary = {
    totalFullSplits,
    runsWithSplits,
    fastestKmSec,
    slowestKmSec,
    avgFullKmPaceSec: totalFullSplits > 0 ? Math.round(totalSplitSec / totalFullSplits) : null,
    paceSpreadSec:
      fastestKmSec !== null && slowestKmSec !== null ? slowestKmSec - fastestKmSec : null,
    negativeSplitRuns,
    positiveSplitRuns,
    evenSplitRuns,
    byKmIndex,
  };

  // --- Running Consistency Calendar (12 local Mon–Sun weeks = 84 days) ---
  const calendarStartKey = addDaysToDateKey(currentWeekKey, -11 * 7);
  const rawCalendarDays: Array<{
    dateKey: string;
    dayNumber: number;
    distanceKm: number;
    runsCount: number;
    isFuture: boolean;
    isToday: boolean;
  }> = [];

  let maxDayDistKm = 0;
  let activeDaysLast84 = 0;
  let activeDaysLast30 = 0;
  const last30StartKey = addDaysToDateKey(referenceDateKey, -29);

  for (let i = 0; i < 84; i++) {
    const dateKey = addDaysToDateKey(calendarStartKey, i);
    const entry = dayMap.get(dateKey);
    const dist = entry ? Number(entry.distanceKm.toFixed(2)) : 0;
    const count = entry ? entry.runsCount : 0;
    const isFuture = dateKey > referenceDateKey;
    const isToday = dateKey === referenceDateKey;

    if (count > 0 && !isFuture) {
      activeDaysLast84 += 1;
      if (dateKey >= last30StartKey && dateKey <= referenceDateKey) {
        activeDaysLast30 += 1;
      }
      if (dist > maxDayDistKm) maxDayDistKm = dist;
    }

    const dayNumber = parseInt(dateKey.slice(8, 10), 10) || 1;
    rawCalendarDays.push({ dateKey, dayNumber, distanceKm: dist, runsCount: count, isFuture, isToday });
  }

  const calendarDays: ConsistencyDayCell[] = rawCalendarDays.map((cell) => ({
    ...cell,
    intensity: cell.isFuture ? 0 : computeIntensityLevel(cell.distanceKm, maxDayDistKm),
  }));

  const calendarWeeks: ConsistencyDayCell[][] = [];
  for (let w = 0; w < 12; w++) {
    calendarWeeks.push(calendarDays.slice(w * 7, w * 7 + 7));
  }

  const consistencyCalendar: ConsistencyCalendarSummary = {
    days: calendarDays,
    weeks: calendarWeeks,
    activeDaysLast84,
    activeDaysLast30,
    currentStreakDays: Math.max(0, Math.round(options?.currentStreak ?? 0)),
    longestStreakDays: Math.max(
      0,
      Math.round(options?.longestStreak ?? personalBests.longestStreakDays ?? 0)
    ),
  };

  return {
    datasetState,
    referenceDateKey,
    totals: {
      totalRuns: chronological.length,
      totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
      totalDurationSec: Math.round(totalDurationSec),
      longestRunKm: Number(longestRunKm.toFixed(2)),
      avgPaceSecPerKm,
      avgDistancePerRunKm,
    },
    paceTrend: {
      points: recentPaceSlice,
      direction,
      recentAvgPaceSecPerKm,
      earlierAvgPaceSecPerKm,
      deltaSecPerKm,
    },
    weeklyDistances,
    monthlyDistances,
    weekComparison,
    splitAnalysis,
    consistencyCalendar,
    progressTimeline: progressTimeline.slice(-24),
    personalBests,
  };
}

export function buildCoachTrendSummary(analytics: PerformanceAnalytics): CoachTrendSummary {
  return {
    currentWeekDistanceKm: analytics.weekComparison.currentWeek.distanceKm,
    previousWeekDistanceKm: analytics.weekComparison.previousWeek.distanceKm,
    weekDeltaKm: analytics.weekComparison.distanceDeltaKm,
    paceTrendDirection: analytics.paceTrend.direction,
    paceTrendDeltaSecPerKm: analytics.paceTrend.deltaSecPerKm,
    activeDaysLast30: analytics.consistencyCalendar.activeDaysLast30,
    fastestKmSplitSec: analytics.splitAnalysis.fastestKmSec,
  };
}
