import assert from 'node:assert/strict';
import type { RunActivityType, RunRecord, SplitRecord } from '../src/types/run';
import { buildPublicProfileStats, DEFAULT_ATHLETE_PRIVACY } from '../src/utils/community';
import {
  computePersonalBests,
  formatPersonalBestDistance,
  formatPersonalBestTime,
  isEligibleForRunningPersonalBests,
} from '../src/utils/personalBests';
import {
  clearPendingSyncOps,
  deleteRunRecord,
  enqueueSyncOp,
  filterRunsByDeletedTombstones,
  getActiveRunStorageScope,
  loadDeletedRunTombstones,
  loadRunHistory,
  MAX_DELETED_RUN_TOMBSTONES,
  recoverRunsFromIndexedDBIfNeeded,
  replaceRunHistory,
  sanitizeDeletedRunTombstones,
  sanitizeRunRecord,
  saveDeletedRunTombstones,
  saveRunRecord,
  setActiveRunStorageScope,
} from '../src/utils/storage';

// --- In-memory localStorage mock for pure Node verification ---
const localStore = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (key: string) => localStore.get(key) ?? null,
  setItem: (key: string, value: string) => {
    localStore.set(key, String(value));
  },
  removeItem: (key: string) => {
    localStore.delete(key);
  },
  clear: () => {
    localStore.clear();
  },
};

// --- Minimal in-memory IndexedDB mock for recoverRunsFromIndexedDBIfNeeded ---
const idbStores = new Map<string, RunRecord[]>();

