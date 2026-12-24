import type { CoachTrainingPlan } from '../src/types/coach.ts';
import type { WeeklySchedule } from '../src/types/run.ts';
import {
  DEFAULT_WEEKLY_SCHEDULE,
  buildWeek4PresetSchedule,
  createDefaultScheduleDays,
  isPlaceholderWeeklySchedule,
} from '../src/utils/weeklySchedule.ts';
import {
  PROFILE_CUSTOM_PLAN_ID,
  WEEK_4_PRESET_PLAN_ID,
  activatePlanWeek,
  applyProfileScheduleEdit,
  approveAndActivateCoachPlan,
  buildLocalWeekDays,
  deletePlanFromUnifiedState,
  getDayKeyForLocalDateKey,
  getEffectiveDayStatus,
  getScheduleDayByKey,
  loadUnifiedScheduleState,
  parseScheduleDistanceKm,
  parseScheduleDurationMin,
  persistUnifiedScheduleState,
  reconcileUnifiedSchedule,
  setWorkoutCompletionInUnifiedState,
  updatePlanInUnifiedState,
  type UnifiedScheduleState,
} from '../src/utils/unifiedSchedule.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`${msg} (actual=${JSON.stringify(actual)}, expected=${JSON.stringify(expected)})`);
  }
}

function installMockLocalStorage(): Map<string, string> {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  return store;
}

