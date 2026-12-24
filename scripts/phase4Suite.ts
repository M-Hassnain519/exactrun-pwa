import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getCoachStorageScope } from '../src/utils/coachStorage';
import {
  getRankDefinition,
  getWeeklyRankGuidance,
  RANK_TIERS,
} from '../src/utils/gamification';
import {
  computeAggregateStats,
  sanitizePendingSyncOp,
  sanitizeRunRecord,
} from '../src/utils/storage';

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

test('1. Rank progression covers all 9 tiers monotonically with valid targets', () => {
  assert.equal(RANK_TIERS.length, 9);
  for (let i = 0; i < RANK_TIERS.length; i++) {
    const def = RANK_TIERS[i];
    const gStart = getWeeklyRankGuidance(def.tier, 0);
    assert.equal(gStart.retainFloor, def.retainFloor);
    assert.ok(gStart.progressPct >= 0 && gStart.progressPct <= 100);

    if (def.nextTier && def.promoteThreshold !== null) {
      assert.equal(
        getWeeklyRankGuidance(def.tier, def.promoteThreshold).projectedEndOfWeekRank,
        def.nextTier
      );
      const gHalf = getWeeklyRankGuidance(def.tier, Math.floor(def.promoteThreshold / 2));
      assert.ok(gHalf.pointsToNextTier > 0);
      assert.equal(gHalf.nextTier, def.nextTier);
    } else {
      // Top tier (Platinum 3)
      assert.equal(def.tier, 'Platinum 3');
      assert.equal(gStart.nextTier, null);
      assert.equal(
        getWeeklyRankGuidance(def.tier, def.retainFloor).projectedEndOfWeekRank,
        'Platinum 3'
      );
      assert.equal(
        getWeeklyRankGuidance(def.tier, Math.max(0, def.retainFloor - 1)).projectedEndOfWeekRank,
        'Platinum 2'
      );
    }
    if (i > 0) {
      assert.ok(def.retainFloor > RANK_TIERS[i - 1].retainFloor);
      assert.equal(getRankDefinition(def.tier).tier, def.tier);
    }
  }
});

test('2. sanitizeRunRecord drops corrupt entries and heals partial numeric/array fields', () => {
  assert.equal(sanitizeRunRecord(null), null);
  assert.equal(sanitizeRunRecord({ id: '', dateIso: '2026-12-20T00:00:00.000Z' }), null);
  assert.equal(sanitizeRunRecord({ id: 'r1', dateIso: 'not-a-date' }), null);

  const healed = sanitizeRunRecord({
    id: 'run_ok',
    title: '   ',
    dateIso: '2026-12-20T08:00:00.000Z',
    distanceKm: Number.NaN,
    durationSec: -50,
    avgPaceSecPerKm: -10,
    splits: 'bad',
    route: null,
  });
  assert.ok(healed);
  assert.equal(healed.id, 'run_ok');
  assert.equal(healed.title, 'Run');
  assert.equal(healed.distanceKm, 0);
  assert.equal(healed.durationSec, 0);
  assert.equal(healed.avgPaceSecPerKm, null);
  assert.deepEqual(healed.splits, []);
  assert.deepEqual(healed.route, []);
});

test('3. sanitizePendingSyncOp rejects malformed queue items', () => {
  assert.equal(sanitizePendingSyncOp(null), null);
  assert.equal(sanitizePendingSyncOp({ id: '1', runId: 'r1', type: 'hack', createdAtMs: 1 }), null);
  assert.equal(sanitizePendingSyncOp({ id: '1', runId: 'r1', type: 'upsertRun', createdAtMs: NaN }), null);
  const valid = sanitizePendingSyncOp({
    id: 'op_1',
    runId: 'run_1',
    type: 'upsertRun',
    createdAtMs: 1700000000000,
  });
  assert.ok(valid);
  assert.equal(valid.type, 'upsertRun');
});

test('4. computeAggregateStats guards against NaN and negative values', () => {
  const stats = computeAggregateStats([
    {
      id: 'a',
      title: 'A',
      dateIso: '2026-12-20T08:00:00.000Z',
      targetKm: null,
      distanceKm: 5.0,
      durationSec: 1500,
      avgPaceSecPerKm: 300,
      bestSplitPaceSecPerKm: 295,
      splits: [],
      route: [],
      filterStats: { totalReadings: 0, rejectedAccuracy: 0, rejectedMicroJump: 0, rejectedSpeedSpike: 0, acceptedPoints: 0 },
    },
    {
      id: 'b',
      title: 'B',
      dateIso: '2026-12-21T08:00:00.000Z',
      targetKm: null,
      distanceKm: Number.NaN,
      durationSec: -20,
      avgPaceSecPerKm: null,
      bestSplitPaceSecPerKm: null,
      splits: [],
      route: [],
      filterStats: { totalReadings: 0, rejectedAccuracy: 0, rejectedMicroJump: 0, rejectedSpeedSpike: 0, acceptedPoints: 0 },
    },
  ]);
  assert.equal(stats.totalRuns, 2);
  assert.equal(stats.totalDistanceKm, 5.0);
  assert.equal(stats.totalDurationSec, 1500);
  assert.equal(stats.longestRunKm, 5.0);
});

test('5. Account storage scope rejects traversal/invalid UID strings', () => {
  assert.equal(getCoachStorageScope(null), 'guest');
  assert.equal(getCoachStorageScope('../admin'), 'guest');
  assert.equal(getCoachStorageScope('uid with spaces'), 'guest');
  assert.equal(getCoachStorageScope('user_123-abc'), 'user_123-abc');
});

test('6. Firestore security rules preserve critical invariants', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.equal(/allow\s+read,\s*write\s*:\s*if\s+true/.test(rules), false);
  assert.match(rules, /match \/usernames\/\{username\}[\s\S]*allow list: if false;/);
  assert.match(rules, /match \/publicProfiles\/\{username\}[\s\S]*allow list: if isSignedIn\(\)[\s\S]*resource\.data\.isPublic == true;/);
  assert.match(rules, /data\.followerUsername != data\.targetUsername/);
  assert.match(rules, /match \/customWorkouts\/\{workoutId\}[\s\S]*isOwner\(userId\)/);
  assert.match(rules, /match \/coachPlans\/\{planId\}[\s\S]*isOwner\(userId\)/);
  assert.match(rules, /match \/runs\/\{runId\}[\s\S]*isOwner\(userId\)/);
});

test('7. Server security headers, body limits, and auth verification remain enforced', () => {
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const coachApiSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/coachApi.ts'), 'utf8');

  assert.match(serverSrc, /app\.disable\('x-powered-by'\)/);
  assert.match(serverSrc, /X-Content-Type-Options', 'nosniff'/);
  assert.match(serverSrc, /Referrer-Policy', 'same-origin'/);
  assert.match(serverSrc, /limit:\s*'64kb'/);
  assert.equal(/Access-Control-Allow-Origin['"]?\s*[,:]\s*['"]\*/.test(serverSrc), false);
  assert.match(coachApiSrc, /RSA-SHA256/);
  assert.match(coachApiSrc, /rateBuckets\.size > 2000/);
  assert.match(coachApiSrc, /activeCallers/);
});

const passed = results.filter((r) => r.pass).length;
console.log(`\nPhase 4 Suite Summary: ${passed}/${results.length} passed`);
