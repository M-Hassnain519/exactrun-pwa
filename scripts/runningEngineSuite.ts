import { AntiDriftProcessor } from '../src/utils/gpsAccuracyEngine.ts';
import {
  DEFAULT_FREE_GOAL,
  buildDistanceGoal,
  buildIntervalsGoal,
  buildTargetPaceGoal,
  buildTimeGoal,
  computeLiveGoalProgress,
  sanitizeGoalConfig,
  type IntervalLiveState,
} from '../src/utils/goalMode.ts';
import {
  COACHING_COOLDOWN_MS,
  INITIAL_WARMUP_SEC,
  MIN_STABLE_DURATION_MS,
  PACE_COACH_MESSAGES,
  PRIORITY_CUE_SUPPRESSION_MS,
  PaceCoachController,
  classifyPaceZone,
} from '../src/utils/paceCoaching.ts';
import {
  formatDurationForSpeech,
  formatPaceForSpeech,
} from '../src/utils/feedback.ts';
import {
  computeInterpolatedSplitMark,
  deriveHalfKmSplitsFallback,
  getRunHalfKmSplits,
} from '../src/utils/splits.ts';
import {
  ACTIVE_SESSION_KEY,
  RESTORE_MAX_OFFLINE_GAP_MS,
  computeRestoredTiming,
  loadActiveRunSession,
  saveActiveRunSession,
} from '../src/utils/activeSession.ts';
import { loadRunHistory, saveRunRecord } from '../src/utils/storage.ts';
import {
  getNextSecondTickDelayMs,
  getWatchdogBackoffMs,
  sanitizeAltitude,
  sanitizeDopplerSpeed,
  sanitizeHeading,
  shouldPersistRoutineSnapshot,
  shouldRestartWatchdog,
  shouldRunGpsWatch,
  shouldStopWatchOnBackground,
} from '../src/utils/gpsLifecycle.ts';
import type { RunRecord } from '../src/types/run.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`${msg} (actual=${String(actual)}, expected=${String(expected)})`);
  }
}

// Install in-memory localStorage mock for pure Node/tsx execution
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

const results: string[] = [];
function test(name: string, fn: () => void): void {
  fn();
  results.push(`PASS: ${name}`);
}

const M_LAT = 111_320;
const BASE_LAT = 31.5204;
const BASE_LNG = 74.3587;
const offsetNorth = (meters: number) => ({
  lat: BASE_LAT + meters / M_LAT,
  lng: BASE_LNG,
});

// 1. Run Modes
test('Mode 1: Free Run config & progress', () => {
  assertEqual(DEFAULT_FREE_GOAL.mode, 'free', 'Free mode mismatch');
  assertEqual(
    computeLiveGoalProgress({
      goal: DEFAULT_FREE_GOAL,
      distanceMeters: 1500,
      elapsedSec: 500,
      avgPaceSecPerKm: 333,
    }),
    null,
    'Free run should not display goal progress'
  );
  assertEqual(sanitizeGoalConfig(null).mode, 'free', 'Null goal falls back to free');
});

test('Mode 2: 2 km Benchmark & custom distance target', () => {
  const bench2k = buildDistanceGoal(2);
  assertEqual(bench2k.mode, 'distance', 'mode');
  assertEqual(bench2k.targetDistanceKm, 2, 'targetDistanceKm');

  const mid = computeLiveGoalProgress({
    goal: bench2k,
    distanceMeters: 1200,
    elapsedSec: 360,
    avgPaceSecPerKm: 300,
  });
  assert(mid !== null && !mid.isTargetCompleted, 'Should not be completed at 1.2 km');
  assertEqual(mid!.progressPct, 60, 'Expected 60% progress');

  const done = computeLiveGoalProgress({
    goal: bench2k,
    distanceMeters: 2005,
    elapsedSec: 602,
    avgPaceSecPerKm: 300,
  });
  assert(done !== null && done.isTargetCompleted, 'Should complete at >= 2.0 km');

  // Custom clamping
  assertEqual(buildDistanceGoal(0.05).targetDistanceKm, 0.2, 'Min clamp 0.2 km');
  assertEqual(buildDistanceGoal(999).targetDistanceKm, 200, 'Max clamp 200 km');
});

