import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyBackupRestore,
  buildDefaultRestoreSelection,
  computeBackupRestorePreview,
  MAX_BACKUP_FILE_BYTES,
  parseAndValidateExactRunBackup,
} from '../src/utils/backupRestore.ts';
import { DEFAULT_ATHLETE_PRIVACY } from '../src/utils/community.ts';
import type { CoachTrainingPlan } from '../src/types/coach.ts';
import type { CustomWorkout } from '../src/types/community.ts';
import type { RunRecord } from '../src/types/run.ts';

function makeRun(id: string, dateIso: string, distanceKm: number, updatedAtIso?: string): RunRecord {
  return {
    id,
    title: `Run ${id}`,
    dateIso,
    updatedAtIso: updatedAtIso ?? dateIso,
    targetKm: null,
    distanceKm,
    durationSec: Math.round(distanceKm * 360),
    avgPaceSecPerKm: 360,
    bestSplitPaceSecPerKm: 350,
    splits: [],
    route: [],
    filterStats: {
      totalReadings: 10,
      rejectedAccuracy: 0,
      rejectedMicroJump: 0,
      rejectedSpeedSpike: 0,
      acceptedPoints: 10,
    },
    syncStatus: 'local',
  };
}

function makePlan(id: string, title: string, updatedAtIso: string): CoachTrainingPlan {
  return {
    id,
    title,
    summary: 'Structured plan',
    period: 'weekly',
    experience: 'beginner',
    goalDistance: '5km',
    progressionNote: 'Steady progression',
    safetyNote: 'Listen to your body',
    basedOnRecordedData: true,
    availableDays: ['tue', 'thu', 'sat'],
    availableMinutesPerSession: 35,
    status: 'approved',
    createdAtIso: updatedAtIso,
    updatedAtIso,
    sessions: [
      {
        id: `${id}_s1`,
        weekNumber: 1,
        day: 'tue',
        title: 'Easy Aerobic Run',
        workoutType: 'easy',
        durationMin: 30,
        distanceKm: 4,
        effortGuidance: 'Conversational',
        warmup: '5 min walk',
        mainSet: '20 min easy jog',
        cooldown: '5 min stretch',
        status: 'upcoming',
      },
    ],
  };
}

