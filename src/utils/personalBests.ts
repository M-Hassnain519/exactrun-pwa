import { PersonalBestKind, RunRecord } from '../types/run';
import { formatDuration } from './gpsAccuracyEngine';

export const STREAK_PROTECTION_STORAGE_KEY = 'exactrun_streak_protection_v1';

export interface StreakProtectionPrefs {
  freezeEnabled: boolean;
  dismissedWarningDateKey: string | null;
}

export interface PersonalBestSummary {
  best1kmSec: number | null;
  best1kmRunId: string | null;
  best2kmSec: number | null;
  best2kmRunId: string | null;
  best5kmSec: number | null;
  best5kmRunId: string | null;
  longestRunKm: number | null;
  longestRunId: string | null;
  longestStreakDays: number;
}

export interface PersonalBestDataset {
  summary: PersonalBestSummary;
  brokenPBsByRunId: Record<string, PersonalBestKind[]>;
}

const MIN_VALID_PACE_SEC_PER_KM = 90; // 1:30/km upper human sprint filter
const MAX_VALID_PACE_SEC_PER_KM = 2400; // 40:00/km slow walk floor

export function loadStreakProtectionPrefs(): StreakProtectionPrefs {
  try {
    const raw = localStorage.getItem(STREAK_PROTECTION_STORAGE_KEY);
    if (!raw) {
      return { freezeEnabled: false, dismissedWarningDateKey: null };
    }
    const parsed = JSON.parse(raw) as Partial<StreakProtectionPrefs>;
    return {
      freezeEnabled: Boolean(parsed?.freezeEnabled),
      dismissedWarningDateKey:
        typeof parsed?.dismissedWarningDateKey === 'string'
          ? parsed.dismissedWarningDateKey
          : null,
    };
  } catch {
    return { freezeEnabled: false, dismissedWarningDateKey: null };
  }
}

export function saveStreakProtectionPrefs(
  prefs: StreakProtectionPrefs
): StreakProtectionPrefs {
  try {
    localStorage.setItem(STREAK_PROTECTION_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
  return prefs;
}

export function getPersonalBestLabel(kind: PersonalBestKind): string {
  switch (kind) {
    case 'best_1km':
      return 'Best 1 km';
    case 'best_2km':
      return 'Best 2 km';
    case 'best_5km':
      return 'Best 5 km';
    case 'longest_run':
      return 'Longest Run';
  }
}

export function formatPersonalBestTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec <= 0) return '--';
  return formatDuration(sec);
}

export function formatPersonalBestDistance(km: number | null): string {
  if (km === null || !Number.isFinite(km) || km <= 0) return '--';
  return `${km.toFixed(2)} km`;
}

function extractBestTimeForTargetKm(run: RunRecord, targetKm: 1 | 2 | 5): number | null {
  const distKm = Number(run.distanceKm);
  const durSec = Number(run.movingDurationSec ?? run.durationSec);
  if (
    !Number.isFinite(distKm) ||
    distKm < targetKm - 0.002 ||
    !Number.isFinite(durSec) ||
    durSec <= 0
  ) {
    return null;
  }

  const avgPace = durSec / Math.max(0.01, distKm);
  if (
    !Number.isFinite(avgPace) ||
    avgPace < MIN_VALID_PACE_SEC_PER_KM ||
    avgPace > MAX_VALID_PACE_SEC_PER_KM
  ) {
    return null;
  }

  const fullSplits = Array.isArray(run.splits)
    ? run.splits.filter(
        (s) =>
          !s.isPartial &&
          Number.isFinite(s.splitDurationSec) &&
          s.splitDurationSec >= MIN_VALID_PACE_SEC_PER_KM &&
          s.splitDurationSec <= MAX_VALID_PACE_SEC_PER_KM
      )
    : [];

  let bestFromSplits: number | null = null;
  if (fullSplits.length >= targetKm) {
    for (let i = 0; i <= fullSplits.length - targetKm; i++) {
      let windowSec = 0;
      for (let j = 0; j < targetKm; j++) {
        windowSec += fullSplits[i + j].splitDurationSec;
      }
      if (bestFromSplits === null || windowSec < bestFromSplits) {
        bestFromSplits = windowSec;
      }
    }
  }

  const scaledRunSec = (durSec / distKm) * targetKm;
  if (bestFromSplits !== null) {
    return Math.round(bestFromSplits);
  }
  return Math.round(scaledRunSec);
}

