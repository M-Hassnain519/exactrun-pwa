import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CoachTrainingPlan } from '../src/types/coach';
import type { WeeklySchedule } from '../src/types/run';
import {
  buildPublicProfileStats,
  computeFollowEdgeVisibilityPatch,
  filterPublicVisibleFollowEdges,
  isProfileAccessibleToViewer,
} from '../src/utils/community';
import {
  bumpTimestampAfterTombstone,
  deletePlanFromUnifiedState,
  filterPlansByTombstones,
  isPlanDeletedByTombstone,
  isScheduleDeletedByTombstone,
  loadPlanTombstones,
  MAX_PLAN_TOMBSTONES,
  mergePlanTombstones,
  PROFILE_CUSTOM_PLAN_ID,
  reconcileUnifiedSchedule,
  recordPlanDeletionTombstone,
  sanitizePlanTombstones,
  savePlanTombstones,
  shouldSyncTombstonesToCloud,
  WEEK_4_PRESET_PLAN_ID,
  type PlanTombstoneMap,
} from '../src/utils/unifiedSchedule';
import { WEEK_DAYS } from '../src/utils/weeklySchedule';

// In-memory localStorage mock for pure Node verification
const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, String(value));
  },
  removeItem: (key: string) => {
    store.delete(key);
  },
  clear: () => {
    store.clear();
  },
};

function makePlan(id: string, updatedAtIso: string, title = `Plan ${id}`): CoachTrainingPlan {
  return {
    id,
    title,
    summary: 'Structured running block.',
    period: 'weekly',
    experience: 'beginner',
    goalDistance: '5km',
    progressionNote: 'Build gradually.',
    safetyNote: 'Stop if sharp pain occurs.',
    basedOnRecordedData: false,
    availableDays: ['tue', 'thu', 'sat'],
    availableMinutesPerSession: 35,
    status: 'approved',
    createdAtIso: '2026-12-01T08:00:00.000Z',
    updatedAtIso,
    sessions: WEEK_DAYS.map((meta) => ({
      id: `${id}_w1_${meta.key}`,
      weekNumber: 1,
      day: meta.key,
      title: meta.key === 'tue' ? 'Easy Run' : 'Rest Day',
      workoutType: meta.key === 'tue' ? 'easy' : 'rest',
      durationMin: meta.key === 'tue' ? 30 : 0,
      distanceKm: meta.key === 'tue' ? 4 : null,
      effortGuidance: meta.key === 'tue' ? 'Conversational pace' : 'Recovery',
      warmup: meta.key === 'tue' ? '5 min walk' : '',
      mainSet: meta.key === 'tue' ? '30 min easy run' : 'Rest day.',
      cooldown: meta.key === 'tue' ? '5 min walk' : '',
      status: 'upcoming',
      completedAtIso: null,
      completedDateKey: null,
    })),
  };
}

function makeSchedule(params: {
  updatedAtIso: string;
  sourcePlanId?: string | null;
  presetName?: string | null;
  title?: string;
}): WeeklySchedule {
  return {
    updatedAtIso: params.updatedAtIso,
    sourcePlanId: params.sourcePlanId ?? null,
    presetName: params.presetName ?? null,
    days: WEEK_DAYS.map((meta) => ({
      day: meta.key,
      type: meta.key === 'tue' ? 'easy' : 'rest',
      title: meta.key === 'tue' ? (params.title ?? 'Easy Run') : 'Rest Day',
      details: meta.key === 'tue' ? '4 km easy pace' : 'Recovery',
    })),
  };
}

function mergeLocalAndCloudPlansForSim(
  localPlans: CoachTrainingPlan[],
  cloudPlans: CoachTrainingPlan[],
  tombstones: PlanTombstoneMap
): CoachTrainingPlan[] {
  const byId = new Map<string, CoachTrainingPlan>();
  for (const plan of [...cloudPlans, ...localPlans]) {
    const prev = byId.get(plan.id);
    if (!prev || Date.parse(plan.updatedAtIso) >= Date.parse(prev.updatedAtIso)) {
      byId.set(plan.id, plan);
    }
  }
  return filterPlansByTombstones(Array.from(byId.values()), tombstones);
}