function installFakeIndexedDB(): void {
  const fakeIndexedDB = {
    open: (dbName: string) => {
      if (!idbStores.has(dbName)) {
        idbStores.set(dbName, []);
      }
      const req: {
        result: unknown;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
      } = {
        result: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      const fakeDb = {
        objectStoreNames: {
          contains: () => true,
        },
        createObjectStore: () => ({}),
        close: () => {},
        transaction: (_storeName: string, mode: 'readonly' | 'readwrite') => {
          const tx: {
            oncomplete: (() => void) | null;
            onerror: (() => void) | null;
            onabort: (() => void) | null;
            objectStore: () => unknown;
          } = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore: () => ({
              getAll: () => {
                const getReq: {
                  result: RunRecord[];
                  onsuccess: (() => void) | null;
                  onerror: (() => void) | null;
                } = {
                  result: [],
                  onsuccess: null,
                  onerror: null,
                };
                queueMicrotask(() => {
                  getReq.result = [...(idbStores.get(dbName) ?? [])];
                  getReq.onsuccess?.();
                });
                return getReq;
              },
              clear: () => {
                idbStores.set(dbName, []);
                if (mode === 'readwrite') {
                  queueMicrotask(() => tx.oncomplete?.());
                }
              },
              put: (item: RunRecord) => {
                const current = idbStores.get(dbName) ?? [];
                idbStores.set(dbName, [...current.filter((r) => r.id !== item.id), item]);
              },
            }),
          };
          return tx;
        },
      };
      req.result = fakeDb;
      queueMicrotask(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
  (globalThis as Record<string, unknown>).indexedDB = fakeIndexedDB;
}

installFakeIndexedDB();

function makeSplits(perKmSeconds: number[]): SplitRecord[] {
  return perKmSeconds.map((sec, idx) => ({
    kmIndex: idx + 1,
    splitDurationSec: sec,
    paceSecPerKm: sec,
    cumulativeDurationSec: perKmSeconds.slice(0, idx + 1).reduce((a, b) => a + b, 0),
    isPartial: false,
  }));
}

function makeRun(params: {
  id: string;
  dateIso: string;
  distanceKm: number;
  durationSec: number;
  splits?: SplitRecord[];
  activityType?: RunActivityType;
  syncStatus?: 'local' | 'pending' | 'synced';
  updatedAtIso?: string;
}): RunRecord {
  const avgPace = params.distanceKm > 0 ? Math.round(params.durationSec / params.distanceKm) : null;
  return {
    id: params.id,
    title: `Run ${params.id}`,
    dateIso: params.dateIso,
    updatedAtIso: params.updatedAtIso ?? params.dateIso,
    targetKm: null,
    distanceKm: params.distanceKm,
    durationSec: params.durationSec,
    avgPaceSecPerKm: avgPace,
    bestSplitPaceSecPerKm: avgPace,
    splits: params.splits ?? [],
    route: [],
    filterStats: {
      totalReadings: 20,
      rejectedAccuracy: 0,
      rejectedMicroJump: 0,
      rejectedSpeedSpike: 0,
      acceptedPoints: 20,
    },
    syncStatus: params.syncStatus ?? 'local',
    ...(params.activityType !== undefined ? { activityType: params.activityType } : {}),
  };
}

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  localStore.clear();
  idbStores.clear();
  setActiveRunStorageScope(null);
  clearPendingSyncOps();
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

async function main(): Promise<void> {
  // Dynamically import cloudSync after localStorage/indexedDB mocks are installed
  const { mergeRunLists } = await import('../src/utils/cloudSync');

  // 1. Deleting the 1 km PB holder promotes the next-best eligible run
  await test('1. Deleting 1 km PB holder promotes next-best eligible run', () => {
    const slowEarly = makeRun({
      id: 'run_1',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 3,
      durationSec: 960,
      splits: makeSplits([310, 325, 325]), // 1km = 310s, 2km = 635s
    });
    const motoRun = makeRun({
      id: 'run_moto',
      dateIso: '2026-12-05T08:00:00.000Z',
      distanceKm: 4,
      durationSec: 440,
      splits: makeSplits([105, 110, 112, 113]), // 1km = 105s, 2km = 215s
    });
    const nextBest = makeRun({
      id: 'run_2',
      dateIso: '2026-12-03T08:00:00.000Z',
      distanceKm: 3,
      durationSec: 840,
      splits: makeSplits([275, 280, 285]), // 1km = 275s, 2km = 555s
    });

    replaceRunHistory([slowEarly, nextBest, motoRun]);
    const before = computePersonalBests(loadRunHistory());
    assert.equal(before.summary.best1kmRunId, 'run_moto');
    assert.equal(before.summary.best1kmSec, 105);

    const remaining = deleteRunRecord('run_moto');
    const after = computePersonalBests(remaining);
    assert.equal(after.summary.best1kmRunId, 'run_2');
    assert.equal(after.summary.best1kmSec, 275);
    assert.equal(after.brokenPBsByRunId['run_moto'], undefined);
    assert.ok(after.brokenPBsByRunId['run_2']?.includes('best_1km'));
  });

  // 2. Deleting the 2 km PB holder promotes the next-best eligible run
  await test('2. Deleting 2 km PB holder promotes next-best eligible run', () => {
    const runA = makeRun({
      id: 'run_a',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 3,
      durationSec: 900,
      splits: makeSplits([290, 300, 310]), // 2km = 590s
    });
    const runB = makeRun({
      id: 'run_b',
      dateIso: '2026-12-02T08:00:00.000Z',
      distanceKm: 4,
      durationSec: 1120,
      splits: makeSplits([270, 280, 285, 285]), // 2km = 550s
    });
    const motoRun = makeRun({
      id: 'run_moto',
      dateIso: '2026-12-04T08:00:00.000Z',
      distanceKm: 4.1,
      durationSec: 460,
      splits: makeSplits([110, 112, 118, 120]), // 2km = 222s
    });

    replaceRunHistory([runA, runB, motoRun]);
    assert.equal(computePersonalBests(loadRunHistory()).summary.best2kmRunId, 'run_moto');

    const remaining = deleteRunRecord('run_moto');
    const after = computePersonalBests(remaining);
    assert.equal(after.summary.best2kmRunId, 'run_b');
    assert.equal(after.summary.best2kmSec, 550);
    assert.equal(after.summary.best1kmRunId, 'run_b');
    assert.equal(after.summary.best1kmSec, 270);
  });

  // 3. Deleting a run holding multiple PBs recalculates all affected categories
  await test('3. Deleting multi-PB holder recalculates all categories and brokenPBsByRunId', () => {
    const baseRun = makeRun({
      id: 'run_base',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 5,
      durationSec: 1600,
      splits: makeSplits([310, 315, 320, 325, 330]), // 1k=310, 2k=625, 5k=1600, dist=5
    });
    const superRun = makeRun({
      id: 'run_super',
      dateIso: '2026-12-06T08:00:00.000Z',
      distanceKm: 8,
      durationSec: 2000,
      splits: makeSplits([240, 245, 250, 250, 255, 255, 255, 250]), // all 4 PBs
    });

    const before = computePersonalBests([baseRun, superRun], 7);
    assert.equal(before.summary.best1kmRunId, 'run_super');
    assert.equal(before.summary.best2kmRunId, 'run_super');
    assert.equal(before.summary.best5kmRunId, 'run_super');
    assert.equal(before.summary.longestRunId, 'run_super');
    assert.deepEqual(before.brokenPBsByRunId['run_super'], [
      'best_1km',
      'best_2km',
      'best_5km',
      'longest_run',
    ]);

    const after = computePersonalBests([baseRun], 7);
    assert.equal(after.summary.best1kmRunId, 'run_base');
    assert.equal(after.summary.best1kmSec, 310);
    assert.equal(after.summary.best2kmRunId, 'run_base');
    assert.equal(after.summary.best2kmSec, 625);
    assert.equal(after.summary.best5kmRunId, 'run_base');
    assert.equal(after.summary.best5kmSec, 1600);
    assert.equal(after.summary.longestRunId, 'run_base');
    assert.equal(after.summary.longestRunKm, 5);
    assert.equal(after.summary.longestStreakDays, 7);
    assert.equal(after.brokenPBsByRunId['run_super'], undefined);
    assert.deepEqual(after.brokenPBsByRunId['run_base'], [
      'best_1km',
      'best_2km',
      'best_5km',
      'longest_run',
    ]);

    // Verify public profile stats reflect recalculated PBs immediately
    const pubStats = buildPublicProfileStats(
      { ...DEFAULT_ATHLETE_PRIVACY, isPublic: true },
      [baseRun],
      after.summary,
      {
        totalPoints: 100,
        weeklyPoints: 50,
        currentWeekKey: '2026-W49',
        currentStreak: 3,
        maxStreak: 7,
        todayDateKey: '2026-12-01',
        todayRunPoints: 50,
        todayQualifiedStreak: true,
        todayAdsWatched: 0,
        todayAdPoints: 0,
        totalAdPoints: 0,
        leaderboardUnlocked: true,
        rankTier: 'Bronze 2',
        lastEvaluatedWeekKey: '2026-W48',
        lastWeekOutcome: null,
        awardedRunIds: ['run_base'],
        awardedAdIds: [],
        dailyLedger: {},
        weeklyPointsByWeek: { '2026-W49': 50 },
      }
    );
    assert.equal(pubStats.best1kmSec, 310);
    assert.equal(pubStats.best2kmSec, 625);
    assert.equal(pubStats.best5kmSec, 1600);
    assert.equal(pubStats.longestRunKm, 5);
  });

  // 4. Deleting a non-PB run leaves all other PBs unchanged
  await test('4. Deleting a non-PB run leaves all PBs untouched', () => {
    const pbHolder = makeRun({
      id: 'run_pb',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 5,
      durationSec: 1500,
      splits: makeSplits([290, 295, 300, 305, 310]),
    });
    const easyRun = makeRun({
      id: 'run_easy',
      dateIso: '2026-12-02T08:00:00.000Z',
      distanceKm: 3,
      durationSec: 1140,
      splits: makeSplits([375, 380, 385]),
    });

    replaceRunHistory([pbHolder, easyRun]);
    const before = computePersonalBests(loadRunHistory());
    const remaining = deleteRunRecord('run_easy');
    const after = computePersonalBests(remaining);
    assert.deepEqual(after.summary, before.summary);
    assert.deepEqual(after.brokenPBsByRunId, before.brokenPBsByRunId);
  });

  // 5. Equal-time PB ties resolve deterministically regardless of input order
  await test('5. Equal-time PB ties resolve deterministically and promote cleanly on delete', () => {
    const runB = makeRun({
      id: 'run_b',
      dateIso: '2026-12-03T08:00:00.000Z',
      distanceKm: 2,
      durationSec: 600,
      splits: makeSplits([300, 300]),
    });
    const runA = makeRun({
      id: 'run_a',
      dateIso: '2026-12-03T08:00:00.000Z',
      distanceKm: 2,
      durationSec: 600,
      splits: makeSplits([300, 300]),
    });

    const order1 = computePersonalBests([runB, runA]);
    const order2 = computePersonalBests([runA, runB]);
    assert.equal(order1.summary.best1kmRunId, 'run_a');
    assert.equal(order2.summary.best1kmRunId, 'run_a');
    assert.equal(order1.summary.best2kmRunId, 'run_a');
    assert.equal(order2.summary.best2kmRunId, 'run_a');

    // Deleting winner promotes tied runner-up cleanly
    const afterDelete = computePersonalBests([runB]);
    assert.equal(afterDelete.summary.best1kmRunId, 'run_b');
    assert.equal(afterDelete.summary.best1kmSec, 300);
    assert.equal(afterDelete.summary.best2kmRunId, 'run_b');
    assert.equal(afterDelete.summary.best2kmSec, 600);
  });

  // 6. Deleting all remaining eligible runs yields empty/-- state
  await test('6. Deleting all eligible runs yields null summary and "--" format', () => {
    const onlyRun = makeRun({
      id: 'run_only',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 5,
      durationSec: 1500,
      splits: makeSplits([295, 298, 300, 302, 305]),
    });
    replaceRunHistory([onlyRun]);
    const remaining = deleteRunRecord('run_only');
    assert.equal(remaining.length, 0);

    const ds = computePersonalBests(remaining);
    assert.equal(ds.summary.best1kmSec, null);
    assert.equal(ds.summary.best1kmRunId, null);
    assert.equal(ds.summary.best2kmSec, null);
    assert.equal(ds.summary.best2kmRunId, null);
    assert.equal(ds.summary.best5kmSec, null);
    assert.equal(ds.summary.best5kmRunId, null);
    assert.equal(ds.summary.longestRunKm, null);
    assert.equal(ds.summary.longestRunId, null);
    assert.deepEqual(ds.brokenPBsByRunId, {});
    assert.equal(formatPersonalBestTime(ds.summary.best1kmSec), '--');
    assert.equal(formatPersonalBestTime(ds.summary.best2kmSec), '--');
    assert.equal(formatPersonalBestTime(ds.summary.best5kmSec), '--');
    assert.equal(formatPersonalBestDistance(ds.summary.longestRunKm), '--');
  });

  // 7. Legacy records without activityType remain eligible and no metadata is invented
  await test('7. Legacy records without activityType remain eligible without invented metadata', () => {
    const legacyRaw = {
      id: 'legacy_1',
      title: 'Morning Run',
      dateIso: '2025-11-10T07:00:00.000Z',
      targetKm: null,
      distanceKm: 2.5,
      durationSec: 750,
      avgPaceSecPerKm: 300,
      bestSplitPaceSecPerKm: 295,
      splits: makeSplits([295, 305]),
      route: [],
      filterStats: {
        totalReadings: 10,
        rejectedAccuracy: 0,
        rejectedMicroJump: 0,
        rejectedSpeedSpike: 0,
        acceptedPoints: 10,
      },
    };
    const sanitized = sanitizeRunRecord(legacyRaw);
    assert.ok(sanitized);
    assert.equal('activityType' in sanitized, false);
    assert.equal(isEligibleForRunningPersonalBests(sanitized), true);

    const ds = computePersonalBests([sanitized]);
    assert.equal(ds.summary.best1kmRunId, 'legacy_1');
    assert.equal(ds.summary.best1kmSec, 295);
    assert.equal(ds.summary.best2kmRunId, 'legacy_1');
    assert.equal(ds.summary.best2kmSec, 600);
    assert.equal(ds.summary.longestRunKm, 2.5);
  });

  // 8. Explicitly non-running records are excluded from running PBs
  await test('8. Explicitly non-running records are excluded from running PBs', () => {
    const validRun = makeRun({
      id: 'run_real',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 3,
      durationSec: 960,
      splits: makeSplits([315, 320, 325]),
      activityType: 'running',
    });
    const nonRunningTypes: RunActivityType[] = ['cycling', 'driving', 'walking', 'other'];
    const excludedRuns = nonRunningTypes.map((type, idx) =>
      makeRun({
        id: `non_run_${type}`,
        dateIso: `2026-12-0${idx + 2}T08:00:00.000Z`,
        distanceKm: 10,
        durationSec: 1200,
        splits: makeSplits([120, 120, 120, 120, 120, 120, 120, 120, 120, 120]),
        activityType: type,
      })
    );

    for (const r of excludedRuns) {
      assert.equal(isEligibleForRunningPersonalBests(r), false);
    }
    assert.equal(isEligibleForRunningPersonalBests(validRun), true);

    const ds = computePersonalBests([validRun, ...excludedRuns]);
    assert.equal(ds.summary.best1kmRunId, 'run_real');
    assert.equal(ds.summary.best1kmSec, 315);
    assert.equal(ds.summary.best2kmRunId, 'run_real');
    assert.equal(ds.summary.best2kmSec, 635);
    assert.equal(ds.summary.longestRunId, 'run_real');
    assert.equal(ds.summary.longestRunKm, 3);
    assert.equal(ds.summary.best5kmRunId, null);
    for (const r of excludedRuns) {
      assert.equal(ds.brokenPBsByRunId[r.id], undefined);
    }
  });

  // 9. Cloud sync, tombstones, and IndexedDB recovery cannot resurrect deleted PB sources
  await test('9. Tombstones, mergeRunLists, and IndexedDB recovery block resurrection', async () => {
    const keepRun = makeRun({
      id: 'run_keep',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 3,
      durationSec: 900,
      splits: makeSplits([295, 300, 305]),
      syncStatus: 'synced',
      activityType: 'running',
    });
    const motoRun = makeRun({
      id: 'run_moto',
      dateIso: '2026-12-05T08:00:00.000Z',
      distanceKm: 4,
      durationSec: 440,
      splits: makeSplits([105, 110, 112, 113]),
      syncStatus: 'synced',
    });
    const remoteDeletedRun = makeRun({
      id: 'run_deleted_on_device_b',
      dateIso: '2026-12-04T08:00:00.000Z',
      distanceKm: 4,
      durationSec: 800,
      splits: makeSplits([195, 200, 202, 203]),
      syncStatus: 'synced',
    });
    const unsyncedLocalRun = makeRun({
      id: 'run_offline_new',
      dateIso: '2026-12-06T08:00:00.000Z',
      distanceKm: 2,
      durationSec: 640,
      syncStatus: 'pending',
    });
    const pendingDeleteRun = makeRun({
      id: 'run_pending_delete',
      dateIso: '2026-12-03T08:00:00.000Z',
      distanceKm: 4,
      durationSec: 500,
      syncStatus: 'synced',
    });

    replaceRunHistory([keepRun, motoRun, remoteDeletedRun, unsyncedLocalRun, pendingDeleteRun]);
    deleteRunRecord('run_moto');
    const tombstones = loadDeletedRunTombstones();
    assert.ok('run_moto' in tombstones);
    assert.equal(loadRunHistory().some((r) => r.id === 'run_moto'), false);

    // replaceRunHistory with stale array cannot restore tombstoned run
    replaceRunHistory([keepRun, motoRun]);
    assert.equal(loadRunHistory().some((r) => r.id === 'run_moto'), false);

    // mergeRunLists blocks tombstones, pending deletes, and authoritative remote deletes,
    // while keeping unsynced local runs and preserving local activityType
    const cloudKeepWithoutActivityType = makeRun({
      id: 'run_keep',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 3,
      durationSec: 900,
      splits: makeSplits([295, 300, 305]),
      syncStatus: 'synced',
    });
    delete cloudKeepWithoutActivityType.activityType;

    const merged = mergeRunLists(
      [keepRun, motoRun, remoteDeletedRun, unsyncedLocalRun, pendingDeleteRun],
      [cloudKeepWithoutActivityType, motoRun, pendingDeleteRun],
      {
        deletedRunTombstones: tombstones,
        pendingDeleteIds: new Set(['run_pending_delete']),
        pendingUpsertIds: new Set(['run_offline_new']),
        authoritativeCloud: true,
      }
    );
    const mergedIds = merged.map((r) => r.id);
    assert.deepEqual(mergedIds.sort(), ['run_keep', 'run_offline_new']);
    assert.equal(merged.find((r) => r.id === 'run_keep')?.activityType, 'running');

    // Explicit saveRunRecord clears tombstone for intentional re-save
    saveRunRecord(makeRun({
      id: 'run_moto',
      dateIso: '2026-12-05T08:00:00.000Z',
      distanceKm: 4,
      durationSec: 1200,
    }));
    assert.equal('run_moto' in loadDeletedRunTombstones(), false);
    // Delete again and verify IndexedDB recovery does not resurrect it
    deleteRunRecord('run_moto');
    // Flush async mirrorRunsToIndexedDB microtask before simulating a stale IDB mirror
    await new Promise((resolve) => setTimeout(resolve, 10));
    enqueueSyncOp({
      id: 'op_del_1',
      type: 'deleteRun',
      runId: 'run_pending_delete',
      createdAtMs: Date.now(),
    });
    localStore.set('exactrun_runs_v1', '[]');
    idbStores.set('exactrun_db_v1', [motoRun, pendingDeleteRun]);
    const recovered = await recoverRunsFromIndexedDBIfNeeded();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(recovered, null);
    assert.equal(loadRunHistory().length, 0);
    assert.deepEqual(idbStores.get('exactrun_db_v1'), []);

    // Tombstone sanitization rejects unsafe keys and enforces MAX_DELETED_RUN_TOMBSTONES
    const overflow: Record<string, string> = {
      __proto__: '2026-12-01T00:00:00.000Z',
      constructor: '2026-12-01T00:00:00.000Z',
      prototype: '2026-12-01T00:00:00.000Z',
    };
    for (let i = 0; i < MAX_DELETED_RUN_TOMBSTONES + 25; i += 1) {
      overflow[`run_tomb_${i}`] = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
    }
    const clean = sanitizeDeletedRunTombstones(overflow);
    assert.equal(Object.keys(clean).length, MAX_DELETED_RUN_TOMBSTONES);
    assert.equal(Object.prototype.hasOwnProperty.call(clean, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(clean, 'prototype'), false);

    // Filter helper removes tombstoned runs
    saveDeletedRunTombstones({ run_moto: '2026-12-06T00:00:00.000Z' });
    assert.deepEqual(
      filterRunsByDeletedTombstones([keepRun, motoRun], loadDeletedRunTombstones()).map((r) => r.id),
      ['run_keep']
    );

    // Duplicate ID deduplication & invalid dateIso safety
    const olderDup = makeRun({
      id: 'dup_1',
      dateIso: 'not-a-date',
      updatedAtIso: '2026-12-01T00:00:00.000Z',
      distanceKm: 4,
      durationSec: 400,
    });
    const newerDup = makeRun({
      id: 'dup_1',
      dateIso: '2026-12-02T08:00:00.000Z',
      updatedAtIso: '2026-12-03T00:00:00.000Z',
      distanceKm: 2,
      durationSec: 600,
    });
    const deduped = computePersonalBests([olderDup, newerDup]);
    assert.equal(deduped.summary.longestRunKm, 2);
    assert.equal(deduped.summary.best1kmSec, 300);
  });

  // 10. Account isolation across UIDs and safe legacy migration
  await test('10. Account isolation prevents cross-account run and PB leakage', () => {
    const runA = makeRun({
      id: 'run_acct_a',
      dateIso: '2026-12-01T08:00:00.000Z',
      distanceKm: 5,
      durationSec: 1200,
      splits: makeSplits([235, 238, 240, 242, 245]),
    });
    const runB = makeRun({
      id: 'run_acct_b',
      dateIso: '2026-12-02T08:00:00.000Z',
      distanceKm: 2,
      durationSec: 700,
      splits: makeSplits([345, 355]),
    });

    setActiveRunStorageScope('acct_A');
    assert.equal(getActiveRunStorageScope(), 'acct_A');
    saveRunRecord(runA);
    deleteRunRecord('shared_id');
    assert.equal(loadRunHistory().length, 1);
    assert.equal(computePersonalBests(loadRunHistory()).summary.best1kmSec, 235);
    assert.ok('shared_id' in loadDeletedRunTombstones());

    // Switch to account B: must NOT see acct_A runs, PBs, or tombstones
    setActiveRunStorageScope('acct_B');
    assert.equal(loadRunHistory().length, 0);
    assert.equal(computePersonalBests(loadRunHistory()).summary.best1kmSec, null);
    assert.equal('shared_id' in loadDeletedRunTombstones(), false);
    saveRunRecord(runB);
    assert.equal(computePersonalBests(loadRunHistory()).summary.best1kmSec, 345);

    // Switch back to account A: acct_A runs intact, acct_B runs absent
    setActiveRunStorageScope('acct_A');
    assert.deepEqual(loadRunHistory().map((r) => r.id), ['run_acct_a']);
    assert.equal(computePersonalBests(loadRunHistory()).summary.best1kmSec, 235);

    // Legacy unscoped migration respects exactrun_runs_owner_v1
    localStore.set('exactrun_runs_v1', JSON.stringify([runA]));
    localStore.set('exactrun_runs_owner_v1', 'acct_A');
    setActiveRunStorageScope('acct_C');
    assert.equal(loadRunHistory().length, 0);
    // Unowned legacy data migrates non-destructively to matching account
    localStore.delete('exactrun_runs_owner_v1');
    localStore.delete('exactrun_auth_hint_v1');
    setActiveRunStorageScope('acct_D');
    assert.deepEqual(loadRunHistory().map((r) => r.id), ['run_acct_a']);
    assert.ok(localStore.get('exactrun_runs_v1')); // legacy data never deleted
  });

  console.log(`\nPB Deletion Suite: ${passed}/10 tests passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