/**
 * Returns true if a saved record is eligible to contribute to running Personal Bests.
 * Legacy records with no activityType remain eligible; explicitly non-running records
 * are excluded without modifying or discarding historical data.
 */
export function isEligibleForRunningPersonalBests(
  run: RunRecord | null | undefined
): run is RunRecord {
  if (!run || typeof run.id !== 'string' || !run.id.trim()) {
    return false;
  }
  if (run.activityType !== undefined && run.activityType !== null && run.activityType !== 'running') {
    return false;
  }
  return true;
}

function getSafeTimestampMs(iso: string | undefined): number {
  if (typeof iso !== 'string' || !iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Computes Personal Bests safely from existing and new eligible running records
 * (including legacy RunRecords missing newer fields) in deterministic chronological
 * order so each run that sets a new PB is tagged and equal-time ties resolve consistently.
 */
export function computePersonalBests(
  runs: RunRecord[],
  longestStreakDays = 0
): PersonalBestDataset {
  // Deduplicate by run.id (keep newest updatedAtIso/dateIso if duplicated)
  const byId = new Map<string, RunRecord>();
  for (const run of runs) {
    if (!isEligibleForRunningPersonalBests(run)) continue;
    const prev = byId.get(run.id);
    if (!prev) {
      byId.set(run.id, run);
      continue;
    }
    const prevMs = getSafeTimestampMs(prev.updatedAtIso ?? prev.dateIso);
    const nextMs = getSafeTimestampMs(run.updatedAtIso ?? run.dateIso);
    if (nextMs >= prevMs) {
      byId.set(run.id, run);
    }
  }

  const chronological = Array.from(byId.values()).sort((a, b) => {
    const timeDiff = getSafeTimestampMs(a.dateIso) - getSafeTimestampMs(b.dateIso);
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  let best1kmSec: number | null = null;
  let best1kmRunId: string | null = null;
  let best2kmSec: number | null = null;
  let best2kmRunId: string | null = null;
  let best5kmSec: number | null = null;
  let best5kmRunId: string | null = null;
  let longestRunKm: number | null = null;
  let longestRunId: string | null = null;

  const brokenPBsByRunId: Record<string, PersonalBestKind[]> = {};

  for (const run of chronological) {
    const badges: PersonalBestKind[] = [];

    const t1 = extractBestTimeForTargetKm(run, 1);
    if (t1 !== null && (best1kmSec === null || t1 < best1kmSec)) {
      best1kmSec = t1;
      best1kmRunId = run.id;
      badges.push('best_1km');
    }

    const t2 = extractBestTimeForTargetKm(run, 2);
    if (t2 !== null && (best2kmSec === null || t2 < best2kmSec)) {
      best2kmSec = t2;
      best2kmRunId = run.id;
      badges.push('best_2km');
    }

    const t5 = extractBestTimeForTargetKm(run, 5);
    if (t5 !== null && (best5kmSec === null || t5 < best5kmSec)) {
      best5kmSec = t5;
      best5kmRunId = run.id;
      badges.push('best_5km');
    }

    const dKm = Number(run.distanceKm);
    if (
      Number.isFinite(dKm) &&
      dKm >= 0.05 &&
      (longestRunKm === null || dKm > longestRunKm)
    ) {
      longestRunKm = Number(dKm.toFixed(3));
      longestRunId = run.id;
      badges.push('longest_run');
    }

    if (badges.length > 0) {
      brokenPBsByRunId[run.id] = badges;
    }
  }

  return {
    summary: {
      best1kmSec,
      best1kmRunId,
      best2kmSec,
      best2kmRunId,
      best5kmSec,
      best5kmRunId,
      longestRunKm,
      longestRunId,
      longestStreakDays: Math.max(0, Math.round(longestStreakDays)),
    },
    brokenPBsByRunId,
  };
}
