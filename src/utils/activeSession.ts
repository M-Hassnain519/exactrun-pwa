import { RunGoalConfig, SplitRecord } from '../types/run';
import { sanitizeGoalConfig } from './goalMode';
import { AntiDriftSnapshot } from './gpsAccuracyEngine';

export const ACTIVE_SESSION_KEY = 'exactrun_active_session_v1';
export const RUN_ENDED_EVENT = 'exactrun:run-ended';
const MAX_SESSION_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface SavedPositionSnapshot {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

export interface ActiveRunSessionSnapshot {
  version: 1;
  sessionId?: string;
  savedAtMs: number;
  runStartIso: string;
  runStartMs?: number;
  targetKm: number | null;
  goalConfig?: RunGoalConfig | null;
  goalTargetCompleted?: boolean;
  intervalPhase?: 'work' | 'rest' | 'done';
  intervalRound?: number;
  intervalPhaseStartDistM?: number;
  intervalPhaseStartElapsedSec?: number;
  isPaused: boolean;
  autoPauseEnabled?: boolean;
  isAutoPaused?: boolean;
  lastMovementAtMs?: number;
  accumulatedActiveMs: number;
  activeSegmentStartMs: number | null;
  lastRecordedKm: number;
  lastSplitElapsedSec: number;
  splits: SplitRecord[];
  lastRecordedHalfKm: number;
  lastHalfKmSplitElapsedSec: number;
  splits500m: SplitRecord[];
  routeElevations?: Array<number | null>;
  lastKnownPosition?: SavedPositionSnapshot | null;
  processor: AntiDriftSnapshot;
}

function parseSavedPosition(raw: unknown): SavedPositionSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<SavedPositionSnapshot>;
  if (
    typeof candidate.lat !== 'number' ||
    !Number.isFinite(candidate.lat) ||
    Math.abs(candidate.lat) > 90 ||
    typeof candidate.lng !== 'number' ||
    !Number.isFinite(candidate.lng) ||
    Math.abs(candidate.lng) > 180 ||
    typeof candidate.accuracy !== 'number' ||
    !Number.isFinite(candidate.accuracy) ||
    candidate.accuracy <= 0 ||
    typeof candidate.timestamp !== 'number' ||
    !Number.isFinite(candidate.timestamp)
  ) {
    return null;
  }
  return {
    lat: candidate.lat,
    lng: candidate.lng,
    accuracy: candidate.accuracy,
    timestamp: candidate.timestamp,
  };
}

function sanitizeSplitList(raw: unknown): SplitRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is SplitRecord => {
    if (!item || typeof item !== 'object') return false;
    const s = item as Partial<SplitRecord>;
    return (
      typeof s.kmIndex === 'number' &&
      Number.isFinite(s.kmIndex) &&
      s.kmIndex >= 1 &&
      typeof s.splitDurationSec === 'number' &&
      Number.isFinite(s.splitDurationSec) &&
      s.splitDurationSec > 0 &&
      typeof s.cumulativeDurationSec === 'number' &&
      Number.isFinite(s.cumulativeDurationSec) &&
      s.cumulativeDurationSec > 0 &&
      typeof s.paceSecPerKm === 'number' &&
      Number.isFinite(s.paceSecPerKm) &&
      s.paceSecPerKm > 0
    );
  });
}

function isValidProcessorSnapshot(raw: unknown): raw is AntiDriftSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Partial<AntiDriftSnapshot>;
  return (
    typeof p.totalDistanceMeters === 'number' &&
    Number.isFinite(p.totalDistanceMeters) &&
    p.totalDistanceMeters >= 0 &&
    Array.isArray(p.acceptedRoute) &&
    Boolean(p.kalman && typeof p.kalman === 'object')
  );
}

export function saveActiveRunSession(snapshot: ActiveRunSessionSnapshot): boolean {
  try {
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    // Quota fallback: drop optional elevation array to keep route, distance, time, and splits safe
    try {
      const compact: ActiveRunSessionSnapshot = {
        ...snapshot,
        routeElevations: undefined,
      };
      localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(compact));
      return true;
    } catch {
      return false;
    }
  }
}

