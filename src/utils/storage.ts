import { RunActivityType, RunRecord, RunSyncStatus } from '../types/run';

const STORAGE_KEY = 'exactrun_runs_v1';
const SCOPED_STORAGE_KEY_PREFIX = 'exactrun_runs_v1_';
const LEGACY_STORAGE_KEY = 'stridelock_runs_v1';
const LEGACY_RUNS_OWNER_KEY = 'exactrun_runs_owner_v1';
const AUTH_HINT_KEY = 'exactrun_auth_hint_v1';
const SYNC_QUEUE_KEY = 'exactrun_sync_queue_v1';
const DELETED_RUNS_KEY_PREFIX = 'exactrun_deleted_runs_v1_';
const IDB_NAME = 'exactrun_db_v1';
const SCOPED_IDB_NAME_PREFIX = 'exactrun_runs_db_v1_';
const IDB_STORE = 'runs';

export const MAX_DELETED_RUN_TOMBSTONES = 200;
const VALID_ACTIVITY_TYPES: ReadonlySet<RunActivityType> = new Set([
  'running',
  'cycling',
  'walking',
  'driving',
  'other',
]);
const VALID_RUN_SCOPE_UID = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_RUN_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const UNSAFE_TOMBSTONE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type DeletedRunTombstoneMap = Record<string, string>;

let activeRunStorageUid: string | null = null;

function normalizeRunScope(uid: string | null | undefined): string {
  return typeof uid === 'string' && VALID_RUN_SCOPE_UID.test(uid) ? uid : 'guest';
}

function resolveEffectiveUid(uid?: string | null): string | null {
  if (uid !== undefined) {
    return typeof uid === 'string' && VALID_RUN_SCOPE_UID.test(uid) ? uid : null;
  }
  return activeRunStorageUid;
}

function getRunsStorageKey(uid?: string | null): string {
  const effective = resolveEffectiveUid(uid);
  return effective ? `${SCOPED_STORAGE_KEY_PREFIX}${effective}` : STORAGE_KEY;
}

function getRunsIdbName(uid?: string | null): string {
  const effective = resolveEffectiveUid(uid);
  return effective ? `${SCOPED_IDB_NAME_PREFIX}${effective}` : IDB_NAME;
}

function getDeletedRunsKey(uid?: string | null): string {
  const effective = resolveEffectiveUid(uid);
  return `${DELETED_RUNS_KEY_PREFIX}${normalizeRunScope(effective)}`;
}

export function setActiveRunStorageScope(uid: string | null | undefined): void {
  activeRunStorageUid =
    typeof uid === 'string' && VALID_RUN_SCOPE_UID.test(uid) ? uid : null;
}

export function getActiveRunStorageScope(): string | null {
  return activeRunStorageUid;
}

export function sanitizeDeletedRunTombstones(raw: unknown): DeletedRunTombstoneMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const entries: Array<[string, string, number]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!VALID_RUN_ID_REGEX.test(key) || UNSAFE_TOMBSTONE_KEYS.has(key)) continue;
    if (typeof value !== 'string' || value.length < 10 || value.length > 40) continue;
    const ms = Date.parse(value);
    if (!Number.isFinite(ms) || ms <= 0) continue;
    entries.push([key, new Date(ms).toISOString(), ms]);
  }
  entries.sort((a, b) => b[2] - a[2]);
  const bounded: DeletedRunTombstoneMap = {};
  for (const [id, iso] of entries.slice(0, MAX_DELETED_RUN_TOMBSTONES)) {
    bounded[id] = iso;
  }
  return bounded;
}