test('Mode 3: Intervals Training work/rest/done + pause/resume state', () => {
  const intervals = buildIntervalsGoal({
    rounds: 3,
    workDistanceMeters: 500,
    restDurationSec: 60,
  });
  assertEqual(intervals.mode, 'intervals', 'mode');
  assertEqual(intervals.intervalRounds, 3, 'rounds');
  assertEqual(intervals.targetDistanceKm, 1.5, 'total work km');

  let state: IntervalLiveState = {
    phase: 'work',
    round: 1,
    totalRounds: 3,
    phaseStartDistM: 0,
    phaseStartElapsedSec: 0,
  };

  const workProg = computeLiveGoalProgress({
    goal: intervals,
    distanceMeters: 250,
    elapsedSec: 75,
    avgPaceSecPerKm: 300,
    intervalState: state,
  });
  assertEqual(workProg?.intervalPhase, 'work', 'phase work');
  assertEqual(workProg?.progressPct, 50, '50% work done');

  // Enter rest after round 1 at 500m / 150s (and pause 30s — elapsedSec frozen at 180s)
  state = {
    phase: 'rest',
    round: 1,
    totalRounds: 3,
    phaseStartDistM: 500,
    phaseStartElapsedSec: 150,
  };
  const restProg = computeLiveGoalProgress({
    goal: intervals,
    distanceMeters: 500,
    elapsedSec: 180,
    avgPaceSecPerKm: 300,
    intervalState: state,
  });
  assertEqual(restProg?.intervalPhase, 'rest', 'phase rest');
  assertEqual(restProg?.progressPct, 50, '50% rest done (paused time excluded)');
  assertEqual(restProg?.rightLabel, '30s left', 'rest remaining label');

  // Final done state
  state = {
    phase: 'done',
    round: 3,
    totalRounds: 3,
    phaseStartDistM: 1500,
    phaseStartElapsedSec: 600,
  };
  const doneProg = computeLiveGoalProgress({
    goal: intervals,
    distanceMeters: 1550,
    elapsedSec: 620,
    avgPaceSecPerKm: 300,
    intervalState: state,
  });
  assert(doneProg !== null && doneProg.isTargetCompleted, 'Intervals completed');
});

test('Mode 4: Tempo / Race (target_pace & time goals)', () => {
  const tempoDist = buildTargetPaceGoal({
    targetDistanceKm: 5,
    targetDurationSec: 1500,
    targetPaceSecPerKm: 300,
  });
  assertEqual(tempoDist.mode, 'target_pace', 'mode');
  const ahead = computeLiveGoalProgress({
    goal: tempoDist,
    distanceMeters: 2500,
    elapsedSec: 720,
    avgPaceSecPerKm: 288,
  });
  assertEqual(ahead?.aheadBehindState, 'ahead', 'ahead state');
  assertEqual(ahead?.progressPct, 50, '50% progress');
  assert(!ahead?.isTargetCompleted, 'not completed at 2.5km');

  const behind = computeLiveGoalProgress({
    goal: tempoDist,
    distanceMeters: 5000,
    elapsedSec: 1600,
    avgPaceSecPerKm: 320,
  });
  assertEqual(behind?.aheadBehindState, 'behind', 'behind state');
  assert(behind?.isTargetCompleted, 'completed at 5.0km');

  const openTempo = buildTargetPaceGoal({
    targetDistanceKm: null,
    targetDurationSec: null,
    targetPaceSecPerKm: 330,
  });
  const onPace = computeLiveGoalProgress({
    goal: openTempo,
    distanceMeters: 1000,
    elapsedSec: 332,
    avgPaceSecPerKm: 332,
  });
  assertEqual(onPace?.aheadBehindState, 'on_pace', 'on_pace tolerance +-3s');
  assert(!onPace?.isTargetCompleted, 'open tempo never auto-completes');

  const timeGoal = buildTimeGoal(20);
  assertEqual(timeGoal.targetDurationSec, 1200, '20 min = 1200s');
  const timeDone = computeLiveGoalProgress({
    goal: timeGoal,
    distanceMeters: 3000,
    elapsedSec: 1200,
    avgPaceSecPerKm: 400,
  });
  assert(timeDone?.isTargetCompleted, 'time goal completes at 1200s');
});

