import assert from 'node:assert/strict';
import type { GamificationState, RunnerProfile, RunRecord, WeeklySchedule } from '../src/types/run';
import type { CoachTrainingPlan } from '../src/types/coach';
import { buildCoachTrendSummary, computePerformanceAnalytics } from '../src/utils/analytics';
import { computePersonalBests } from '../src/utils/personalBests';
import { isValidAutoPauseResume } from '../src/utils/gpsLifecycle';
import {
  buildActiveScheduleCoachSummary,
  buildCoachRunContext,
  COACH_INTRO_MESSAGE,
} from '../src/utils/coachStorage';

function makeLocalIso(dateKey: string, hour = 7): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, hour, 0, 0).toISOString();
}

function makeRun(overrides: Partial<RunRecord> & { id: string; dateIso: string }): RunRecord {
  return {
    title: 'Morning Run',
    targetKm: null,
    distanceKm: 3,
    durationSec: 1080,
    movingDurationSec: 1080,
    avgPaceSecPerKm: 360,
    bestSplitPaceSecPerKm: null,
    splits: [],
    route: [],
    filterStats: {
      totalReadings: 100,
      acceptedPoints: 95,
      rejectedAccuracy: 2,
      rejectedMicroJump: 2,
      rejectedSpeedSpike: 1,
    },
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log('Running Phase 2 verification suite...');

// 1. Analytics — empty state
test('analytics empty state produces zero fabricated data', () => {
  const pbs = computePersonalBests([], 0).summary;
  const a = computePerformanceAnalytics([], pbs, { referenceDateKey: '2026-12-24' });
  assert.equal(a.datasetState, 'empty');
  assert.equal(a.totals.totalRuns, 0);
  assert.equal(a.totals.totalDistanceKm, 0);
  assert.equal(a.totals.avgPaceSecPerKm, null);
  assert.equal(a.paceTrend.direction, 'insufficient_data');
  assert.equal(a.weekComparison.distanceDeltaPct, null);
  assert.equal(a.splitAnalysis.totalFullSplits, 0);
  assert.equal(a.consistencyCalendar.days.length, 84);
  assert.equal(a.consistencyCalendar.weeks.length, 12);
  assert.equal(a.consistencyCalendar.activeDaysLast84, 0);
});

// 2. Analytics — small dataset (2 runs) & prev week = 0 pct guard
test('analytics small dataset guards pace trend and zero previous week percentage', () => {
  const runs: RunRecord[] = [
    makeRun({
      id: 'r1',
      dateIso: makeLocalIso('2026-12-22'),
      distanceKm: 2.0,
      durationSec: 720,
      movingDurationSec: 720,
      avgPaceSecPerKm: 360,
    }),
    makeRun({
      id: 'r2',
      dateIso: makeLocalIso('2026-12-24'),
      distanceKm: 3.0,
      durationSec: 1020,
      movingDurationSec: 1020,
      avgPaceSecPerKm: 340,
    }),
  ];
  const pbs = computePersonalBests(runs, 2).summary;
  const a = computePerformanceAnalytics(runs, pbs, { referenceDateKey: '2026-12-24', currentStreak: 2 });
  assert.equal(a.datasetState, 'small');
  assert.equal(a.totals.totalRuns, 2);
  assert.equal(a.totals.totalDistanceKm, 5);
  assert.equal(a.totals.totalDurationSec, 1740);
  assert.equal(a.totals.avgPaceSecPerKm, 348);
  assert.equal(a.paceTrend.direction, 'insufficient_data');
  assert.equal(a.weekComparison.currentWeek.distanceKm, 5);
  assert.equal(a.weekComparison.previousWeek.distanceKm, 0);
  assert.equal(a.weekComparison.distanceDeltaPct, null);
  assert.equal(a.consistencyCalendar.activeDaysLast30, 2);
});

// 3. Analytics — rich dataset (improving pace trend, week comparison, monthly buckets, splits)
test('analytics rich dataset computes trends, local buckets, and full-only 1km splits accurately', () => {
  const runs: RunRecord[] = [
    // Previous month
    makeRun({
      id: 'm1',
      dateIso: makeLocalIso('2026-11-20'),
      distanceKm: 4.0,
      durationSec: 1520,
      movingDurationSec: 1520,
      avgPaceSecPerKm: 380,
      splits: [
        { kmIndex: 1, splitDurationSec: 390, cumulativeDurationSec: 390, paceSecPerKm: 390 },
        { kmIndex: 2, splitDurationSec: 380, cumulativeDurationSec: 770, paceSecPerKm: 380 },
        { kmIndex: 3, splitDurationSec: 375, cumulativeDurationSec: 1145, paceSecPerKm: 375 },
        { kmIndex: 4, splitDurationSec: 375, cumulativeDurationSec: 1520, paceSecPerKm: 375 },
      ],
    }),
    // Previous week (Dec 14–20, 2026; Mon=Dec 14)
    makeRun({
      id: 'pw1',
      dateIso: makeLocalIso('2026-12-15'),
      distanceKm: 2.0,
      durationSec: 740,
      movingDurationSec: 740,
      avgPaceSecPerKm: 370,
      splits: [
        { kmIndex: 1, splitDurationSec: 365, cumulativeDurationSec: 365, paceSecPerKm: 365 },
        { kmIndex: 2, splitDurationSec: 375, cumulativeDurationSec: 740, paceSecPerKm: 375 },
      ],
    }),
    makeRun({
      id: 'pw2',
      dateIso: makeLocalIso('2026-12-18'),
      distanceKm: 2.5,
      durationSec: 875,
      movingDurationSec: 875,
      avgPaceSecPerKm: 350,
      splits: [
        { kmIndex: 1, splitDurationSec: 360, cumulativeDurationSec: 360, paceSecPerKm: 360 },
        { kmIndex: 2, splitDurationSec: 340, cumulativeDurationSec: 700, paceSecPerKm: 340 },
        // Partial split must be excluded from full 1 km stats
        {
          kmIndex: 3,
          splitDurationSec: 175,
          cumulativeDurationSec: 875,
          paceSecPerKm: 350,
          isPartial: true,
          partialDistanceKm: 0.5,
        },
      ],
    }),
    // Current week (Dec 21–27, 2026; Mon=Dec 21)
    makeRun({
      id: 'cw1',
      dateIso: makeLocalIso('2026-12-21'),
      distanceKm: 3.0,
      durationSec: 1020,
      movingDurationSec: 1020,
      avgPaceSecPerKm: 340,
      splits: [
        { kmIndex: 1, splitDurationSec: 350, cumulativeDurationSec: 350, paceSecPerKm: 350 },
        { kmIndex: 2, splitDurationSec: 340, cumulativeDurationSec: 690, paceSecPerKm: 340 },
        { kmIndex: 3, splitDurationSec: 330, cumulativeDurationSec: 1020, paceSecPerKm: 330 },
      ],
    }),
    makeRun({
      id: 'cw2',
      dateIso: makeLocalIso('2026-12-24'),
      distanceKm: 6.0,
      durationSec: 1980,
      movingDurationSec: 1980,
      avgPaceSecPerKm: 330,
      splits: [
        { kmIndex: 1, splitDurationSec: 330, cumulativeDurationSec: 330, paceSecPerKm: 330 },
        { kmIndex: 2, splitDurationSec: 330, cumulativeDurationSec: 660, paceSecPerKm: 330 },
        { kmIndex: 3, splitDurationSec: 330, cumulativeDurationSec: 990, paceSecPerKm: 330 },
        { kmIndex: 4, splitDurationSec: 330, cumulativeDurationSec: 1320, paceSecPerKm: 330 },
        { kmIndex: 5, splitDurationSec: 330, cumulativeDurationSec: 1650, paceSecPerKm: 330 },
        { kmIndex: 6, splitDurationSec: 330, cumulativeDurationSec: 1980, paceSecPerKm: 330 },
      ],
    }),
  ];

  const pbs = computePersonalBests(runs, 3).summary;
  const a = computePerformanceAnalytics(runs, pbs, { referenceDateKey: '2026-12-24', currentStreak: 3 });

  assert.equal(a.datasetState, 'rich');
  assert.equal(a.totals.totalDistanceKm, 17.5);
  assert.equal(a.weekComparison.currentWeek.distanceKm, 9);
  assert.equal(a.weekComparison.previousWeek.distanceKm, 4.5);
  assert.equal(a.weekComparison.distanceDeltaKm, 4.5);
  assert.equal(a.weekComparison.distanceDeltaPct, 100);
  assert.equal(a.paceTrend.direction, 'improving');
  assert.ok((a.paceTrend.deltaSecPerKm ?? 0) < 0);

  // Full splits count: 4 + 2 + 2 + 3 + 6 = 17 (partial 0.5km excluded)
  assert.equal(a.splitAnalysis.totalFullSplits, 17);
  assert.equal(a.splitAnalysis.fastestKmSec, 330);
  assert.equal(a.splitAnalysis.slowestKmSec, 390);
  assert.equal(a.splitAnalysis.paceSpreadSec, 60);
  assert.equal(a.splitAnalysis.negativeSplitRuns, 3); // m1, pw2, cw1
  assert.equal(a.splitAnalysis.positiveSplitRuns, 1); // pw1
  assert.equal(a.splitAnalysis.evenSplitRuns, 1); // cw2

  // Monthly buckets: Nov 2026 = 4km, Dec 2026 = 13.5km
  const nov = a.monthlyDistances.find((m) => m.monthKey === '2026-11');
  const dec = a.monthlyDistances.find((m) => m.monthKey === '2026-12');
  assert.equal(nov?.distanceKm, 4);
  assert.equal(dec?.distanceKm, 13.5);

  // Cumulative progress matches final total
  assert.equal(
    a.progressTimeline[a.progressTimeline.length - 1].cumulativeDistanceKm,
    17.5
  );

  // Coach trend summary contains real values
  const trend = buildCoachTrendSummary(a);
  assert.equal(trend.currentWeekDistanceKm, 9);
  assert.equal(trend.previousWeekDistanceKm, 4.5);
  assert.equal(trend.fastestKmSplitSec, 330);
  assert.equal(trend.paceTrendDirection, 'improving');
});

// 4. GPS Lifecycle — isValidAutoPauseResume
test('isValidAutoPauseResume blocks multipath teleport and Doppler-stationary jitter', () => {
  // Teleport: 150m in 1s -> 150 m/s
  assert.equal(
    isValidAutoPauseResume({ distFromAnchorM: 150, accuracyM: 5, dtAnchorSec: 1, dopplerSpeedMps: null }),
    false
  );
  // Doppler explicitly stationary on sub-20m drift hop
  assert.equal(
    isValidAutoPauseResume({ distFromAnchorM: 14, accuracyM: 6, dtAnchorSec: 5, dopplerSpeedMps: 0.1 }),
    false
  );
  // Poor accuracy
  assert.equal(
    isValidAutoPauseResume({ distFromAnchorM: 15, accuracyM: 18, dtAnchorSec: 5, dopplerSpeedMps: 2.8 }),
    false
  );
  // Too short hop
  assert.equal(
    isValidAutoPauseResume({ distFromAnchorM: 8, accuracyM: 5, dtAnchorSec: 3, dopplerSpeedMps: 2.5 }),
    false
  );
  // Valid running resume with Doppler
  assert.equal(
    isValidAutoPauseResume({ distFromAnchorM: 14, accuracyM: 6, dtAnchorSec: 4, dopplerSpeedMps: 3.2 }),
    true
  );
  // Valid walking resume without Doppler
  assert.equal(
    isValidAutoPauseResume({ distFromAnchorM: 12, accuracyM: 8, dtAnchorSec: 8, dopplerSpeedMps: null }),
    true
  );
});

// 5. AI Coach — welcome message, trend context, and active unified schedule summary
test('AI Coach intro clearly separates AI Coach from Plan Builder and passes real context', () => {
  assert.ok(COACH_INTRO_MESSAGE.includes('AI Coach'));
  assert.ok(COACH_INTRO_MESSAGE.includes('Plan Builder'));

  const profile: RunnerProfile = {
    weightKg: 70,
    heightCm: 175,
    age: 26,
    gender: 'male',
  };
  const gamification: GamificationState = {
    totalPoints: 120,
    weeklyPoints: 80,
    currentWeekKey: '2026-12-21',
    currentStreak: 3,
    maxStreak: 5,
    todayDateKey: '2026-12-24',
    todayRunPoints: 40,
    todayQualifiedStreak: true,
    todayAdsWatched: 0,
    todayAdPoints: 0,
    totalAdPoints: 0,
    leaderboardUnlocked: true,
    rankTier: 'Bronze 2',
    lastEvaluatedWeekKey: '2026-12-14',
    lastWeekOutcome: null,
    awardedRunIds: [],
    awardedAdIds: [],
    dailyLedger: {},
    weeklyPointsByWeek: {},
  };

  const pbs = computePersonalBests([], 5).summary;
  const trends = {
    currentWeekDistanceKm: 9,
    previousWeekDistanceKm: 4.5,
    weekDeltaKm: 4.5,
    paceTrendDirection: 'improving' as const,
    paceTrendDeltaSecPerKm: -12,
    activeDaysLast30: 8,
    fastestKmSplitSec: 330,
  };
  const ctx = buildCoachRunContext([], profile, pbs, gamification, trends);
  assert.deepEqual(ctx.trends, trends);

  const schedule: WeeklySchedule = {
    updatedAtIso: '2026-12-24T06:00:00.000Z',
    sourcePlanId: 'plan_5k',
    sourcePlanTitle: '5K Base Builder',
    sourceWeekNumber: 2,
    days: [
      {
        day: 'thu',
        type: 'intervals',
        title: '400m Repeats',
        details: '6 x 400m steady',
        durationMin: 35,
        distanceKm: 5,
        status: 'upcoming',
      },
    ],
  };
  const activePlan: CoachTrainingPlan = {
    id: 'plan_5k',
    title: '5K Base Builder',
    summary: 'Structured build',
    period: 'weekly',
    experience: 'intermediate',
    goalDistance: '5km',
    progressionNote: 'Steady',
    safetyNote: 'Listen to your body',
    basedOnRecordedData: true,
    availableDays: ['tue', 'thu', 'sat'],
    availableMinutesPerSession: 35,
    status: 'approved',
    createdAtIso: '2026-12-20T06:00:00.000Z',
    updatedAtIso: '2026-12-24T06:00:00.000Z',
    sessions: [],
  };

  // 2026-12-24 is Thursday
  const summary = buildActiveScheduleCoachSummary(schedule, activePlan, '2026-12-24');
  assert.ok(summary !== null);
  assert.ok(summary.includes('5K Base Builder'));
  assert.ok(summary.includes('AI Coach Plan'));
  assert.ok(summary.includes('400m Repeats'));
  assert.ok(summary.includes('35m'));
  assert.ok(summary.includes('5.0km'));
  assert.ok(summary.includes('[upcoming]'));
});

console.log(`PHASE2_SUITE_PASS (${passed} tests)`);