interface CloudStateSim {
  plans: Map<string, CoachTrainingPlan>;
  schedule: WeeklySchedule | null;
  tombstones: PlanTombstoneMap;
}

interface DeviceStateSim {
  uid: string;
  plans: CoachTrainingPlan[];
  schedule: WeeklySchedule | null;
  tombstones: PlanTombstoneMap;
}

function syncDeviceWithCloud(
  device: DeviceStateSim,
  cloud: CloudStateSim,
  simulateCloudFailure = false
): void {
  if (simulateCloudFailure) {
    // Cloud failure must leave valid local data and local tombstones intact
    return;
  }
  const mergedTombstones = mergePlanTombstones(device.tombstones, cloud.tombstones);
  device.tombstones = mergedTombstones;

  const cloudPlans = Array.from(cloud.plans.values());
  const mergedPlans = mergeLocalAndCloudPlansForSim(
    device.plans,
    cloudPlans,
    mergedTombstones
  );

  const cloudSched =
    cloud.schedule && !isScheduleDeletedByTombstone(cloud.schedule, mergedTombstones)
      ? cloud.schedule
      : null;
  const localSched =
    device.schedule && !isScheduleDeletedByTombstone(device.schedule, mergedTombstones)
      ? device.schedule
      : null;
  const winningSchedule =
    cloudSched &&
    Date.parse(cloudSched.updatedAtIso) >= (localSched ? Date.parse(localSched.updatedAtIso) : 0)
      ? cloudSched
      : localSched ?? cloudSched;

  const reconciled = reconcileUnifiedSchedule(mergedPlans, winningSchedule, {
    tombstones: mergedTombstones,
  });
  device.plans = reconciled.plans;
  device.schedule = reconciled.activeSchedule;

  if (shouldSyncTombstonesToCloud(mergedTombstones, cloud.tombstones)) {
    cloud.tombstones = mergedTombstones;
  }
  for (const cp of cloudPlans) {
    if (isPlanDeletedByTombstone(cp, mergedTombstones)) {
      cloud.plans.delete(cp.id);
    }
  }
  for (const plan of device.plans) {
    const existing = cloud.plans.get(plan.id);
    if (!existing || Date.parse(plan.updatedAtIso) > Date.parse(existing.updatedAtIso)) {
      cloud.plans.set(plan.id, plan);
    }
  }
  if (device.schedule) {
    cloud.schedule = device.schedule;
  } else if (cloud.schedule && isScheduleDeletedByTombstone(cloud.schedule, mergedTombstones)) {
    cloud.schedule = null;
  }
}