// 2. Splits & Partial Splits
test('Splits: monotonic interpolation, rapid crossing clamping & fallback', () => {
  // Normal interpolation across 1000m mark
  const s1 = computeInterpolatedSplitMark({
    markMeters: 1000,
    prevDistMeters: 990,
    newDistMeters: 1010,
    prevElapsedSec: 297,
    nowElapsedSec: 303,
    lastSplitElapsedSec: 0,
  });
  assertEqual(s1.markElapsedSec, 300, 'Midpoint crossing should be 300s');
  assertEqual(s1.splitDurationSec, 300, 'First split duration 300s');

  // Rapid crossing where nowElapsedSec - lastSplitElapsedSec < 1s must NOT exceed nowElapsedSec
  const sTight = computeInterpolatedSplitMark({
    markMeters: 1000,
    prevDistMeters: 998,
    newDistMeters: 1002,
    prevElapsedSec: 300.0,
    nowElapsedSec: 300.4,
    lastSplitElapsedSec: 300.0,
  });
  assert(
    sTight.markElapsedSec <= 300.4,
    `markElapsedSec (${sTight.markElapsedSec}) must not exceed nowElapsedSec (300.4)`
  );
  assert(sTight.splitDurationSec >= 1, 'splitDurationSec floor is 1s');

  // Batch catch-up across 2 splits
  const b1 = computeInterpolatedSplitMark({
    markMeters: 500,
    prevDistMeters: 0,
    newDistMeters: 1050,
    prevElapsedSec: 0,
    nowElapsedSec: 315,
    lastSplitElapsedSec: 0,
  });
  const b2 = computeInterpolatedSplitMark({
    markMeters: 1000,
    prevDistMeters: 0,
    newDistMeters: 1050,
    prevElapsedSec: 0,
    nowElapsedSec: 315,
    lastSplitElapsedSec: b1.markElapsedSec,
  });
  assertEqual(Math.round(b1.markElapsedSec), 150, 'First 500m catch-up');
  assertEqual(Math.round(b2.markElapsedSec), 300, 'Second 500m catch-up');
  assert(b2.markElapsedSec > b1.markElapsedSec, 'Strictly monotonic');

  // Legacy 500m fallback derivation
  const derived = deriveHalfKmSplitsFallback([
    { kmIndex: 1, splitDurationSec: 300, cumulativeDurationSec: 300, paceSecPerKm: 300 },
    {
      kmIndex: 2,
      splitDurationSec: 180,
      cumulativeDurationSec: 480,
      paceSecPerKm: 300,
      isPartial: true,
      partialDistanceKm: 0.6,
    },
  ]);
  assertEqual(derived.length, 4, '1km + 0.6km partial -> 4 half-km splits');
  assertEqual(derived[3].isPartial, true, 'last derived split is partial');
  assertEqual(derived[3].partialDistanceKm, 0.1, 'remaining partial 0.1 km');

  const native = [{ kmIndex: 1, splitDurationSec: 148, cumulativeDurationSec: 148, paceSecPerKm: 296 }];
  assertEqual(getRunHalfKmSplits({ splits: [], splits500m: native }), native, 'Prefer native 500m');
});

// 3. Very short run & weak GPS signal recovery
test('Very short run (<50m) has no avg pace; weak GPS signal loss recovers cleanly', () => {
  const proc = new AntiDriftProcessor();
  const t0 = 1_760_000_000_000;
  for (let i = 0; i <= 10; i++) {
    proc.processReading(offsetNorth(i * 3).lat, BASE_LNG, 5, t0 + i * 1000, { speed: 3 });
  }
  assert(proc.getDistanceMeters() < 50, 'Distance should be < 50m');
  assertEqual(proc.getDynamicAvgPaceSecPerKm(), null, 'No avg pace below 50m');

  // Weak GPS (acc=45m) rejected without corrupting anchor, then recovers cleanly
  const distBeforeWeak = proc.getDistanceMeters();
  for (let i = 11; i <= 16; i++) {
    const res = proc.processReading(offsetNorth(i * 3 + 50).lat, BASE_LNG, 45, t0 + i * 1000);
    assert(!res.accepted && res.rejectionReason === 'weak_signal', 'Weak fix must be rejected');
  }
  assertEqual(proc.getDistanceMeters(), distBeforeWeak, 'Weak fixes add 0m');

  const rec = proc.processReading(offsetNorth(17 * 3).lat, BASE_LNG, 5, t0 + 17 * 1000, { speed: 3 });
  assert(rec.accepted, 'Strong fix recovers cleanly');
  assert(rec.totalDistanceMeters > distBeforeWeak, 'Recovery resumes distance accumulation');
});

