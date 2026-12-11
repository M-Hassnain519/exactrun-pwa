import { RunRecord } from '../types/run';

const STORAGE_KEY = 'exactrun_runs_v1';
const LEGACY_STORAGE_KEY = 'stridelock_runs_v1';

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
    const parsed = JSON.parse(raw) as RunRecord[];
    if (!Array.isArray(parsed)) return [];
    return parsed.sort(
      (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
    );
  } catch {
    return [];
  }
}

export function saveRunRecord(record: RunRecord): RunRecord[] {
  const existing = loadRunHistory().filter((r) => r.id !== record.id);
  const updated = [record, ...existing];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Handle storage quota safely
  }
  return updated;
}

export function updateRunTitle(id: string, title: string): RunRecord[] {
  const existing = loadRunHistory();
  const updated = existing.map((r) =>
    r.id === id ? { ...r, title: title.trim() || r.title } : r
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  return updated;
}

export function updateRunMetrics(
  id: string,
  patch: {
    distanceKm: number;
    avgPaceSecPerKm: number | null;
    calories: number;
  }
): RunRecord[] {
  const existing = loadRunHistory();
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
        }
      : r
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
  return updated;
}

export function deleteRunRecord(id: string): RunRecord[] {
  const updated = loadRunHistory().filter((r) => r.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage error
  }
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
  return sorted;
}

export interface AggregateStats {
  totalDistanceKm: number;
  totalRuns: number;
  longestRunKm: number;
}

export function computeAggregateStats(runs: RunRecord[]): AggregateStats {
  if (runs.length === 0) {
    return {
      totalDistanceKm: 0,
      totalRuns: 0,
      longestRunKm: 0,
    };
  }

  let totalDistanceKm = 0;
  let longestRunKm = 0;

  for (const run of runs) {
    totalDistanceKm += run.distanceKm;
    if (run.distanceKm > longestRunKm) {
      longestRunKm = run.distanceKm;
    }
  }

  return {
    totalDistanceKm,
    totalRuns: runs.length,
    longestRunKm,
  };
}
