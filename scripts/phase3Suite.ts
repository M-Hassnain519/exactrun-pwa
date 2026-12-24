import assert from 'node:assert/strict';
import type { AthletePrivacySettings, PublicAthleteProfile } from '../src/types/community';
import type { GamificationState, RunRecord } from '../src/types/run';
import {
  applyPrivacyDisplayFilter,
  buildFollowEdgeId,
  buildPublicProfileStats,
  computeAchievementBadges,
  computePersonalMilestones,
  computeWeeklyChallenges,
  DEFAULT_ATHLETE_PRIVACY,
  normalizeUsername,
  sanitizeBio,
  sanitizeDisplayName,
  validateUsername,
} from '../src/utils/community';
import { computePersonalBests } from '../src/utils/personalBests';
import {
  buildWorkoutPreview,
  customWorkoutToGoalConfig,
  customWorkoutToScheduleDay,
  RACE_PREP_TEMPLATES,
  validateCustomWorkout,
} from '../src/utils/workoutBuilder';

const results: Array<{ name: string; pass: boolean }> = [];

function test(name: string, fn: () => void) {
  try {
    fn();
    results.push({ name, pass: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    results.push({ name, pass: false });
    console.error(`FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const sampleGamification: GamificationState = {
  totalPoints: 180,
  weeklyPoints: 70,
  currentWeekKey: '2026-12-21',
  currentStreak: 4,
  maxStreak: 7,
  todayDateKey: '2026-12-25',
  todayRunPoints: 35,
  todayQualifiedStreak: true,
  todayAdsWatched: 0,
  todayAdPoints: 0,
  totalAdPoints: 0,
  leaderboardUnlocked: true,
  rankTier: 'Gold 1',
  lastEvaluatedWeekKey: '2026-12-14',
  lastWeekOutcome: null,
  awardedRunIds: ['r1', 'r2', 'r3'],
  awardedAdIds: [],
  dailyLedger: {},
  weeklyPointsByWeek: {},
};

const sampleRuns: RunRecord[] = [
  {
    id: 'r1',
    title: 'Monday Easy',
    dateIso: '2026-12-21T07:30:00.000Z',
    targetKm: 5,
    distanceKm: 5.2,
    durationSec: 1560,
    avgPaceSecPerKm: 300,
    bestSplitPaceSecPerKm: 290,
    splits: [{ kmIndex: 1, splitDurationSec: 290, paceSecPerKm: 290, cumulativeDurationSec: 290 }],
    route: [[37.7749, -122.4194]],
    filterStats: { totalReadings: 100, rejectedAccuracy: 2, rejectedMicroJump: 1, rejectedSpeedSpike: 0, acceptedPoints: 97 },
  },
  {
    id: 'r2',
    title: 'Wednesday Tempo',
    dateIso: '2026-12-23T08:00:00.000Z',
    targetKm: 3,
    distanceKm: 3.1,
    durationSec: 960,
    avgPaceSecPerKm: 310,
    bestSplitPaceSecPerKm: 302,
    splits: [{ kmIndex: 1, splitDurationSec: 302, paceSecPerKm: 302, cumulativeDurationSec: 302 }],
    route: [[37.775, -122.419]],
    filterStats: { totalReadings: 80, rejectedAccuracy: 1, rejectedMicroJump: 0, rejectedSpeedSpike: 0, acceptedPoints: 79 },
  },
  {
    id: 'r3',
    title: 'Friday Shakeout',
    dateIso: '2026-12-25T09:00:00.000Z',
    targetKm: 2,
    distanceKm: 2.0,
    durationSec: 660,
    avgPaceSecPerKm: 330,
    bestSplitPaceSecPerKm: 325,
    splits: [{ kmIndex: 1, splitDurationSec: 325, paceSecPerKm: 325, cumulativeDurationSec: 325 }],
    route: [[37.776, -122.418]],
    filterStats: { totalReadings: 60, rejectedAccuracy: 0, rejectedMicroJump: 0, rejectedSpeedSpike: 0, acceptedPoints: 60 },
  },
];

const samplePBs = computePersonalBests(sampleRuns).summary;

test('1. Default athlete privacy is strictly private and opt-out', () => {
  assert.equal(DEFAULT_ATHLETE_PRIVACY.isPublic, false);
  assert.equal(DEFAULT_ATHLETE_PRIVACY.optInLeaderboard, false);
  assert.equal(DEFAULT_ATHLETE_PRIVACY.username, null);
});

test('2. Username normalization, validation, and reserved word blocking', () => {
  assert.equal(normalizeUsername('  @Maya_Runs! '), 'maya_runs');
  assert.deepEqual(validateUsername('@maya_runs_9'), { valid: true, normalized: 'maya_runs_9' });
  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('a'.repeat(21)).valid, false);
  assert.equal(validateUsername('bad name').valid, false);
  assert.equal(validateUsername('admin').valid, false);
  assert.equal(validateUsername('exactrun').valid, false);
});

test('3. Display name and bio sanitization block email/control chars', () => {
  assert.equal(sanitizeDisplayName('hassnain@gmail.com', 'Runner'), 'Runner');
  assert.equal(sanitizeDisplayName('Maya K.', 'Runner'), 'Maya K.');
  assert.equal(sanitizeBio('Line1\u0000\nLine2  fast').includes('\u0000'), false);
  assert.equal(sanitizeBio('x'.repeat(200)).length, 160);
});

test('4. Public stats projection respects default-private and per-stat visibility', () => {
  const hiddenStats = buildPublicProfileStats(
    { ...DEFAULT_ATHLETE_PRIVACY, isPublic: false },
    sampleRuns,
    samplePBs,
    sampleGamification,
    '2026-12-25'
  );
  assert.deepEqual(hiddenStats, {});

  const partialPrivacy: AthletePrivacySettings = {
    ...DEFAULT_ATHLETE_PRIVACY,
    username: 'maya_runs',
    isPublic: true,
    showDistance: true,
    showRuns: false,
    showPBs: false,
    showSummaries: false,
    showAchievements: false,
  };
  const partialStats = buildPublicProfileStats(
    partialPrivacy,
    sampleRuns,
    samplePBs,
    sampleGamification,
    '2026-12-25'
  );
  assert.equal(typeof partialStats.totalDistanceKm, 'number');
  assert.equal(partialStats.totalRuns, undefined);
  assert.equal(partialStats.best1kmSec, undefined);
  assert.equal(partialStats.weeklyDistanceKm, undefined);
  assert.equal(partialStats.unlockedBadgeIds, undefined);

  // Confirm zero PII/GPS keys exist
  const forbiddenKeys = ['email', 'phone', 'uid', 'ownerId', 'route', 'lat', 'lng'];
  for (const fk of forbiddenKeys) {
    assert.equal(fk in partialStats, false);
  }
});

test('5. applyPrivacyDisplayFilter strips stale fields from hidden sections', () => {
  const raw: PublicAthleteProfile = {
    username: 'maya_runs',
    displayName: 'Maya',
    bio: '',
    isPublic: true,
    showDistance: false,
    showRuns: false,
    showPBs: false,
    showSummaries: false,
    showAchievements: false,
    optInLeaderboard: false,
    stats: {
      totalDistanceKm: 99,
      totalRuns: 20,
      best1kmSec: 250,
      weeklyDistanceKm: 30,
      unlockedBadgeIds: ['first_run'],
    },
    followerCount: 2,
    followingCount: 1,
  };
  const filtered = applyPrivacyDisplayFilter(raw);
  assert.deepEqual(filtered.stats, {});
});

test('6. Deterministic follow edge IDs prevent duplicate representations', () => {
  assert.equal(buildFollowEdgeId('@Alice', 'Bob_9'), 'alice__bob_9');
  assert.equal(buildFollowEdgeId('alice', 'bob_9'), buildFollowEdgeId('ALICE', 'BOB_9'));
});

test('7. Weekly challenges calculate real Monday–Sunday progress accurately', () => {
  const challenges = computeWeeklyChallenges(sampleRuns, '2026-12-25');
  const distChallenge = challenges.find((c) => c.metric === 'distance_km');
  const runsChallenge = challenges.find((c) => c.metric === 'runs_count');
  const daysChallenge = challenges.find((c) => c.metric === 'active_days');
  const twoKChallenge = challenges.find((c) => c.metric === 'runs_2km_plus');

  assert.equal(distChallenge?.current, 10.3);
  assert.equal(distChallenge?.completed, true);
  assert.equal(runsChallenge?.current, 3);
  assert.equal(runsChallenge?.completed, true);
  assert.equal(daysChallenge?.current, 3);
  assert.equal(daysChallenge?.completed, true);
  assert.equal(twoKChallenge?.current, 3);
  assert.equal(twoKChallenge?.completed, true);
});

test('8. Achievement badges and milestones unlock from real data only', () => {
  const badges = computeAchievementBadges(sampleRuns, samplePBs, sampleGamification);
  const byId = new Map(badges.map((b) => [b.id, b]));
  assert.equal(byId.get('first_run')?.unlocked, true);
  assert.equal(byId.get('dist_10km')?.unlocked, true);
  assert.equal(byId.get('dist_50km')?.unlocked, false);
  assert.equal(byId.get('streak_7d')?.unlocked, true);
  assert.equal(byId.get('single_5k')?.unlocked, true);
  assert.equal(byId.get('sub5_km')?.unlocked, true);

  const milestones = computePersonalMilestones(sampleRuns, samplePBs, sampleGamification);
  assert.equal(milestones.find((m) => m.id === 'ms_total_runs')?.valueLabel, '3');
});

test('9. Workout builder validation bounds and race-prep templates', () => {
  assert.ok(RACE_PREP_TEMPLATES.length >= 5);
  assert.equal(validateCustomWorkout({ title: '', rounds: 4, workValue: 400, workUnit: 'meters', recoveryValue: 60, recoveryUnit: 'seconds' }).valid, false);
  assert.equal(validateCustomWorkout({ title: 'Too Many', rounds: 25, workValue: 400, workUnit: 'meters', recoveryValue: 60, recoveryUnit: 'seconds' }).valid, false);
  assert.equal(validateCustomWorkout({ title: 'Bad Pace', rounds: 4, workValue: 400, workUnit: 'meters', recoveryValue: 60, recoveryUnit: 'seconds', targetPaceSecPerKm: 90 }).valid, false);
  const ok = validateCustomWorkout({
    title: 'Track 400s',
    category: 'intervals',
    rounds: 6,
    workValue: 400,
    workUnit: 'meters',
    recoveryValue: 90,
    recoveryUnit: 'seconds',
    targetPaceSecPerKm: 300,
    warmupMin: 8,
    cooldownMin: 5,
    notes: 'Relaxed arms',
  });
  assert.equal(ok.valid, true);
});

test('10. Age-appropriate recovery guidance adapts across age brackets', () => {
  const tpl = RACE_PREP_TEMPLATES[1];
  const youth = buildWorkoutPreview(tpl, 15);
  const adult = buildWorkoutPreview(tpl, 28);
  const m40 = buildWorkoutPreview(tpl, 45);
  const m60 = buildWorkoutPreview(tpl, 65);

  assert.match(youth.ageGuidance, /Youth/i);
  assert.match(adult.ageGuidance, /10%/);
  assert.match(m40.ageGuidance, /Masters 40\+/i);
  assert.match(m60.ageGuidance, /Masters 60\+/i);
});

test('11. Custom workout converts cleanly to Live Run goal and unified schedule day', () => {
  const tpl = RACE_PREP_TEMPLATES[1]; // 4x500m, 90s rest
  const goal = customWorkoutToGoalConfig(tpl);
  assert.equal(goal.mode, 'intervals');
  assert.equal(goal.intervalRounds, 4);
  assert.equal(goal.workDistanceMeters, 500);
  assert.equal(goal.restDurationSec, 90);

  const dayPlan = customWorkoutToScheduleDay(tpl, 'tue', 45);
  assert.equal(dayPlan.day, 'tue');
  assert.equal(dayPlan.status, 'upcoming');
  assert.equal(dayPlan.type, 'intervals');
  assert.ok(dayPlan.roundsSummary && dayPlan.roundsSummary.includes('500 m'));
});

const passed = results.filter((r) => r.pass).length;
console.log(`\nPhase 3 Suite Summary: ${passed}/${results.length} passed`);