let passed = 0;
function test(name: string, fn: () => void) {
  store.clear();
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// ---------------------------------------------------------------------------
// ISSUE 1: Multi-Device Schedule Deletion Tombstone Tests
// ---------------------------------------------------------------------------

test('Two-device offline delete prevents stale Device B from resurrecting deleted plan', () => {
  const t1 = '2026-12-20T10:00:00.000Z';
  const t2 = '2026-12-20T11:00:00.000Z';
  const planA = makePlan('plan_alpha', t1, 'Alpha 5K');

  const cloud: CloudStateSim = {
    plans: new Map([[planA.id, planA]]),
    schedule: makeSchedule({ updatedAtIso: t1, sourcePlanId: planA.id, title: 'Alpha Run' }),
    tombstones: {},
  };
  const deviceA: DeviceStateSim = {
    uid: 'user_1',
    plans: [planA],
    schedule: makeSchedule({ updatedAtIso: t1, sourcePlanId: planA.id, title: 'Alpha Run' }),
    tombstones: {},
  };
  const deviceB: DeviceStateSim = {
    uid: 'user_1',
    plans: [planA],
    schedule: makeSchedule({ updatedAtIso: t1, sourcePlanId: planA.id, title: 'Alpha Run' }),
    tombstones: {},
  };

  // Device A deletes planA while offline
  deviceA.tombstones = recordPlanDeletionTombstone(deviceA.tombstones, planA.id, t2);
  const delResult = deletePlanFromUnifiedState(
    {
      plans: deviceA.plans,
      activePlanId: planA.id,
      activeWeekNumber: 1,
      activeSchedule: deviceA.schedule,
    },
    planA.id,
    t2
  );
  deviceA.plans = delResult.nextState.plans;
  deviceA.schedule = delResult.nextState.activeSchedule;
  // Sync fails while offline -> local state stays deleted with tombstone
  syncDeviceWithCloud(deviceA, cloud, true);
  assert.equal(deviceA.plans.length, 0);
  assert.ok(deviceA.tombstones[planA.id]);

  // Device A reconnects -> pushes tombstone, removes cloud plan and stale cloud schedule
  syncDeviceWithCloud(deviceA, cloud, false);
  assert.equal(cloud.plans.has(planA.id), false);
  assert.equal(cloud.schedule, null);
  assert.equal(cloud.tombstones[planA.id], t2);

  // Device B reconnects later with stale offline copy of planA and schedule
  syncDeviceWithCloud(deviceB, cloud, false);
  assert.equal(deviceB.plans.length, 0);
  assert.equal(deviceB.schedule, null);
  assert.equal(cloud.plans.has(planA.id), false);
  assert.equal(cloud.schedule, null);
});

test('Concurrent older offline edit on Device B loses to newer delete on Device A', () => {
  const t1 = '2026-12-20T09:00:00.000Z';
  const tEdit = '2026-12-20T10:30:00.000Z';
  const tDelete = '2026-12-20T11:00:00.000Z';

  const original = makePlan('plan_race', t1, 'Race Plan');
  const editedOnB = makePlan('plan_race', tEdit, 'Race Plan Edited Offline');

  const cloud: CloudStateSim = {
    plans: new Map([[original.id, original]]),
    schedule: makeSchedule({ updatedAtIso: t1, sourcePlanId: original.id }),
    tombstones: { plan_race: tDelete },
  };
  const deviceB: DeviceStateSim = {
    uid: 'user_1',
    plans: [editedOnB],
    schedule: makeSchedule({ updatedAtIso: tEdit, sourcePlanId: original.id }),
    tombstones: {},
  };

  syncDeviceWithCloud(deviceB, cloud, false);
  assert.equal(deviceB.plans.length, 0);
  assert.equal(deviceB.schedule, null);
  assert.equal(cloud.plans.has('plan_race'), false);
});

test('Newer edit or explicit recreate strictly after delete wins and new plan IDs sync normally', () => {
  const tDelete = '2026-12-20T11:00:00.000Z';
  const tombstones: PlanTombstoneMap = {
    plan_old: tDelete,
    [PROFILE_CUSTOM_PLAN_ID]: tDelete,
  };

  // Explicit recreate with bumpTimestampAfterTombstone produces strictly newer timestamp
  const bumpedIso = bumpTimestampAfterTombstone(tDelete, tombstones, PROFILE_CUSTOM_PLAN_ID);
  assert.ok(Date.parse(bumpedIso) > Date.parse(tDelete));
  const recreatedCustom = makePlan(PROFILE_CUSTOM_PLAN_ID, bumpedIso, 'Fresh Custom');
  assert.equal(isPlanDeletedByTombstone(recreatedCustom, tombstones), false);

  // Legitimate new plan with different ID syncs normally
  const newPlan = makePlan('plan_new_5k', '2026-12-20T10:00:00.000Z', 'Brand New 5K');
  assert.equal(isPlanDeletedByTombstone(newPlan, tombstones), false);

  const cloud: CloudStateSim = {
    plans: new Map([['plan_old', makePlan('plan_old', '2026-12-20T09:00:00.000Z')]]),
    schedule: makeSchedule({
      updatedAtIso: '2026-12-20T09:00:00.000Z',
      sourcePlanId: 'plan_old',
    }),
    tombstones,
  };
  const device: DeviceStateSim = {
    uid: 'user_1',
    plans: [recreatedCustom, newPlan],
    schedule: makeSchedule({
      updatedAtIso: bumpedIso,
      sourcePlanId: PROFILE_CUSTOM_PLAN_ID,
      title: 'Fresh Custom Run',
    }),
    tombstones: {},
  };

  syncDeviceWithCloud(device, cloud, false);
  assert.equal(cloud.plans.has('plan_old'), false);
  assert.equal(cloud.plans.has('plan_new_5k'), true);
  assert.equal(cloud.plans.has(PROFILE_CUSTOM_PLAN_ID), true);
  assert.equal(device.plans.some((p) => p.id === 'plan_old'), false);
  assert.equal(device.plans.some((p) => p.id === 'plan_new_5k'), true);
});

test('Deleted unlinked profile_weekly_schedule and preset_week_4 schedules cannot re-promote', () => {
  const tOld = '2026-12-20T08:00:00.000Z';
  const tDelete = '2026-12-20T12:00:00.000Z';
  const tombstones: PlanTombstoneMap = {
    [PROFILE_CUSTOM_PLAN_ID]: tDelete,
    [WEEK_4_PRESET_PLAN_ID]: tDelete,
  };

  const staleCustomSched = makeSchedule({ updatedAtIso: tOld, sourcePlanId: null });
  const stalePresetSched = makeSchedule({
    updatedAtIso: tOld,
    sourcePlanId: null,
    presetName: 'Week 4 Preset',
  });

  assert.equal(isScheduleDeletedByTombstone(staleCustomSched, tombstones), true);
  assert.equal(isScheduleDeletedByTombstone(stalePresetSched, tombstones), true);

  const recCustom = reconcileUnifiedSchedule([], staleCustomSched, { tombstones });
  const recPreset = reconcileUnifiedSchedule([], stalePresetSched, { tombstones });
  assert.equal(recCustom.plans.length, 0);
  assert.equal(recCustom.activeSchedule, null);
  assert.equal(recPreset.plans.length, 0);
  assert.equal(recPreset.activeSchedule, null);
});

test('Account-scoped tombstone persistence, corruption sanitization, and MAX_PLAN_TOMBSTONES cap', () => {
  const oversized: Record<string, unknown> = {
    __proto__: '2026-12-20T12:00:00.000Z',
    'bad/id': '2026-12-20T12:00:00.000Z',
    invalid_ts: 'not-a-date',
  };
  for (let i = 0; i < MAX_PLAN_TOMBSTONES + 15; i += 1) {
    oversized[`plan_${String(i).padStart(2, '0')}`] = new Date(
      Date.parse('2026-12-01T00:00:00.000Z') + i * 60_000
    ).toISOString();
  }
  const clean = sanitizePlanTombstones(oversized);
  assert.equal(Object.keys(clean).length, MAX_PLAN_TOMBSTONES);
  assert.equal(clean['plan_00'], undefined); // oldest pruned
  assert.ok(clean[`plan_${MAX_PLAN_TOMBSTONES + 14}`]); // newest retained
  assert.equal('bad/id' in clean, false);
  assert.equal('invalid_ts' in clean, false);

  savePlanTombstones('acct_A', { plan_a_only: '2026-12-20T12:00:00.000Z' });
  savePlanTombstones('acct_B', { plan_b_only: '2026-12-20T12:00:00.000Z' });
  assert.ok(loadPlanTombstones('acct_A').plan_a_only);
  assert.equal(loadPlanTombstones('acct_A').plan_b_only, undefined);
  assert.ok(loadPlanTombstones('acct_B').plan_b_only);
  assert.equal(loadPlanTombstones('acct_B').plan_a_only, undefined);
});

test('Cloud failure preserves valid local plans and historical completion records', () => {
  const t1 = '2026-12-20T09:00:00.000Z';
  const keepPlan = makePlan('plan_keep', t1, 'Keep Me');
  keepPlan.sessions[1].status = 'completed';
  keepPlan.sessions[1].completedAtIso = '2026-12-20T08:30:00.000Z';
  keepPlan.sessions[1].completedDateKey = '2026-12-20';

  const cloud: CloudStateSim = {
    plans: new Map(),
    schedule: null,
    tombstones: {},
  };
  const device: DeviceStateSim = {
    uid: 'user_1',
    plans: [keepPlan],
    schedule: makeSchedule({ updatedAtIso: t1, sourcePlanId: keepPlan.id }),
    tombstones: { plan_deleted_offline: '2026-12-20T10:00:00.000Z' },
  };

  syncDeviceWithCloud(device, cloud, true);
  assert.equal(device.plans.length, 1);
  assert.equal(device.plans[0].sessions[1].status, 'completed');
  assert.equal(device.plans[0].sessions[1].completedDateKey, '2026-12-20');
  assert.ok(device.tombstones.plan_deleted_offline);
});

// ---------------------------------------------------------------------------
// ISSUE 2: Public-to-Private Profile Transition Tests
// ---------------------------------------------------------------------------

test('public -> private -> public transition hides legacy and new follow edges then restores legitimately', () => {
  const ownerUid = 'uid_athlete_b';
  const newEdge = { isTargetPublic: true, targetOwnerId: ownerUid };
  const legacyEdge = { isTargetPublic: true, targetOwnerId: null };
  const foreignEdge = { isTargetPublic: true, targetOwnerId: 'uid_someone_else' };

  // Step 1: Athlete B goes public -> private
  const newPrivatePatch = computeFollowEdgeVisibilityPatch(newEdge, false, ownerUid);
  assert.deepEqual(newPrivatePatch, { isTargetPublic: false });

  const legacyPrivatePatch = computeFollowEdgeVisibilityPatch(legacyEdge, false, ownerUid);
  assert.deepEqual(legacyPrivatePatch, { isTargetPublic: false, targetOwnerId: ownerUid });

  // Foreign edge must never be touched
  assert.equal(computeFollowEdgeVisibilityPatch(foreignEdge, false, ownerUid), null);

  // Apply patches
  const storedNewEdge = { ...newEdge, ...newPrivatePatch };
  const storedLegacyEdge = { ...legacyEdge, ...legacyPrivatePatch };

  // Verify neither edge is visible as public while private
  const visibleWhilePrivate = filterPublicVisibleFollowEdges([
    { ...storedNewEdge, targetUsername: 'athlete_b' },
    { ...storedLegacyEdge, targetUsername: 'athlete_b' },
  ]);
  assert.equal(visibleWhilePrivate.length, 0);

  // Idempotent when already private and backfilled
  assert.equal(computeFollowEdgeVisibilityPatch(storedNewEdge, false, ownerUid), null);
  assert.equal(computeFollowEdgeVisibilityPatch(storedLegacyEdge, false, ownerUid), null);

  // Step 2: Athlete B switches back private -> public
  const restoreNew = computeFollowEdgeVisibilityPatch(storedNewEdge, true, ownerUid);
  const restoreLegacy = computeFollowEdgeVisibilityPatch(storedLegacyEdge, true, ownerUid);
  assert.deepEqual(restoreNew, { isTargetPublic: true });
  assert.deepEqual(restoreLegacy, { isTargetPublic: true });

  const visibleWhenPublicAgain = filterPublicVisibleFollowEdges(
    [
      { ...storedNewEdge, ...restoreNew, targetUsername: 'athlete_b' },
      { ...storedLegacyEdge, ...restoreLegacy, targetUsername: 'athlete_b' },
    ],
    new Set(['athlete_b'])
  );
  assert.equal(visibleWhenPublicAgain.length, 2);
});

test('Unauthorized viewer blocked from private profile stats and stale public following list entries', () => {
  const privateProfile = { isPublic: false, ownerId: 'uid_owner' };
  const publicProfile = { isPublic: true, ownerId: 'uid_owner' };

  assert.equal(isProfileAccessibleToViewer(privateProfile, 'uid_other'), false);
  assert.equal(isProfileAccessibleToViewer(privateProfile, null), false);
  assert.equal(isProfileAccessibleToViewer(privateProfile, 'uid_owner'), true);
  assert.equal(isProfileAccessibleToViewer(publicProfile, 'uid_other'), true);

  // Private stats projection is strictly empty (zero leakage)
  const projected = buildPublicProfileStats(
    {
      username: 'athlete_b',
      displayName: 'Athlete B',
      bio: '',
      isPublic: false,
      showDistance: true,
      showRuns: true,
      showPBs: true,
      showSummaries: true,
      showAchievements: true,
      optInLeaderboard: false,
    },
    [],
    {
      best1kmSec: 250,
      best1kmRunId: 'r1',
      best2kmSec: 520,
      best2kmRunId: 'r1',
      best5kmSec: 1350,
      best5kmRunId: 'r1',
      longestRunKm: 10,
      longestRunId: 'r1',
      longestStreakDays: 5,
    },
    {
      totalPoints: 100,
      weeklyPoints: 20,
      currentWeekKey: '2026-12-14',
      currentStreak: 3,
      maxStreak: 5,
      todayDateKey: '2026-12-20',
      todayRunPoints: 0,
      todayQualifiedStreak: false,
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
    }
  );
  assert.deepEqual(projected, {});

  // Defense-in-depth filter hides stale follow edge if target profile is now private
  const staleFollowingEdges = [
    { targetUsername: 'athlete_public', isTargetPublic: true },
    { targetUsername: 'athlete_now_private', isTargetPublic: true },
  ];
  const publicOnly = filterPublicVisibleFollowEdges(
    staleFollowingEdges,
    new Set(['athlete_public'])
  );
  assert.deepEqual(
    publicOnly.map((e) => e.targetUsername),
    ['athlete_public']
  );
});

test('Static firestore.rules invariants verify strict tombstones and non-weakened follow edge security', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // Issue 1 rules: bounded deletedCoachPlans map on /users/{userId}
  assert.ok(rules.includes('function isValidDeletedCoachPlans(m)'));
  assert.ok(rules.includes('m is map && m.size() <= 40'));
  assert.ok(rules.includes("'deletedCoachPlans'"));

  // Issue 2 rules: strict owner-only follow edge visibility sync tied to getAfter(publicProfiles)
  assert.ok(rules.includes("(!('targetOwnerId' in data) || isValidId(data.targetOwnerId))"));
  assert.ok(
    rules.includes(
      "('targetOwnerId' in existing() && existing().targetOwnerId == request.auth.uid)"
    )
  );
  assert.ok(
    rules.includes(
      'incoming().targetOwnerId == get(/databases/$(database)/documents/publicProfiles/$(incoming().targetUsername)).data.ownerId'
    )
  );
  assert.ok(
    rules.includes(
      "incoming().diff(existing()).affectedKeys().hasOnly(['isTargetPublic', 'targetOwnerId'])"
    )
  );
  assert.ok(
    rules.includes(
      'incoming().isTargetPublic == getAfter(/databases/$(database)/documents/publicProfiles/$(existing().targetUsername)).data.isPublic'
    )
  );
  // Global default-deny remains intact
  assert.ok(rules.includes('allow read, write: if false;'));
});

console.log(`\nconsistencyPrivacySuite: ${passed} / ${passed} tests passed.`);