// 4. Pause & Resume keeps distance and avoids jump
test('Pause/Resume keeps distance, clears current pace & blocks pause jump', () => {
  const proc = new AntiDriftProcessor();
  const t0 = 1_760_000_000_000;
  for (let i = 0; i <= 25; i++) {
    proc.processReading(offsetNorth(i * 3).lat, BASE_LNG, 5, t0 + i * 1000, { speed: 3 });
  }
  const distAtPause = proc.getDistanceMeters();
  assert(distAtPause > 70, 'Pre-pause distance > 70m');

  proc.resetAnchorOnResume();
  assertEqual(proc.getDistanceMeters(), distAtPause, 'Pause preserves total distance');
  assertEqual(proc.getCurrentPaceSecPerKm(t0 + 120_000), null, 'Pause clears stale current pace');

  // Teleport 200m away during pause -> re-anchors as first post-resume point with 0m added!
  const afterResume = proc.processReading(offsetNorth(275).lat, BASE_LNG, 5, t0 + 125_000, { speed: 3 });
  assert(afterResume.accepted, 'First point after resume becomes new anchor');
  assertEqual(afterResume.deltaMeters, 0, 'Pause gap must NOT credit distance');
  assertEqual(proc.getDistanceMeters(), distAtPause, 'Total distance unchanged across pause teleport');
});