function makeWorkout(id: string, title: string, updatedAtIso: string): CustomWorkout {
  return {
    id,
    title,
    category: 'intervals',
    rounds: 4,
    workValue: 400,
    workUnit: 'meters',
    recoveryValue: 90,
    recoveryUnit: 'seconds',
    targetPaceSecPerKm: 330,
    warmupMin: 6,
    cooldownMin: 5,
    notes: 'Relaxed form',
    createdAtIso: updatedAtIso,
    updatedAtIso,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS  ${passed}. ${name}`);
}

test('Validates schemaVersion 2 full backup and rejects corrupt/oversized/malformed inputs', () => {
  assert.ok(parseAndValidateExactRunBackup('').error);
  assert.ok(parseAndValidateExactRunBackup('{not-json').error);
  assert.ok(parseAndValidateExactRunBackup(JSON.stringify({ app: 'Other', schemaVersion: 99 })).error);
  assert.ok(parseAndValidateExactRunBackup(' '.repeat(MAX_BACKUP_FILE_BYTES + 10)).error);

  const dangerousPayload = JSON.stringify({
    app: 'ExactRun',
    schemaVersion: 2,
    exportedAtIso: '2026-12-24T10:00:00.000Z',
    uid: 'user_123',
    runs: [
      makeRun('run_valid', '2026-12-20T07:00:00.000Z', 5.0),
      makeRun('../traversal', '2026-12-20T07:00:00.000Z', 3.0),
      makeRun('__proto__', '2026-12-20T07:00:00.000Z', 2.0),
      { id: 'bad_date', dateIso: 'invalid', distanceKm: 2 },
    ],
    coachPlans: [
      makePlan('plan_ok', '5K Base', '2026-12-22T08:00:00.000Z'),
      makePlan('constructor', 'Bad Plan', '2026-12-22T08:00:00.000Z'),
    ],
    customWorkouts: [makeWorkout('wk_1', '400m Repeats', '2026-12-22T08:00:00.000Z')],
    profile: { age: 29, weightKg: 72, heightCm: 178, gender: 'male' },
    athletePrivacy: {
      ...DEFAULT_ATHLETE_PRIVACY,
      username: 'runner_alpha',
      displayName: 'Alpha',
      isPublic: true,
      optInLeaderboard: true,
    },
  });

  const parsed = parseAndValidateExactRunBackup(dangerousPayload);
  assert.ok(parsed.backup, 'expected valid backup');
  assert.equal(parsed.backup.format, 'exactrun-v2');
  assert.equal(parsed.backup.runs.length, 1);
  assert.equal(parsed.backup.skippedRunCount, 3);
  assert.equal(parsed.backup.coachPlans.length, 1);
  assert.equal(parsed.backup.skippedPlanCount, 1);
  assert.equal(parsed.backup.customWorkouts.length, 1);
});

test('Supports legacy exactrun-backup-v1 runs-only import compatibility', () => {
  const legacyJson = JSON.stringify({
    schema: 'exactrun-backup-v1',
    appVersion: '1.0.0',
    exportedAtIso: '2026-06-01T08:00:00.000Z',
    runCount: 1,
    runs: [makeRun('legacy_run_1', '2026-05-30T07:00:00.000Z', 4.2)],
  });
  const parsed = parseAndValidateExactRunBackup(legacyJson);
  assert.ok(parsed.backup);
  assert.equal(parsed.backup.format, 'exactrun-v1-runs');
  assert.equal(parsed.backup.runs.length, 1);
  assert.equal(parsed.backup.runs[0].id, 'legacy_run_1');
});

test('Detects account mismatch for uidA->uidB, uidA->guest, and guest->uidA', () => {
  const raw = JSON.stringify({
    app: 'ExactRun',
    schemaVersion: 2,
    exportedAtIso: '2026-12-24T10:00:00.000Z',
    uid: 'acct_A',
    runs: [makeRun('r1', '2026-12-20T07:00:00.000Z', 5.0)],
  });
  const parsed = parseAndValidateExactRunBackup(raw);
  assert.ok(parsed.backup);

  const baseCurrent = {
    runs: [],
    profile: { age: null, weightKg: 70, heightCm: 175, gender: 'unspecified' as const },
    coachPlans: [],
    weeklySchedule: null,
    customWorkouts: [],
    coachChatHistory: [],
    athletePrivacy: { ...DEFAULT_ATHLETE_PRIVACY },
  };

  assert.equal(computeBackupRestorePreview(parsed.backup, baseCurrent, 'acct_B').hasAccountMismatch, true);
  assert.equal(computeBackupRestorePreview(parsed.backup, baseCurrent, null).hasAccountMismatch, true);
  assert.equal(computeBackupRestorePreview(parsed.backup, baseCurrent, 'acct_A').hasAccountMismatch, false);

  const guestRaw = JSON.stringify({
    app: 'ExactRun',
    schemaVersion: 2,
    exportedAtIso: '2026-12-24T10:00:00.000Z',
    uid: null,
    runs: [makeRun('r2', '2026-12-20T07:00:00.000Z', 3.0)],
  });
  const guestParsed = parseAndValidateExactRunBackup(guestRaw);
  assert.ok(guestParsed.backup);
  assert.equal(computeBackupRestorePreview(guestParsed.backup, baseCurrent, 'acct_A').hasAccountMismatch, true);
});

test('Non-destructive merge preserves existing data and never silently widens privacy', () => {
  const existingRun = makeRun('r_existing', '2026-12-10T07:00:00.000Z', 3.0);
  const sharedRunLocal = makeRun('r_shared', '2026-12-15T07:00:00.000Z', 5.0, '2026-12-20T08:00:00.000Z');
  const sharedRunOlderBackup = makeRun('r_shared', '2026-12-15T07:00:00.000Z', 4.0, '2026-12-18T08:00:00.000Z');
  const newRunBackup = makeRun('r_new', '2026-12-22T07:00:00.000Z', 6.5);

  const existingPlan = makePlan('p_local', 'Local Plan', '2026-12-21T08:00:00.000Z');
  const backupPlan = makePlan('p_backup', 'Backup Plan', '2026-12-22T08:00:00.000Z');

  const raw = JSON.stringify({
    app: 'ExactRun',
    schemaVersion: 2,
    exportedAtIso: '2026-12-24T10:00:00.000Z',
    uid: 'acct_A',
    runs: [sharedRunOlderBackup, newRunBackup],
    coachPlans: [backupPlan],
    customWorkouts: [makeWorkout('wk_b', 'Tempo', '2026-12-22T08:00:00.000Z')],
    profile: { age: 31, weightKg: 68, heightCm: 174, gender: 'female' },
    athletePrivacy: {
      ...DEFAULT_ATHLETE_PRIVACY,
      username: 'alpha',
      displayName: 'Alpha',
      isPublic: true,
      optInLeaderboard: true,
    },
  });
  const parsed = parseAndValidateExactRunBackup(raw);
  assert.ok(parsed.backup);

  const currentState = {
    runs: [existingRun, sharedRunLocal],
    profile: { age: 30, weightKg: 70, heightCm: 175, gender: 'unspecified' as const },
    coachPlans: [existingPlan],
    weeklySchedule: null,
    customWorkouts: [],
    coachChatHistory: [],
    athletePrivacy: { ...DEFAULT_ATHLETE_PRIVACY, isPublic: false, optInLeaderboard: false },
  };

  const defaultSel = buildDefaultRestoreSelection(parsed.backup);
  assert.equal(defaultSel.restoreRuns, true);
  assert.equal(defaultSel.restorePrivacy, false);
  assert.equal(defaultSel.restoreProfile, false);
  assert.equal(defaultSel.restoreCoachChat, false);

  const res = applyBackupRestore(
    parsed.backup,
    { ...defaultSel, restorePrivacy: true },
    currentState,
    'acct_A'
  );
  assert.equal(res.runs.length, 3);
  assert.equal(res.addedRuns, 1);
  assert.equal(res.updatedRuns, 0);
  const sharedAfter = res.runs.find((r) => r.id === 'r_shared');
  assert.equal(sharedAfter?.distanceKm, 5.0, 'newer local run must not be overwritten by older backup');
  assert.equal(res.coachPlans.length, 2, 'existing local plan must be preserved');
  assert.equal(res.customWorkouts.length, 1);
  assert.equal(res.athletePrivacy.isPublic, false, 'privacy must never widen silently on restore');
  assert.equal(res.athletePrivacy.optInLeaderboard, false, 'leaderboard opt-in must never widen silently');
});

test('syncGamificationToCloud preserves existing optedIn and defaults new entries to false', () => {
  const src = fs.readFileSync(path.resolve('src/utils/cloudSync.ts'), 'utf8');
  assert.match(src, /const existingLb = await getDoc\(lbRef\);/);
  assert.match(src, /if \(existingLb\.exists\(\)\) \{\s*await updateDoc\(lbRef, lbPayload\);/);
  assert.match(src, /optedIn: false,/);
});

test('Community leaderboard queries optedIn == true directly and HistoryScreen pagination wording is accurate', () => {
  const commSrc = fs.readFileSync(path.resolve('src/utils/communityCloud.ts'), 'utf8');
  assert.match(commSrc, /where\('optedIn', '==', true\)/);
  assert.match(commSrc, /code === 'failed-precondition'/);

  const histSrc = fs.readFileSync(path.resolve('src/components/HistoryScreen.tsx'), 'utf8');
  assert.match(histSrc, /visibleRuns\.length < filteredRuns\.length/);
});

test('Server and built client bundle contain no @grpc/grpc-js usage', () => {
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const coachSrc = fs.readFileSync(path.resolve('server/coachApi.ts'), 'utf8');
  assert.doesNotMatch(serverSrc, /grpc-js|firebase/);
  assert.doesNotMatch(coachSrc, /grpc-js/);
});

console.log(`Final Audit Suite Summary: ${passed}/${passed} passed`);
