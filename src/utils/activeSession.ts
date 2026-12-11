import { SplitRecord } from '../types/run';
import { AntiDriftSnapshot } from './gpsAccuracyEngine';

export const ACTIVE_SESSION_KEY = 'exactrun_active_session_v1';
export const RUN_ENDED_EVENT = 'exactrun:run-ended';
const MAX_SESSION_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface ActiveRunSessionSnapshot {
  version: 1;
  savedAtMs: number;
  runStartIso: string;
  targetKm: number | null;
  isPaused: boolean;
  accumulatedActiveMs: number;
  activeSegmentStartMs: number | null;
  lastRecordedKm: number;
  lastSplitElapsedSec: number;
  splits: SplitRecord[];
  lastRecordedHalfKm: number;
  lastHalfKmSplitElapsedSec: number;
  splits500m: SplitRecord[];
  processor: AntiDriftSnapshot;
}

export function saveActiveRunSession(snapshot: ActiveRunSessionSnapshot): void {
  try {
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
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
      typeof parsed.accumulatedActiveMs !== 'number' ||
      !Number.isFinite(parsed.accumulatedActiveMs) ||
      !parsed.processor
    ) {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
      return null;
    }

    return {
      version: 1,
      savedAtMs: parsed.savedAtMs,
      runStartIso:
        typeof parsed.runStartIso === 'string' && parsed.runStartIso.length >= 10
          ? parsed.runStartIso
          : new Date(parsed.savedAtMs).toISOString(),
      targetKm:
        typeof parsed.targetKm === 'number' && parsed.targetKm > 0 && parsed.targetKm <= 500
          ? parsed.targetKm
          : null,
      isPaused: Boolean(parsed.isPaused),
      accumulatedActiveMs: Math.max(0, parsed.accumulatedActiveMs),
      activeSegmentStartMs:
        typeof parsed.activeSegmentStartMs === 'number' &&
        Number.isFinite(parsed.activeSegmentStartMs)
          ? parsed.activeSegmentStartMs
          : null,
      lastRecordedKm: Math.max(0, Math.floor(parsed.lastRecordedKm ?? 0)),
      lastSplitElapsedSec: Math.max(0, Number(parsed.lastSplitElapsedSec) || 0),
      splits: Array.isArray(parsed.splits) ? parsed.splits : [],
      lastRecordedHalfKm: Math.max(0, Math.floor(parsed.lastRecordedHalfKm ?? 0)),
      lastHalfKmSplitElapsedSec: Math.max(
        0,
        Number(parsed.lastHalfKmSplitElapsedSec) || 0
      ),
      splits500m: Array.isArray(parsed.splits500m) ? parsed.splits500m : [],
      processor: parsed.processor,
    };
  } catch {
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