// 5. Continuous Spoken Pace Coaching (Tempo / Race)
test('PaceCoachController: zones, hysteresis, warmup, pause, GPS loss, cooldown, exact copy', () => {
  const coach = new PaceCoachController();
  const goal = { mode: 'target_pace' as const, targetPaceSecPerKm: 360 }; // 6:00/km

  // Hysteresis check
  assertEqual(classifyPaceZone(354, 360, null), 'ahead', '-6s is ahead');
  assertEqual(classifyPaceZone(366, 360, null), 'behind', '+6s is behind');
  assertEqual(classifyPaceZone(364, 360, 'behind'), 'behind', 'Hysteresis holds behind at +4s');
  assertEqual(classifyPaceZone(363, 360, 'behind'), 'on_target', 'Exits to on_target at +3s');

  // Ineligible mode
  assertEqual(
    coach.evaluate({
      nowMs: 20_000,
      goal: { mode: 'free', targetPaceSecPerKm: null },
      currentPaceSecPerKm: 390,
      movingElapsedSec: 30,
      isPaused: false,
      isAutoPaused: false,
      isGpsReliable: true,
      isSpeechBusy: false,
    }).reason,
    'ineligible_mode',
    'Free mode ineligible'
  );

  // Warmup suppression
  assertEqual(
    coach.evaluate({
      nowMs: 10_000,
      goal,
      currentPaceSecPerKm: 390,
      movingElapsedSec: INITIAL_WARMUP_SEC - 1,
      isPaused: false,
      isAutoPaused: false,
      isGpsReliable: true,
      isSpeechBusy: false,
    }).reason,
    'warmup',
    'Warmup suppresses coaching'
  );

  // Initial on-target does NOT announce
  const tStart = 20_000;
  coach.evaluate({
    nowMs: tStart,
    goal,
    currentPaceSecPerKm: 360,
    movingElapsedSec: 20,
    isPaused: false,
    isAutoPaused: false,
    isGpsReliable: true,
    isSpeechBusy: false,
  });
  assertEqual(
    coach.evaluate({
      nowMs: tStart + MIN_STABLE_DURATION_MS + 100,
      goal,
      currentPaceSecPerKm: 360,
      movingElapsedSec: 28,
      isPaused: false,
      isAutoPaused: false,
      isGpsReliable: true,
      isSpeechBusy: false,
    }).reason,
    'initial_on_target',
    'No initial on-target announcement'
  );

  // Behind pace stabilizes after 8s -> announces exact phrase
  const tB = 40_000;
  assertEqual(
    coach.evaluate({
      nowMs: tB,
      goal,
      currentPaceSecPerKm: 380,
      movingElapsedSec: 40,
      isPaused: false,
      isAutoPaused: false,
      isGpsReliable: true,
      isSpeechBusy: false,
    }).reason,
    'stabilizing',
    'Starts stabilizing behind'
  );
  const behindDecision = coach.evaluate({
    nowMs: tB + MIN_STABLE_DURATION_MS,
    goal,
    currentPaceSecPerKm: 380,
    movingElapsedSec: 48,
    isPaused: false,
    isAutoPaused: false,
    isGpsReliable: true,
    isSpeechBusy: false,
  });
  assertEqual(behindDecision.shouldAnnounce, true, 'Announces behind after 8s stable');
  assertEqual(behindDecision.message, PACE_COACH_MESSAGES.behind, 'Exact behind phrase');
  coach.markAnnounced('behind', tB + MIN_STABLE_DURATION_MS);

  // Same zone does not repeat
  assertEqual(
    coach.evaluate({
      nowMs: tB + 40_000,
      goal,
      currentPaceSecPerKm: 385,
      movingElapsedSec: 80,
      isPaused: false,
      isAutoPaused: false,
      isGpsReliable: true,
      isSpeechBusy: false,
    }).reason,
    'same_zone',
    'Never repeats same zone'
  );

  // Cooldown suppresses immediate recovery
  const tOn = tB + MIN_STABLE_DURATION_MS + 2_000;
  coach.evaluate({
    nowMs: tOn,
    goal,
    currentPaceSecPerKm: 360,
    movingElapsedSec: 50,
    isPaused: false,
    isAutoPaused: false,
    isGpsReliable: true,
    isSpeechBusy: false,
  });
  assertEqual(
    coach.evaluate({
      nowMs: tOn + MIN_STABLE_DURATION_MS,
      goal,
      currentPaceSecPerKm: 360,
      movingElapsedSec: 58,
      isPaused: false,
      isAutoPaused: false,
      isGpsReliable: true,
      isSpeechBusy: false,
    }).reason,
    'cooldown',
    'Respects 25s cooldown'
  );

  // After cooldown -> announces on_target exact phrase
  const onTargetDecision = coach.evaluate({
    nowMs: tB + MIN_STABLE_DURATION_MS + COACHING_COOLDOWN_MS,
    goal,
    currentPaceSecPerKm: 360,
    movingElapsedSec: 73,
    isPaused: false,
    isAutoPaused: false,
    isGpsReliable: true,
    isSpeechBusy: false,
  });
  assertEqual(onTargetDecision.shouldAnnounce, true, 'Announces on_target after cooldown');
  assertEqual(onTargetDecision.message, PACE_COACH_MESSAGES.on_target, 'Exact on_target phrase');
  coach.markAnnounced('on_target', tB + MIN_STABLE_DURATION_MS + COACHING_COOLDOWN_MS);

  // Priority cue suppresses coaching for 8s
  const tPri = tB + MIN_STABLE_DURATION_MS + COACHING_COOLDOWN_MS + 30_000;
  coach.markPriorityCue(tPri);
  assertEqual(
    coach.evaluate({
      nowMs: tPri + PRIORITY_CUE_SUPPRESSION_MS - 100,
      goal,
      currentPaceSecPerKm: 340,
      movingElapsedSec: 100,
      isPaused: false,
      isAutoPaused: false,
      isGpsReliable: true,
      isSpeechBusy: false,
    }).reason,
    'priority_suppressed',
    'Priority cue suppression works'
  );

  // Speech busy yields cleanly
  const tAhead = tPri + PRIORITY_CUE_SUPPRESSION_MS + 1000;
  coach.evaluate({
    nowMs: tAhead,
    goal,
    currentPaceSecPerKm: 340,
    movingElapsedSec: 110,
    isPaused: false,
    isAutoPaused: false,
    isGpsReliable: true,
    isSpeechBusy: false,
  });
  assertEqual(
    coach.evaluate({
      nowMs: tAhead + MIN_STABLE_DURATION_MS,
      goal,
      currentPaceSecPerKm: 340,
      movingElapsedSec: 118,
      isPaused: false,
      isAutoPaused: false,
      isGpsReliable: true,
      isSpeechBusy: true,
    }).reason,
    'speech_busy',
    'Yields when speech is busy'
  );

  // Clear speech busy -> announces ahead
  const aheadDec = coach.evaluate({
    nowMs: tAhead + MIN_STABLE_DURATION_MS + 500,
    goal,
    currentPaceSecPerKm: 340,
    movingElapsedSec: 118.5,
    isPaused: false,
    isAutoPaused: false,
    isGpsReliable: true,
    isSpeechBusy: false,
  });
  assertEqual(aheadDec.shouldAnnounce, true, 'Announces ahead once free');
  assertEqual(aheadDec.message, PACE_COACH_MESSAGES.ahead, 'Exact ahead phrase');

  // Speech formatting
  assertEqual(formatDurationForSpeech(305), '5 minutes 5 seconds', 'Duration speech');
  assertEqual(formatPaceForSpeech(360), '6 minutes per kilometer', 'Exact min pace speech');
  assertEqual(formatPaceForSpeech(null), null, 'Null pace speech');
});