export function loadDeletedRunTombstones(uid?: string | null): DeletedRunTombstoneMap {
  try {
    const raw = localStorage.getItem(getDeletedRunsKey(uid));
    if (!raw) return {};
    return sanitizeDeletedRunTombstones(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveDeletedRunTombstones(
  tombstones: DeletedRunTombstoneMap,
  uid?: string | null
): DeletedRunTombstoneMap {
  const clean = sanitizeDeletedRunTombstones(tombstones);
  try {
    localStorage.setItem(getDeletedRunsKey(uid), JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function recordDeletedRunTombstone(
  runId: string,
  uid?: string | null,
  nowIso: string = new Date().toISOString()
): DeletedRunTombstoneMap {
  const current = loadDeletedRunTombstones(uid);
  if (!VALID_RUN_ID_REGEX.test(runId) || UNSAFE_TOMBSTONE_KEYS.has(runId)) {
    return current;
  }
  const parsedNow = Date.parse(nowIso);
  const safeIso = new Date(
    Number.isFinite(parsedNow) && parsedNow > 0 ? parsedNow : Date.now()
  ).toISOString();
  return saveDeletedRunTombstones(
    {
      ...current,
      [runId]: safeIso,
    },
    uid
  );
}

export function clearDeletedRunTombstone(runId: string, uid?: string | null): void {
  const current = loadDeletedRunTombstones(uid);
  if (!(runId in current)) return;
  delete current[runId];
  saveDeletedRunTombstones(current, uid);
}

export function filterRunsByDeletedTombstones(
  runs: RunRecord[],
  tombstones: DeletedRunTombstoneMap
): RunRecord[] {
  const clean = sanitizeDeletedRunTombstones(tombstones);
  if (Object.keys(clean).length === 0) return runs;
  return runs.filter((run) => {
    if (!run || !run.id) return false;
    return !(run.id in clean);
  });
}

export interface SyncOpDiagnostics {
  attempts?: number;
  lastError?: string;
  lastErrorCode?: string;
  lastErrorKind?: string;
  lastAttemptAtMs?: number;
  quarantined?: boolean;
}

export type PendingSyncOp = (
  | {
      id: string;
      type: 'upsertRun';
      runId: string;
      createdAtMs: number;
    }
  | {
      id: string;
      type: 'updateTitle';
      runId: string;
      title: string;
      createdAtMs: number;
    }
  | {
      id: string;
      type: 'updateMetrics';
      runId: string;
      distanceKm: number;
      avgPaceSecPerKm: number | null;
      calories: number;
      createdAtMs: number;
    }
  | {
      id: string;
      type: 'deleteRun';
      runId: string;
      createdAtMs: number;
    }
) &
  SyncOpDiagnostics;

function openRunsDatabase(uid?: string | null): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  const dbName = getRunsIdbName(uid);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function mirrorRunsToIndexedDB(
  runs: RunRecord[],
  uid?: string | null
): Promise<void> {
  const db = await openRunsDatabase(uid);
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.clear();
      for (const run of runs) {
        store.put(run);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function recoverRunsFromIndexedDBIfNeeded(
  uid?: string | null
): Promise<RunRecord[] | null> {
  const effectiveUid = resolveEffectiveUid(uid);
  if (loadRunHistory(effectiveUid).length > 0) return null;
  const db = await openRunsDatabase(effectiveUid);
  if (!db) return null;

  const recovered = await new Promise<RunRecord[] | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as RunRecord[]) : [];
        db.close();
        resolve(list.length > 0 ? list : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });

  if (!recovered || recovered.length === 0) return null;

  // Never resurrect deleted runs from a stale IndexedDB mirror
  const tombstones = loadDeletedRunTombstones(effectiveUid);
  const pendingDeleteIds = new Set(
    loadPendingSyncOps()
      .filter((op) => op.type === 'deleteRun')
      .map((op) => op.runId)
  );
  const sanitized = filterRunsByDeletedTombstones(
    recovered
      .map(sanitizeRunRecord)
      .filter((r): r is RunRecord => r !== null && !pendingDeleteIds.has(r.id)),
    tombstones
  );

  if (sanitized.length === 0) {
    // Keep IDB consistent if all recovered entries were tombstoned
    void mirrorRunsToIndexedDB([], effectiveUid);
    return null;
  }

  const sorted = [...sanitized].sort(
    (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
  );
  try {
    localStorage.setItem(getRunsStorageKey(effectiveUid), JSON.stringify(sorted));
  } catch {
    // Ignore storage quota errors
  }
  return sorted;
}

export function sanitizeRunRecord(raw: unknown): RunRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<RunRecord>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.dateIso !== 'string' || Number.isNaN(new Date(r.dateIso).getTime())) return null;
  const distanceKm =
    typeof r.distanceKm === 'number' && Number.isFinite(r.distanceKm) && r.distanceKm >= 0
      ? r.distanceKm
      : 0;
  const durationSec =
    typeof r.durationSec === 'number' && Number.isFinite(r.durationSec) && r.durationSec >= 0
      ? r.durationSec
      : 0;
  const validActivityType =
    typeof r.activityType === 'string' && VALID_ACTIVITY_TYPES.has(r.activityType as RunActivityType)
      ? (r.activityType as RunActivityType)
      : undefined;
  return {
    ...r,
    id: r.id,
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : 'Run',
    dateIso: r.dateIso,
    ...(validActivityType !== undefined ? { activityType: validActivityType } : {}),
    targetKm:
      typeof r.targetKm === 'number' && Number.isFinite(r.targetKm) && r.targetKm > 0
        ? r.targetKm
        : null,
    distanceKm,
    durationSec,
    avgPaceSecPerKm:
      typeof r.avgPaceSecPerKm === 'number' &&
      Number.isFinite(r.avgPaceSecPerKm) &&
      r.avgPaceSecPerKm > 0
        ? r.avgPaceSecPerKm
        : null,
    bestSplitPaceSecPerKm:
      typeof r.bestSplitPaceSecPerKm === 'number' &&
      Number.isFinite(r.bestSplitPaceSecPerKm) &&
      r.bestSplitPaceSecPerKm > 0
        ? r.bestSplitPaceSecPerKm
        : null,
    splits: Array.isArray(r.splits) ? r.splits : [],
    route: Array.isArray(r.route) ? r.route : [],
    filterStats:
      r.filterStats && typeof r.filterStats === 'object'
        ? r.filterStats
        : {
            totalReadings: 0,
            rejectedAccuracy: 0,
            rejectedMicroJump: 0,
            rejectedSpeedSpike: 0,
            acceptedPoints: 0,
          },
  } as RunRecord;
}

export function sanitizePendingSyncOp(raw: unknown): PendingSyncOp | null {
  if (!raw || typeof raw !== 'object') return null;
  const op = raw as Partial<PendingSyncOp>;
  if (typeof op.id !== 'string' || !op.id.trim()) return null;
  if (typeof op.runId !== 'string' || !op.runId.trim()) return null;
  if (
    op.type !== 'upsertRun' &&
    op.type !== 'updateTitle' &&
    op.type !== 'updateMetrics' &&
    op.type !== 'deleteRun'
  ) {
    return null;
  }
  if (typeof op.createdAtMs !== 'number' || !Number.isFinite(op.createdAtMs)) {
    return null;
  }
  return op as PendingSyncOp;
}

function readLegacyRunsRaw(): string | null {
  let raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      localStorage.setItem(STORAGE_KEY, legacyRaw);
      raw = legacyRaw;
    }
  }
  return raw;
}

function maybeMigrateLegacyRunsToScopedKey(uid: string): string | null {
  const scopedKey = getRunsStorageKey(uid);
  const existingScoped = localStorage.getItem(scopedKey);
  if (existingScoped !== null) {
    return existingScoped;
  }

  // Only migrate unscoped legacy runs non-destructively when no other account owns them
  const legacyOwner = localStorage.getItem(LEGACY_RUNS_OWNER_KEY);
  if (legacyOwner && legacyOwner !== uid) {
    return null;
  }
  if (!legacyOwner) {
    const authHint = localStorage.getItem(AUTH_HINT_KEY);
    if (authHint && VALID_RUN_SCOPE_UID.test(authHint) && authHint !== uid) {
      return null;
    }
  }

  const legacyRaw = readLegacyRunsRaw();
  if (!legacyRaw) {
    return null;
  }
  try {
    localStorage.setItem(scopedKey, legacyRaw);
    localStorage.setItem(LEGACY_RUNS_OWNER_KEY, uid);
  } catch {
    // Ignore storage quota errors
  }
  return legacyRaw;
}

export function loadRunHistory(uid?: string | null): RunRecord[] {
  const effectiveUid = resolveEffectiveUid(uid);
  try {
    const raw = effectiveUid
      ? maybeMigrateLegacyRunsToScopedKey(effectiveUid)
      : readLegacyRunsRaw();
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const tombstones = loadDeletedRunTombstones(effectiveUid);
    return filterRunsByDeletedTombstones(
      parsed
        .map(sanitizeRunRecord)
        .filter((r): r is RunRecord => r !== null),
      tombstones
    ).sort((a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime());
  } catch {
    return [];
  }
}

export function saveRunRecord(record: RunRecord, uid?: string | null): RunRecord[] {
  const effectiveUid = resolveEffectiveUid(uid);
  const stamped: RunRecord = {
    ...record,
    updatedAtIso: record.updatedAtIso ?? new Date().toISOString(),
  };
  clearDeletedRunTombstone(stamped.id, effectiveUid);
  const existing = loadRunHistory(effectiveUid).filter((r) => r.id !== stamped.id);
  const updated = [stamped, ...existing];
  try {
    localStorage.setItem(getRunsStorageKey(effectiveUid), JSON.stringify(updated));
    if (effectiveUid) {
      localStorage.setItem(LEGACY_RUNS_OWNER_KEY, effectiveUid);
    }
  } catch {
    // Handle storage quota safely
  }
  void mirrorRunsToIndexedDB(updated, effectiveUid);
  return updated;
}

export function updateRunTitle(
  id: string,
  title: string,
  syncStatus?: RunSyncStatus,
  uid?: string | null
): RunRecord[] {
  const effectiveUid = resolveEffectiveUid(uid);
  const existing = loadRunHistory(effectiveUid);
  const nowIso = new Date().toISOString();
  const updated = existing.map((r) =>
    r.id === id
      ? {
          ...r,
          title: title.trim() || r.title,
          updatedAtIso: nowIso,
          syncStatus: syncStatus ?? r.syncStatus,
        }
      : r
  );
  try {
    localStorage.setItem(getRunsStorageKey(effectiveUid), JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(updated, effectiveUid);
  return updated;
}

export function updateRunMetrics(
  id: string,
  patch: {
    distanceKm: number;
    avgPaceSecPerKm: number | null;
    calories: number;
    syncStatus?: RunSyncStatus;
  },
  uid?: string | null
): RunRecord[] {
  const effectiveUid = resolveEffectiveUid(uid);
  const existing = loadRunHistory(effectiveUid);
  const nowIso = new Date().toISOString();
  const updated = existing.map((r) =>
    r.id === id
      ? {
          ...r,
          verifiedDistanceKm:
            typeof r.verifiedDistanceKm === 'number'
              ? r.verifiedDistanceKm
              : r.distanceKm,
          distanceKm: patch.distanceKm,
          avgPaceSecPerKm: patch.avgPaceSecPerKm,
          calories: patch.calories,
          updatedAtIso: nowIso,
          syncStatus: patch.syncStatus ?? r.syncStatus,
        }
      : r
  );
  try {
    localStorage.setItem(getRunsStorageKey(effectiveUid), JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(updated, effectiveUid);
  return updated;
}

export function deleteRunRecord(id: string, uid?: string | null): RunRecord[] {
  const effectiveUid = resolveEffectiveUid(uid);
  recordDeletedRunTombstone(id, effectiveUid);
  const updated = loadRunHistory(effectiveUid).filter((r) => r.id !== id);
  try {
    localStorage.setItem(getRunsStorageKey(effectiveUid), JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(updated, effectiveUid);
  return updated;
}

export function replaceRunHistory(runs: RunRecord[], uid?: string | null): RunRecord[] {
  const effectiveUid = resolveEffectiveUid(uid);
  const tombstones = loadDeletedRunTombstones(effectiveUid);
  const filtered = filterRunsByDeletedTombstones(runs, tombstones);
  const sorted = [...filtered].sort(
    (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
  );
  try {
    localStorage.setItem(getRunsStorageKey(effectiveUid), JSON.stringify(sorted));
    if (effectiveUid) {
      localStorage.setItem(LEGACY_RUNS_OWNER_KEY, effectiveUid);
    }
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(sorted, effectiveUid);
  return sorted;
}

export function updateRunsSyncStatus(
  runIds: string[] | 'all',
  status: RunSyncStatus,
  uid?: string | null
): RunRecord[] {
  const effectiveUid = resolveEffectiveUid(uid);
  const existing = loadRunHistory(effectiveUid);
  const targetSet = runIds === 'all' ? null : new Set(runIds);
  const updated = existing.map((run) =>
    targetSet === null || targetSet.has(run.id)
      ? { ...run, syncStatus: status }
      : run
  );
  try {
    localStorage.setItem(getRunsStorageKey(effectiveUid), JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(updated, effectiveUid);
  return updated;
}

export function loadPendingSyncOps(): PendingSyncOp[] {
  try {
    const raw = localStorage.getItem(SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizePendingSyncOp)
      .filter((op): op is PendingSyncOp => op !== null);
  } catch {
    return [];
  }
}

export function enqueueSyncOp(op: PendingSyncOp): PendingSyncOp[] {
  const existing = loadPendingSyncOps();
  // Deduplicate identical pending ops for the same runId/type
  const filtered = existing.filter(
    (item) => !(item.runId === op.runId && item.type === op.type)
  );
  const next = [...filtered, op];
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}

export function removeSyncOp(opId: string): PendingSyncOp[] {
  const next = loadPendingSyncOps().filter((item) => item.id !== opId);
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}

export function removeSyncOpsForRun(
  runId: string,
  type?: PendingSyncOp['type']
): PendingSyncOp[] {
  const next = loadPendingSyncOps().filter((item) => {
    if (item.runId !== runId) return true;
    return type ? item.type !== type : false;
  });
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}

export const MAX_TRANSIENT_SYNC_ATTEMPTS = 5;

export function recordSyncOpFailure(
  opId: string,
  failure: {
    message: string;
    code: string;
    kind: string;
    isRetryable: boolean;
  }
): PendingSyncOp[] {
  const nowMs = Date.now();
  const next = loadPendingSyncOps().map((item) => {
    if (item.id !== opId) return item;
    const attempts = (item.attempts ?? 0) + 1;
    const quarantined = !failure.isRetryable || attempts >= MAX_TRANSIENT_SYNC_ATTEMPTS;
    return {
      ...item,
      attempts,
      lastError: failure.message.slice(0, 240),
      lastErrorCode: failure.code.slice(0, 64),
      lastErrorKind: failure.kind.slice(0, 32),
      lastAttemptAtMs: nowMs,
      quarantined,
    };
  });
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}

export function getQuarantinedSyncOps(): PendingSyncOp[] {
  return loadPendingSyncOps().filter((item) => Boolean(item.quarantined));
}

export function discardQuarantinedSyncOps(): {
  discardedOps: PendingSyncOp[];
  remainingOps: PendingSyncOp[];
} {
  const all = loadPendingSyncOps();
  const discardedOps = all.filter((item) => Boolean(item.quarantined));
  const remainingOps = all.filter((item) => !item.quarantined);
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(remainingOps));
  } catch {
    // Ignore storage error
  }
  return { discardedOps, remainingOps };
}

export function clearPendingSyncOps(): void {
  try {
    localStorage.removeItem(SYNC_QUEUE_KEY);
  } catch {
    // Ignore storage error
  }
}

export interface AggregateStats {
  totalDistanceKm: number;
  totalDurationSec: number;
  totalRuns: number;
  longestRunKm: number;
}

export function computeAggregateStats(runs: RunRecord[]): AggregateStats {
  if (runs.length === 0) {
    return {
      totalDistanceKm: 0,
      totalDurationSec: 0,
      totalRuns: 0,
      longestRunKm: 0,
    };
  }

  let totalDistanceKm = 0;
  let totalDurationSec = 0;
  let longestRunKm = 0;

  for (const run of runs) {
    const safeDist =
      typeof run.distanceKm === 'number' && Number.isFinite(run.distanceKm) && run.distanceKm > 0
        ? run.distanceKm
        : 0;
    totalDistanceKm += safeDist;
    const rawDur = Number(run.movingDurationSec ?? run.durationSec);
    totalDurationSec += Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
    if (safeDist > longestRunKm) {
      longestRunKm = safeDist;
    }
  }

  return {
    totalDistanceKm,
    totalDurationSec,
    totalRuns: runs.length,
    longestRunKm,
  };
}
