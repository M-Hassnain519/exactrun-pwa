import type { AppScreen } from '../types/run';

/** Routine active-run snapshot persistence throttle (within 5–10s target window). */
export const SNAPSHOT_ROUTINE_THROTTLE_MS = 7_500;

/** Delay before issuing a single getCurrentPosition fallback if watchPosition has not emitted yet. */
export const STARTUP_FALLBACK_DELAY_MS = 2_500;

/** Progressive GPS watchdog restart cooldowns: 15s -> 30s -> 60s. */
export const WATCHDOG_BACKOFF_STEPS_MS = [15_000, 30_000, 60_000] as const;

/** Default stall age before the GPS watchdog considers the watch silent. */
export const WATCHDOG_STALE_MS = 9_000;

/**
 * Determines whether high-accuracy watchPosition should be active.
 * Active on Calibration (initial GPS acquisition) and during live unpaused runs
 * (including auto-pause, which needs GPS updates to detect movement and resume).
 * Stopped on History, Rank, Profile, Summary, and during manual pause.
 */
export function shouldRunGpsWatch(
  activeScreen: AppScreen,
  isPaused: boolean
): boolean {
  return activeScreen === 'calibration' || (activeScreen === 'live' && !isPaused);
}

/**
 * When the app enters the background (visibility hidden), stop GPS only if the user is
 * still on Calibration without an active countdown. Live unpaused runs MUST keep tracking.
 */
export function shouldStopWatchOnBackground(
  activeScreen: AppScreen,
  isCountdownActive: boolean
): boolean {
  return activeScreen === 'calibration' && !isCountdownActive;
}

/** Returns progressive watchdog restart backoff delay (15s -> 30s -> 60s). */
export function getWatchdogBackoffMs(backoffStep: number): number {
  const safeIdx = Math.max(
    0,
    Math.min(WATCHDOG_BACKOFF_STEPS_MS.length - 1, Math.floor(backoffStep))
  );
  return WATCHDOG_BACKOFF_STEPS_MS[safeIdx];
}

/**
 * Evaluates whether the GPS watchdog should restart a stalled watchPosition.
 * Never restarts a healthy watch that has emitted a fix within staleThresholdMs.
 */
export function shouldRestartWatchdog(
  lastGpsEventMs: number,
  lastWatchRestartMs: number,
  nowMs: number,
  backoffStep: number,
  staleThresholdMs: number = WATCHDOG_STALE_MS
): boolean {
  if (lastGpsEventMs > 0 && nowMs - lastGpsEventMs <= staleThresholdMs) {
    return false;
  }
  const cooldownMs = getWatchdogBackoffMs(backoffStep);
  return nowMs - lastWatchRestartMs >= cooldownMs;
}

/**
 * Determines whether a routine (non-forced) run snapshot should be flushed to localStorage.
 * Skips redundant writes when no new data has arrived or the throttle window has not elapsed.
 */
export function shouldPersistRoutineSnapshot(
  nowMs: number,
  lastSavedMs: number,
  isDirty: boolean,
  throttleMs: number = SNAPSHOT_ROUTINE_THROTTLE_MS
): boolean {
  if (!isDirty) return false;
  return nowMs - lastSavedMs >= throttleMs;
}

/**
 * Computes delay in ms until the next whole-second boundary (+10ms cushion) so live
 * UI timers tick cleanly at ~1 Hz without drift or sub-frame jitter loops.
 */
export function getNextSecondTickDelayMs(elapsedMs: number): number {
  const safeMs = Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : 0;
  const msToNextSec = 1000 - (Math.floor(safeMs) % 1000);
  return Math.max(50, Math.min(1050, msToNextSec + 10));
}

/** Safely normalizes an optional geolocation altitude reading to a finite number or null. */
export function sanitizeAltitude(altitude: number | null | undefined): number | null {
  return typeof altitude === 'number' && Number.isFinite(altitude) ? altitude : null;
}

/**
 * Safely normalizes an optional GNSS Doppler speed (m/s) to a finite non-negative number or null.
 * Rejects negative, NaN, and Infinity values so callers fall back cleanly to position deltas.
 */
export function sanitizeDopplerSpeed(speed: number | null | undefined): number | null {
  if (typeof speed !== 'number' || !Number.isFinite(speed) || speed < 0) {
    return null;
  }
  return speed;
}

/**
 * Safely normalizes an optional GNSS heading (degrees [0, 360)) to a finite bearing or null.
 */
export function sanitizeHeading(heading: number | null | undefined): number | null {
  if (
    typeof heading !== 'number' ||
    !Number.isFinite(heading) ||
    heading < 0 ||
    heading >= 360
  ) {
    return null;
  }
  return heading;
}