// 6. Session Reliability: reload timing guard, corrupt session recovery, deduped save
test('Session reliability: reload timing caps long offline gaps, deduplicates saves', () => {
  const store = installMockLocalStorage();
  const now = Date.now();

  // Paused session keeps exact time
  const pausedTiming = computeRestoredTiming(
    {
      accumulatedActiveMs: 120_000,
      activeSegmentStartMs: now - 600_000,
      isPaused: true,
      isAutoPaused: false,
      savedAtMs: now - 600_000,
    },
    now
  );
  assertEqual(pausedTiming.elapsedSec, 120, 'Paused session excludes downtime');
  assertEqual(pausedTiming.activeSegmentStartMs, null, 'Paused segment start is null');

  // Brief unpaused reload (<= 30s) continues seamlessly
  const shortTiming = computeRestoredTiming(
    {
      accumulatedActiveMs: 100_000,
      activeSegmentStartMs: now - 15_000,
      isPaused: false,
      isAutoPaused: false,
      savedAtMs: now - 5_000,
    },
    now
  );
  assertEqual(shortTiming.wasCapped, false, 'Short reload not capped');
  assertEqual(shortTiming.elapsedSec, 115, 'Short reload preserves running time');

  // Long unpaused interruption (> 30s) caps at savedAtMs (no ghost elapsed time!)
  const longTiming = computeRestoredTiming(
    {
      accumulatedActiveMs: 100_000,
      activeSegmentStartMs: now - 1_200_000, // 20 min ago
      isPaused: false,
      isAutoPaused: false,
      savedAtMs: now - (RESTORE_MAX_OFFLINE_GAP_MS + 600_000), // saved 10m30s ago
    },
    now
  );
  assertEqual(longTiming.wasCapped, true, 'Long unpaused gap must be capped');
  assert(
    Math.abs(longTiming.elapsedSec - 670) < 1,
    `Expected ~670s capped moving time, got ${longTiming.elapsedSec}`
  );
  assertEqual(longTiming.activeSegmentStartMs, now, 'Restarts active segment cleanly at now');

  // Full snapshot save & load round-trip
  const proc = new AntiDriftProcessor();
  proc.processReading(BASE_LAT, BASE_LNG, 5, now - 20_000);
  proc.processReading(offsetNorth(10).lat, BASE_LNG, 5, now - 16_000);
  assert(
    saveActiveRunSession({
      version: 1,
      sessionId: 'run_reload_1',
      savedAtMs: now - 2_000,
      runStartIso: new Date(now - 20_000).toISOString(),
      targetKm: 2,
      goalConfig: buildDistanceGoal(2),
      goalTargetCompleted: false,
      isPaused: false,
      accumulatedActiveMs: 18_000,
      activeSegmentStartMs: now - 20_000,
      lastRecordedKm: 0,
      lastSplitElapsedSec: 0,
      splits: [],
      lastRecordedHalfKm: 0,
      lastHalfKmSplitElapsedSec: 0,
      splits500m: [],
      routeElevations: [210, 211],
      lastKnownPosition: { lat: offsetNorth(10).lat, lng: BASE_LNG, accuracy: 5, timestamp: now - 16_000 },
      processor: proc.exportSnapshot(),
    }),
    'Snapshot save should succeed'
  );
  const loaded = loadActiveRunSession();
  assert(loaded !== null && loaded.sessionId === 'run_reload_1', 'Reloaded session matches');
  assertEqual(loaded!.targetKm, 2, 'Goal target recovered');

  // Corrupt JSON safely discarded
  store.set(ACTIVE_SESSION_KEY, '{corrupt json');
  assertEqual(loadActiveRunSession(), null, 'Corrupt snapshot returns null');
  assert(!store.has(ACTIVE_SESSION_KEY), 'Corrupt snapshot cleaned up');

  // Repeated finish save produces EXACTLY one history record
  const rec: RunRecord = {
    id: 'run_dup_check_1',
    title: 'Morning 2 km Goal',
    dateIso: new Date().toISOString(),
    targetKm: 2,
    distanceKm: 2.012,
    durationSec: 605,
    avgPaceSecPerKm: 300.7,
    bestSplitPaceSecPerKm: 298,
    calories: 140,
    splits: [],
    route: [],
    filterStats: proc.getStats(),
  };
  saveRunRecord(rec);
  saveRunRecord(rec);
  saveRunRecord({ ...rec, title: 'Updated Title' });
  const history = loadRunHistory();
  assertEqual(history.length, 1, 'Repeated finish save must yield exactly 1 run record');
  assertEqual(history[0].id, 'run_dup_check_1', 'Preserved deterministic ID');
});