export function loadActiveRunSession(): ActiveRunSessionSnapshot | null {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveRunSessionSnapshot>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.savedAtMs !== 'number' ||
      !Number.isFinite(parsed.savedAtMs) ||
      Date.now() - parsed.savedAtMs > MAX_SESSION_AGE_MS ||
      parsed.savedAtMs > Date.now() + 60_000 ||
      typeof parsed.accumulatedActiveMs !== 'number' ||
      !Number.isFinite(parsed.accumulatedActiveMs) ||
      parsed.accumulatedActiveMs < 0 ||
      !isValidProcessorSnapshot(parsed.processor)
    ) {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
      return null;
    }

    const fallbackStartMs =
      typeof parsed.runStartIso === 'string' &&
      Number.isFinite(new Date(parsed.runStartIso).getTime())
        ? new Date(parsed.runStartIso).getTime()
        : parsed.savedAtMs;

    const rawStartMs =
      typeof parsed.runStartMs === 'number' && Number.isFinite(parsed.runStartMs)
        ? parsed.runStartMs
        : fallbackStartMs;
    const safeStartMs = Math.min(parsed.savedAtMs, rawStartMs);

    const validPhase =
      parsed.intervalPhase === 'work' ||
      parsed.intervalPhase === 'rest' ||
      parsed.intervalPhase === 'done'
        ? parsed.intervalPhase
        : 'work';

    const sanitizedSplits = sanitizeSplitList(parsed.splits);
    const sanitizedSplits500m = sanitizeSplitList(parsed.splits500m);

    return {
      version: 1,
      sessionId:
        typeof parsed.sessionId === 'string' && parsed.sessionId.trim().length >= 6
          ? parsed.sessionId.trim()
          : `run_${safeStartMs}`,
      savedAtMs: parsed.savedAtMs,
      runStartIso:
        typeof parsed.runStartIso === 'string' && parsed.runStartIso.length >= 10
          ? parsed.runStartIso
          : new Date(safeStartMs).toISOString(),
      runStartMs: safeStartMs,
      targetKm:
        typeof parsed.targetKm === 'number' && parsed.targetKm > 0 && parsed.targetKm <= 500
          ? parsed.targetKm
          : null,
      goalConfig: parsed.goalConfig ? sanitizeGoalConfig(parsed.goalConfig) : null,
      goalTargetCompleted: Boolean(parsed.goalTargetCompleted),
      intervalPhase: validPhase,
      intervalRound: Math.max(1, Math.floor(Number(parsed.intervalRound) || 1)),
      intervalPhaseStartDistM: Math.max(
        0,
        Number(parsed.intervalPhaseStartDistM) || 0
      ),
      intervalPhaseStartElapsedSec: Math.max(
        0,
        Number(parsed.intervalPhaseStartElapsedSec) || 0
      ),
      isPaused: Boolean(parsed.isPaused),
      autoPauseEnabled: Boolean(parsed.autoPauseEnabled),
      isAutoPaused: Boolean(parsed.isAutoPaused),
      lastMovementAtMs:
        typeof parsed.lastMovementAtMs === 'number' && Number.isFinite(parsed.lastMovementAtMs)
          ? parsed.lastMovementAtMs
          : parsed.savedAtMs,
      accumulatedActiveMs: Math.max(0, parsed.accumulatedActiveMs),
      activeSegmentStartMs:
        typeof parsed.activeSegmentStartMs === 'number' &&
        Number.isFinite(parsed.activeSegmentStartMs) &&
        parsed.activeSegmentStartMs <= Date.now() + 60_000
          ? parsed.activeSegmentStartMs
          : null,
      lastRecordedKm: Math.max(0, Math.floor(parsed.lastRecordedKm ?? 0)),
      lastSplitElapsedSec: Math.max(0, Number(parsed.lastSplitElapsedSec) || 0),
      splits: sanitizedSplits,
      lastRecordedHalfKm: Math.max(0, Math.floor(parsed.lastRecordedHalfKm ?? 0)),
      lastHalfKmSplitElapsedSec: Math.max(
        0,
        Number(parsed.lastHalfKmSplitElapsedSec) || 0
      ),
      splits500m: sanitizedSplits500m,
      routeElevations: Array.isArray(parsed.routeElevations)
        ? parsed.routeElevations
        : undefined,
      lastKnownPosition: parseSavedPosition(parsed.lastKnownPosition),
      processor: parsed.processor,
    };
  } catch {
    try {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    return null;
  }
}

export function clearActiveRunSession(): void {
  try {
    localStorage.removeItem(ACTIVE_SESSION_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(RUN_ENDED_EVENT));
    }
  } catch {
    // Ignore storage errors
  }
}

/** Max offline gap (ms) during an unpaused reload before capping moving time at last savedAtMs. */
export const RESTORE_MAX_OFFLINE_GAP_MS = 30_000;

export interface RestoredSessionTiming {
  accumulatedActiveMs: number;
  activeSegmentStartMs: number | null;
  elapsedSec: number;
  wasCapped: boolean;
}

/**
 * Restores active run timing safely across reloads and interruptions:
 * - Paused / auto-paused sessions keep exact accumulatedActiveMs with null activeSegmentStartMs.
 * - Brief unpaused reloads (<= 30s) continue seamlessly from activeSegmentStartMs.
 * - Long unpaused interruptions (> 30s) cap active moving time at savedAtMs so offline
 *   downtime never adds phantom duration, then restart timing cleanly at nowMs.
 */
export function computeRestoredTiming(
  snapshot: Pick<
    ActiveRunSessionSnapshot,
    'accumulatedActiveMs' | 'activeSegmentStartMs' | 'isPaused' | 'isAutoPaused' | 'savedAtMs'
  >,
  nowMs: number = Date.now(),
  maxOfflineGapMs: number = RESTORE_MAX_OFFLINE_GAP_MS
): RestoredSessionTiming {
  const baseMs = Math.max(0, Number.isFinite(snapshot.accumulatedActiveMs) ? snapshot.accumulatedActiveMs : 0);

  if (
    snapshot.isPaused ||
    snapshot.isAutoPaused ||
    snapshot.activeSegmentStartMs === null ||
    !Number.isFinite(snapshot.activeSegmentStartMs)
  ) {
    return {
      accumulatedActiveMs: baseMs,
      activeSegmentStartMs: null,
      elapsedSec: baseMs / 1000,
      wasCapped: false,
    };
  }

  const offlineGapMs = Math.max(0, nowMs - snapshot.savedAtMs);
  if (offlineGapMs > maxOfflineGapMs) {
    const cappedActiveMs =
      baseMs + Math.max(0, snapshot.savedAtMs - snapshot.activeSegmentStartMs);
    return {
      accumulatedActiveMs: cappedActiveMs,
      activeSegmentStartMs: nowMs,
      elapsedSec: cappedActiveMs / 1000,
      wasCapped: true,
    };
  }

  const runningMs = baseMs + Math.max(0, nowMs - snapshot.activeSegmentStartMs);
  return {
    accumulatedActiveMs: baseMs,
    activeSegmentStartMs: snapshot.activeSegmentStartMs,
    elapsedSec: runningMs / 1000,
    wasCapped: false,
  };
}