function createSampleCoachPlan(id = 'plan_5k_coach', nowIso = '2026-12-24T08:00:00.000Z'): CoachTrainingPlan {
  return {
    id,
    title: '5 km Builder',
    summary: 'Progressive 2-week 5 km running plan.',
    period: 'weekly',
    experience: 'beginner',
    goalDistance: '5km',
    progressionNote: 'Increase easy volume gradually.',
    safetyNote: 'Stop if you feel sharp pain.',
    basedOnRecordedData: true,
    availableDays: ['tue', 'thu', 'sat'],
    availableMinutesPerSession: 35,
    status: 'draft',
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    sessions: [
      {
        id: `${id}_w1_tue`,
        weekNumber: 1,
        day: 'tue',
        title: 'Easy Aerobic Base',
        workoutType: 'easy',
        durationMin: 30,
        distanceKm: 3.5,
        effortGuidance: 'Conversational pace',
        warmup: '5 min walk',
        mainSet: '20 min easy jog',
        cooldown: '5 min walk',
        status: 'upcoming',
      },
      {
        id: `${id}_w1_thu`,
        weekNumber: 1,
        day: 'thu',
        title: 'Threshold Intervals',
        workoutType: 'intervals',
        workoutFormat: 'distance_intervals',
        roundsSummary: '4x500m crisp / 90s walk',
        durationMin: 35,
        distanceKm: 4.0,
        effortGuidance: 'Controlled hard efforts',
        warmup: '5 min easy jog',
        mainSet: '4x500m with 90s recovery',
        cooldown: '5 min walk',
        status: 'upcoming',
      },
      {
        id: `${id}_w1_sat`,
        weekNumber: 1,
        day: 'sat',
        title: 'Steady Long Run',
        workoutType: 'long',
        durationMin: 45,
        distanceKm: 5.0,
        effortGuidance: 'Relaxed endurance pace',
        warmup: '5 min walk',
        mainSet: '35 min steady run',
        cooldown: '5 min stretch',
        status: 'upcoming',
      },
      {
        id: `${id}_w2_tue`,
        weekNumber: 2,
        day: 'tue',
        title: 'Week 2 Easy Run',
        workoutType: 'easy',
        durationMin: 32,
        distanceKm: 4.0,
        effortGuidance: 'Relaxed aerobic effort',
        warmup: '5 min walk',
        mainSet: '22 min easy jog',
        cooldown: '5 min walk',
        status: 'upcoming',
      },
    ],
  };
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const store = installMockLocalStorage();

// 1. Empty state & placeholder detection
test('Empty state ignores placeholder default schedule', () => {
  store.clear();
  assert(isPlaceholderWeeklySchedule(DEFAULT_WEEKLY_SCHEDULE), 'default must be detected as placeholder');
  store.set('exactrun_weekly_schedule_v1', JSON.stringify(DEFAULT_WEEKLY_SCHEDULE));

  const loaded = loadUnifiedScheduleState('user_empty');
  assertEqual(loaded.migratedLegacy, false, 'placeholder must not migrate as real plan');
  assertEqual(loaded.state.plans.length, 0, 'no fake plan should be created');
  assertEqual(loaded.state.activePlanId, null, 'activePlanId should be null');
  assertEqual(loaded.state.activeSchedule, null, 'activeSchedule should be null');
});

// 2. Legacy real schedule migration
test('Legacy real custom schedule migrates safely once preserving metadata', () => {
  store.clear();
  const realLegacy: WeeklySchedule = {
    ...buildWeek4PresetSchedule('2026-12-20T10:00:00.000Z'),
    days: buildWeek4PresetSchedule('2026-12-20T10:00:00.000Z').days.map((d) =>
      d.day === 'wed'
        ? { ...d, title: 'Custom Track 6x400m', details: '6x400m fast · 40 min' }
        : d
    ),
  };
  store.set('exactrun_weekly_schedule_v1', JSON.stringify(realLegacy));

  const first = loadUnifiedScheduleState('user_legacy');
  assertEqual(first.migratedLegacy, true, 'real legacy schedule should migrate');
  assertEqual(first.state.plans.length, 1, 'exactly one migrated plan expected');
  assertEqual(first.state.activePlanId, WEEK_4_PRESET_PLAN_ID, 'preset should use stable ID');
  const wed = first.state.activeSchedule ? getScheduleDayByKey(first.state.activeSchedule, 'wed') : null;
  assertEqual(wed?.title, 'Custom Track 6x400m', 'custom workout title must survive migration');
  assertEqual(parseScheduleDurationMin(wed!), 40, 'duration parsed from legacy details');

  // Delete migrated plan, then reload — must NOT re-import legacy schedule!
  const deleted = deletePlanFromUnifiedState(first.state, WEEK_4_PRESET_PLAN_ID);
  persistUnifiedScheduleState('user_legacy', deleted.nextState);
  const second = loadUnifiedScheduleState('user_legacy');
  assertEqual(second.migratedLegacy, false, 'legacy migration must run only once per scope');
  assertEqual(second.state.plans.length, 0, 'deleted migrated plan must not resurrect');
  assertEqual(second.state.activeSchedule, null, 'schedule stays cleared after delete');
});

// 3. Profile -> AI Coach -> Home synchronization
test('Profile -> AI Coach -> Home sync and edit without duplicates', () => {
  store.clear();
  const empty: UnifiedScheduleState = {
    plans: [],
    activePlanId: null,
    activeWeekNumber: 1,
    activeSchedule: null,
  };

  const draft: WeeklySchedule = {
    days: createDefaultScheduleDays().map((d) =>
      d.day === 'thu'
        ? { ...d, title: 'Hill Repeats', type: 'intervals', details: '35 min · 4.5 km hills' }
        : d
    ),
    updatedAtIso: '2026-12-24T07:00:00.000Z',
    presetName: null,
  };

  const created = applyProfileScheduleEdit(empty, draft, '2026-12-24T07:00:00.000Z');
  assertEqual(created.nextState.plans.length, 1, 'Profile save creates 1 unified plan');
  assertEqual(created.changedPlan.id, PROFILE_CUSTOM_PLAN_ID, 'uses stable custom plan ID');
  assertEqual(created.nextState.activePlanId, PROFILE_CUSTOM_PLAN_ID, 'custom plan becomes active');

  const homeThu = getScheduleDayByKey(created.nextState.activeSchedule!, 'thu');
  assertEqual(homeThu.title, 'Hill Repeats', 'Home sees Profile edit');
  assertEqual(parseScheduleDurationMin(homeThu), 35, 'Home sees parsed duration');
  assertEqual(parseScheduleDistanceKm(homeThu), 4.5, 'Home sees parsed distance');

  // Edit again in Profile — MUST update the exact same plan without creating duplicates
  const editedDraft: WeeklySchedule = {
    ...created.nextState.activeSchedule!,
    days: created.nextState.activeSchedule!.days.map((d) =>
      d.day === 'thu'
        ? { ...d, title: 'Tempo Progression', type: 'tempo', details: '40 min · 6.0 km steady' }
        : d
    ),
  };
  const edited = applyProfileScheduleEdit(created.nextState, editedDraft, '2026-12-24T07:30:00.000Z');
  assertEqual(edited.nextState.plans.length, 1, 'editing Profile schedule must not duplicate plans');
  assertEqual(edited.changedPlan.id, PROFILE_CUSTOM_PLAN_ID, 'plan ID preserved across edits');
  assertEqual(
    edited.changedPlan.sessions.find((s) => s.day === 'thu')?.title,
    'Tempo Progression',
    'AI Coach session updated in place'
  );
  assertEqual(
    getScheduleDayByKey(edited.nextState.activeSchedule!, 'thu').title,
    'Tempo Progression',
    'Home reflects updated title immediately'
  );
});

// 4. AI Coach -> Profile -> Home synchronization + single active plan invariant
test('AI Coach approval -> Profile -> Home sync without conflicting active plans', () => {
  store.clear();
  const initial = loadUnifiedScheduleState('user_coach').state;
  const plan = createSampleCoachPlan('plan_5k_a', '2026-12-24T08:00:00.000Z');

  const { nextState, approvedPlan } = approveAndActivateCoachPlan(
    initial,
    plan,
    1,
    '2026-12-24T08:05:00.000Z'
  );
  assertEqual(approvedPlan.status, 'approved', 'plan becomes approved');
  assertEqual(nextState.plans.length, 1, 'one plan saved');
  assertEqual(nextState.activePlanId, 'plan_5k_a', 'newly approved plan is active');
  assertEqual(nextState.activeSchedule?.sourcePlanId, 'plan_5k_a', 'active schedule points to approved plan');
  assertEqual(
    getScheduleDayByKey(nextState.activeSchedule!, 'thu').title,
    'Threshold Intervals',
    'Profile & Home receive Thursday workout from AI Coach'
  );

  // Switch active week to Week 2 — no duplicate plan created
  const week2State = activatePlanWeek(nextState, 'plan_5k_a', 2, '2026-12-24T08:10:00.000Z');
  assertEqual(week2State.plans.length, 1, 'switching active week must not duplicate plan');
  assertEqual(week2State.activeWeekNumber, 2, 'activeWeekNumber updated');
  assertEqual(
    getScheduleDayByKey(week2State.activeSchedule!, 'tue').title,
    'Week 2 Easy Run',
    'Home & Profile show Week 2 sessions'
  );
  assertEqual(
    getScheduleDayByKey(week2State.activeSchedule!, 'thu').type,
    'rest',
    'unscheduled days in Week 2 map to Rest Day cleanly'
  );

  // Edit active plan from AI Coach (e.g., adaptive adjustment)
  const tweaked = {
    ...week2State.plans[0],
    updatedAtIso: '2026-12-24T08:15:00.000Z',
    sessions: week2State.plans[0].sessions.map((s) =>
      s.id === 'plan_5k_a_w2_tue' ? { ...s, title: 'Easy Shakeout (Adjusted)', durationMin: 25 } : s
    ),
  };
  const updated = updatePlanInUnifiedState(week2State, tweaked);
  assertEqual(
    getScheduleDayByKey(updated.nextState.activeSchedule!, 'tue').title,
    'Easy Shakeout (Adjusted)',
    'AI Coach edit immediately updates active schedule on Home & Profile'
  );
});

// 5. Completion & Undo synchronization across all 3 surfaces
test('Done and Undo sync cleanly across Home, Profile, and AI Coach', () => {
  store.clear();
  const plan = createSampleCoachPlan('plan_sync_done', '2026-12-24T09:00:00.000Z');
  const { nextState: active } = approveAndActivateCoachPlan(
    { plans: [], activePlanId: null, activeWeekNumber: 1, activeSchedule: null },
    plan,
    1,
    '2026-12-24T09:00:00.000Z'
  );

  // Mark Thursday done from Home
  const doneRes = setWorkoutCompletionInUnifiedState(active, {
    day: 'thu',
    dateKey: '2026-12-24',
    status: 'completed',
    nowIso: '2026-12-24T10:30:00.000Z',
  });
  const coachThu = doneRes.changedPlan?.sessions.find((s) => s.day === 'thu' && s.weekNumber === 1);
  const homeThu = getScheduleDayByKey(doneRes.nextState.activeSchedule!, 'thu');
  assertEqual(coachThu?.status, 'completed', 'AI Coach sees completion from Home');
  assertEqual(coachThu?.completedDateKey, '2026-12-24', 'local date key saved on session');
  assertEqual(homeThu.status, 'completed', 'Home sees completed status');
  assertEqual(homeThu.completedAtIso, '2026-12-24T10:30:00.000Z', 'timestamp preserved');

  // Editing title in Profile must preserve completion history!
  const profileEdited = applyProfileScheduleEdit(
    doneRes.nextState,
    {
      ...doneRes.nextState.activeSchedule!,
      days: doneRes.nextState.activeSchedule!.days.map((d) =>
        d.day === 'thu' ? { ...d, title: 'Threshold Intervals (Track)' } : d
      ),
    },
    '2026-12-24T11:00:00.000Z'
  );
  assertEqual(
    getScheduleDayByKey(profileEdited.nextState.activeSchedule!, 'thu').status,
    'completed',
    'Profile edit preserves completion status'
  );

  // Undo from Home clears completion everywhere
  const undone = setWorkoutCompletionInUnifiedState(profileEdited.nextState, {
    day: 'thu',
    dateKey: '2026-12-24',
    status: 'upcoming',
    nowIso: '2026-12-24T11:05:00.000Z',
  });
  assertEqual(
    undone.changedPlan?.sessions.find((s) => s.day === 'thu' && s.weekNumber === 1)?.status,
    'upcoming',
    'AI Coach reflects Undo'
  );
  assertEqual(
    getScheduleDayByKey(undone.nextState.activeSchedule!, 'thu').completedAtIso ?? null,
    null,
    'completedAtIso cleared on Undo'
  );
});

// 6. Local-date rollover & 7-day calendar alignment
test('Local-date rollover advances calendar week cleanly while keeping history', () => {
  const weekDays = buildLocalWeekDays('2026-12-24'); // Thu Dec 24, 2026
  assertEqual(weekDays.length, 7, 'week strip must have 7 days');
  assertEqual(weekDays[0].dateKey, '2026-12-21', 'Monday of week is Dec 21');
  assertEqual(weekDays[3].isToday, true, 'Thursday Dec 24 marked as today');
  assertEqual(getDayKeyForLocalDateKey('2026-12-24'), 'thu', 'day key matches local Thursday');

  const completedDay = {
    day: 'thu' as const,
    type: 'easy' as const,
    title: 'Easy Run',
    details: '30 min',
    status: 'completed' as const,
    completedAtIso: '2026-12-24T09:00:00.000Z',
    completedDateKey: '2026-12-24',
  };
  assertEqual(
    getEffectiveDayStatus(completedDay, '2026-12-26', 'weekly'),
    'completed',
    'same week stays completed'
  );
  assertEqual(
    getEffectiveDayStatus(completedDay, '2026-12-28', 'weekly'),
    'upcoming',
    'next local week (Mon Dec 28) rolls over weekly display to upcoming'
  );
  assertEqual(
    completedDay.completedAtIso,
    '2026-12-24T09:00:00.000Z',
    'historical completedAtIso remains untouched'
  );
});

// 7. Refresh persistence, cloud reconciliation & account isolation
test('Account isolation, refresh reload, and cloud schedule reconciliation', () => {
  store.clear();
  const planA = createSampleCoachPlan('plan_user_a', '2026-12-24T08:00:00.000Z');
  const stateA = approveAndActivateCoachPlan(
    { plans: [], activePlanId: null, activeWeekNumber: 1, activeSchedule: null },
    planA,
    1,
    '2026-12-24T08:00:00.000Z'
  ).nextState;
  persistUnifiedScheduleState('uid_alice', stateA);

  // Bob must see empty state, NOT Alice's plan
  const bobLoaded = loadUnifiedScheduleState('uid_bob');
  assertEqual(bobLoaded.state.plans.length, 0, 'Bob must not see Alice plans');
  assertEqual(bobLoaded.state.activeSchedule, null, 'Bob must not see Alice schedule');

  // Guest must also be isolated from Alice
  const guestLoaded = loadUnifiedScheduleState(null);
  assertEqual(guestLoaded.state.plans.length, 0, 'Guest must not see Alice plans');

  // Alice reloads cleanly after refresh
  const aliceReloaded = loadUnifiedScheduleState('uid_alice');
  assertEqual(aliceReloaded.state.activePlanId, 'plan_user_a', 'Alice plan survives refresh');

  // Cloud brings a newer schedule edit for Alice -> reconciles into Alice's plan cleanly
  const newerCloudSchedule: WeeklySchedule = {
    ...aliceReloaded.state.activeSchedule!,
    updatedAtIso: '2026-12-24T12:00:00.000Z',
    days: aliceReloaded.state.activeSchedule!.days.map((d) =>
      d.day === 'tue' ? { ...d, title: 'Cloud Updated Easy Run', status: 'completed', completedDateKey: '2026-12-24' } : d
    ),
  };
  const reconciled = reconcileUnifiedSchedule(aliceReloaded.state.plans, newerCloudSchedule);
  assertEqual(reconciled.plans.length, 1, 'cloud reconciliation must not duplicate');
  assertEqual(
    reconciled.plans[0].sessions.find((s) => s.day === 'tue' && s.weekNumber === 1)?.title,
    'Cloud Updated Easy Run',
    'newer cloud day edit folds back into canonical plan'
  );
  assertEqual(
    reconciled.plans[0].sessions.find((s) => s.day === 'tue' && s.weekNumber === 1)?.status,
    'completed',
    'newer cloud completion folds back into canonical plan'
  );
});

// 8. Deleting active vs inactive plans
test('Deleting inactive preserves active; deleting active promotes next or clears to empty', () => {
  const plan1 = createSampleCoachPlan('plan_one', '2026-12-24T08:00:00.000Z');
  const plan2 = createSampleCoachPlan('plan_two', '2026-12-24T09:00:00.000Z');

  let state = approveAndActivateCoachPlan(
    { plans: [], activePlanId: null, activeWeekNumber: 1, activeSchedule: null },
    plan1,
    1,
    '2026-12-24T08:00:00.000Z'
  ).nextState;
  state = approveAndActivateCoachPlan(state, plan2, 1, '2026-12-24T09:00:00.000Z').nextState;
  assertEqual(state.activePlanId, 'plan_two', 'plan_two is active');
  assertEqual(state.plans.length, 2, 'two plans exist');

  // Delete inactive plan_one -> plan_two stays active
  const delInactive = deletePlanFromUnifiedState(state, 'plan_one');
  assertEqual(delInactive.deletedActivePlan, false, 'deleted plan was inactive');
  assertEqual(delInactive.nextState.activePlanId, 'plan_two', 'plan_two remains active');
  assertEqual(delInactive.nextState.plans.length, 1, 'one plan remains');

  // Add plan_one back, delete active plan_two -> promotes plan_one
  const bothAgain = approveAndActivateCoachPlan(
    approveAndActivateCoachPlan(delInactive.nextState, plan1, 1, '2026-12-24T09:05:00.000Z').nextState,
    plan2,
    1,
    '2026-12-24T09:10:00.000Z'
  ).nextState;
  const delActive = deletePlanFromUnifiedState(bothAgain, 'plan_two', '2026-12-24T09:15:00.000Z');
  assertEqual(delActive.deletedActivePlan, true, 'detected deletion of active plan');
  assertEqual(delActive.promotedPlan?.id, 'plan_one', 'plan_one promoted to active');
  assertEqual(delActive.nextState.activePlanId, 'plan_one', 'activePlanId updated');
  assertEqual(delActive.nextState.activeSchedule?.sourcePlanId, 'plan_one', 'activeSchedule re-projected');

  // Delete final remaining plan -> clean empty state
  const delFinal = deletePlanFromUnifiedState(delActive.nextState, 'plan_one');
  assertEqual(delFinal.deletedActivePlan, true, 'last active plan deleted');
  assertEqual(delFinal.promotedPlan, null, 'no plan left to promote');
  assertEqual(delFinal.nextState.activePlanId, null, 'activePlanId cleared');
  assertEqual(delFinal.nextState.activeSchedule, null, 'activeSchedule cleared');
  assertEqual(delFinal.nextState.plans.length, 0, 'plans array empty');
});

console.log(`\nUnified Schedule Suite completed: ${passed} passed, 0 failed.`);
