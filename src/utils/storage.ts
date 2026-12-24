import { RunRecord, RunSyncStatus } from '../types/run';

const STORAGE_KEY = 'exactrun_runs_v1';
const LEGACY_STORAGE_KEY = 'stridelock_runs_v1';
const SYNC_QUEUE_KEY = 'exactrun_sync_queue_v1';
const IDB_NAME = 'exactrun_db_v1';
const IDB_STORE = 'runs';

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

function openRunsDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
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

export async function mirrorRunsToIndexedDB(runs: RunRecord[]): Promise<void> {
  const db = await openRunsDatabase();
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

export async function recoverRunsFromIndexedDBIfNeeded(): Promise<RunRecord[] | null> {
  if (loadRunHistory().length > 0) return null;
  const db = await openRunsDatabase();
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
  const sorted = [...recovered].sort(
    (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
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
  return {
    ...r,
    id: r.id,
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : 'Run',
    dateIso: r.dateIso,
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

export function loadRunHistory(): RunRecord[] {
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        localStorage.setItem(STORAGE_KEY, legacyRaw);
        raw = legacyRaw;
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeRunRecord)
      .filter((r): r is RunRecord => r !== null)
      .sort((a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime());
  } catch {
    return [];
  }
}

export function saveRunRecord(record: RunRecord): RunRecord[] {
  const stamped: RunRecord = {
    ...record,
    updatedAtIso: record.updatedAtIso ?? new Date().toISOString(),
  };
  const existing = loadRunHistory().filter((r) => r.id !== stamped.id);
  const updated = [stamped, ...existing];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Handle storage quota safely
  }
  void mirrorRunsToIndexedDB(updated);
  return updated;
}

export function updateRunTitle(
  id: string,
  title: string,
  syncStatus?: RunSyncStatus
): RunRecord[] {
  const existing = loadRunHistory();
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
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(updated);
  return updated;
}

export function updateRunMetrics(
  id: string,
  patch: {
    distanceKm: number;
    avgPaceSecPerKm: number | null;
    calories: number;
    syncStatus?: RunSyncStatus;
  }
): RunRecord[] {
  const existing = loadRunHistory();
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
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(updated);
  return updated;
}

export function deleteRunRecord(id: string): RunRecord[] {
  const updated = loadRunHistory().filter((r) => r.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(updated);
  return updated;
}

export function replaceRunHistory(runs: RunRecord[]): RunRecord[] {
  const sorted = [...runs].sort(
    (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(sorted);
  return sorted;
}

export function updateRunsSyncStatus(
  runIds: string[] | 'all',
  status: RunSyncStatus
): RunRecord[] {
  const existing = loadRunHistory();
  const targetSet = runIds === 'all' ? null : new Set(runIds);
  const updated = existing.map((run) =>
    targetSet === null || targetSet.has(run.id)
      ? { ...run, syncStatus: status }
      : run
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  void mirrorRunsToIndexedDB(updated);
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