// 7. Phase 1A Lifecycle & Phase 1B Sanitizer Checks
test('Phase 1A/1B lifecycle, backoff, throttle, timer & sanitizers intact', () => {
  assertEqual(shouldRunGpsWatch('calibration', false), true, 'calibration active');
  assertEqual(shouldRunGpsWatch('live', false), true, 'live active');
  assertEqual(shouldRunGpsWatch('live', true), false, 'manual pause stops');
  assertEqual(shouldRunGpsWatch('history', false), false, 'history stops');
  assertEqual(shouldRunGpsWatch('ranks', false), false, 'ranks stops');
  assertEqual(shouldRunGpsWatch('profile', false), false, 'profile stops');
  assertEqual(shouldStopWatchOnBackground('live', false), false, 'live keeps bg tracking');
  assertEqual(shouldStopWatchOnBackground('calibration', false), true, 'calibration stops bg');
  assertEqual(getWatchdogBackoffMs(0), 15_000, 'backoff 15s');
  assertEqual(getWatchdogBackoffMs(1), 30_000, 'backoff 30s');
  assertEqual(getWatchdogBackoffMs(2), 60_000, 'backoff 60s');
  assertEqual(shouldRestartWatchdog(10_000, 0, 15_000, 0), false, 'healthy watch untouched');
  assertEqual(shouldPersistRoutineSnapshot(7_500, 0, true), true, 'dirty throttled flush');
  assertEqual(shouldPersistRoutineSnapshot(7_500, 0, false), false, 'clean skipped');
  assertEqual(getNextSecondTickDelayMs(250), 760, 'second aligned delay');
  assertEqual(sanitizeAltitude(12.3), 12.3, 'valid altitude');
  assertEqual(sanitizeAltitude(NaN), null, 'NaN altitude -> null');
  assertEqual(sanitizeDopplerSpeed(3.2), 3.2, 'valid Doppler speed');
  assertEqual(sanitizeDopplerSpeed(-1), null, 'negative Doppler speed -> null');
  assertEqual(sanitizeHeading(90), 90, 'valid heading');
  assertEqual(sanitizeHeading(360), null, '360 heading -> null');
});

for (const line of results) {
  console.log(line);
}
console.log(`RUNNING_ENGINE_SUITE_PASS (${results.length} tests)`);
