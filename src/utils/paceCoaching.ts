import type { RunGoalConfig } from '../types/run';

export type PaceCoachZone = 'on_target' | 'ahead' | 'behind';

export const PACE_COACH_MESSAGES: Record<PaceCoachZone, string> = {
  behind: 'You are behind target pace. Increase your pace slightly.',
  ahead: 'You are ahead of target pace. Maintain a controlled pace.',
  on_target: 'You are on target pace.',
};

/** Realistic pace bounds aligned with AntiDriftProcessor (1:40/km – 40:00/km). */
export const PACE_COACH_MIN_VALID_SEC_PER_KM = 100;
export const PACE_COACH_MAX_VALID_SEC_PER_KM = 2400;

/**
 * Hysteresis band around target pace:
 * - Enter 'ahead' when currentPace < targetPace - PACE_ENTRY_TOLERANCE_SEC
 * - Enter 'behind' when currentPace > targetPace + PACE_ENTRY_TOLERANCE_SEC
 * - Return to 'on_target' when |currentPace - targetPace| <= PACE_EXIT_TOLERANCE_SEC
 */
export const PACE_ENTRY_TOLERANCE_SEC = 5;
export const PACE_EXIT_TOLERANCE_SEC = 3;

/** Minimum consecutive ms in a new candidate zone before coaching triggers. */
export const MIN_STABLE_DURATION_MS = 8_000;

/** Minimum ms between any two spoken pace coaching announcements. */
export const COACHING_COOLDOWN_MS = 25_000;

/** Suppression window after km split, goal, interval, or countdown cues. */
export const PRIORITY_CUE_SUPPRESSION_MS = 8_000;

/** Wait for initial moving seconds before issuing pace coaching. */
export const INITIAL_WARMUP_SEC = 15;

export interface PaceCoachInput {
  nowMs: number;
  goal: Pick<RunGoalConfig, 'mode' | 'targetPaceSecPerKm'>;
  currentPaceSecPerKm: number | null;
  movingElapsedSec: number;
  isPaused: boolean;
  isAutoPaused: boolean;
  isGpsReliable: boolean;
  isSpeechBusy: boolean;
  isGoalCompleted?: boolean;
  voiceEnabled?: boolean;
}

export interface PaceCoachDecision {
  shouldAnnounce: boolean;
  zone: PaceCoachZone | null;
  message: string | null;
  reason:
    | 'announce'
    | 'ineligible_mode'
    | 'voice_disabled'
    | 'goal_completed'
    | 'paused'
    | 'gps_unreliable'
    | 'invalid_pace'
    | 'warmup'
    | 'priority_suppressed'
    | 'stabilizing'
    | 'initial_on_target'
    | 'same_zone'
    | 'cooldown'
    | 'speech_busy';
}

export function isPaceCoachingEligible(
  goal: Pick<RunGoalConfig, 'mode' | 'targetPaceSecPerKm'> | null | undefined
): goal is Pick<RunGoalConfig, 'mode'> & { targetPaceSecPerKm: number } {
  if (!goal || goal.mode !== 'target_pace') return false;
  return (
    typeof goal.targetPaceSecPerKm === 'number' &&
    Number.isFinite(goal.targetPaceSecPerKm) &&
    goal.targetPaceSecPerKm >= PACE_COACH_MIN_VALID_SEC_PER_KM &&
    goal.targetPaceSecPerKm <= PACE_COACH_MAX_VALID_SEC_PER_KM
  );
}

export function isValidCoachPace(paceSecPerKm: number | null | undefined): paceSecPerKm is number {
  return (
    typeof paceSecPerKm === 'number' &&
    Number.isFinite(paceSecPerKm) &&
    paceSecPerKm >= PACE_COACH_MIN_VALID_SEC_PER_KM &&
    paceSecPerKm <= PACE_COACH_MAX_VALID_SEC_PER_KM
  );
}

/**
 * Classify smoothed running pace relative to target pace with hysteresis.
 * Smaller sec/km means faster (ahead of target); larger means slower (behind target).
 */
export function classifyPaceZone(
  currentPaceSecPerKm: number,
  targetPaceSecPerKm: number,
  previousZone: PaceCoachZone | null
): PaceCoachZone {
  const delta = currentPaceSecPerKm - targetPaceSecPerKm;

  if (delta < -PACE_ENTRY_TOLERANCE_SEC) {
    return 'ahead';
  }
  if (delta > PACE_ENTRY_TOLERANCE_SEC) {
    return 'behind';
  }
  if (Math.abs(delta) <= PACE_EXIT_TOLERANCE_SEC) {
    return 'on_target';
  }

  // Within hysteresis buffer (3s < |delta| <= 5s): keep previous ahead/behind zone
  // to avoid flapping at the exact tolerance boundary.
  if (previousZone === 'ahead' && delta < 0) return 'ahead';
  if (previousZone === 'behind' && delta > 0) return 'behind';
  return 'on_target';
}

export class PaceCoachController {
  private lastAnnouncedZone: PaceCoachZone | null = null;
  private lastAnnouncedAtMs: number | null = null;
  private lastPriorityCueAtMs: number | null = null;
  private candidateZone: PaceCoachZone | null = null;
  private candidateSinceMs: number | null = null;

  reset(): void {
    this.lastAnnouncedZone = null;
    this.lastAnnouncedAtMs = null;
    this.lastPriorityCueAtMs = null;
    this.candidateZone = null;
    this.candidateSinceMs = null;
  }

  /**
   * Clear pending stability timers on pause, auto-pause, or GPS loss so stale
   * readings cannot trigger coaching immediately upon resume/recovery.
   */
  clearPendingCandidate(): void {
    this.candidateZone = null;
    this.candidateSinceMs = null;
  }

  /**
   * Mark a higher-priority spoken cue (km split, goal completion, interval phase,
   * or countdown go-signal) so pace coaching yields cleanly afterward.
   */
  markPriorityCue(nowMs: number): void {
    this.lastPriorityCueAtMs = nowMs;
    this.clearPendingCandidate();
  }

  /**
   * Commit that a coaching announcement was actually dispatched to speech synthesis.
   */
  markAnnounced(zone: PaceCoachZone, nowMs: number): void {
    this.lastAnnouncedZone = zone;
    this.lastAnnouncedAtMs = nowMs;
    this.clearPendingCandidate();
  }

  getLastAnnouncedZone(): PaceCoachZone | null {
    return this.lastAnnouncedZone;
  }

  evaluate(input: PaceCoachInput): PaceCoachDecision {
    const noAnnounce = (reason: PaceCoachDecision['reason']): PaceCoachDecision => ({
      shouldAnnounce: false,
      zone: null,
      message: null,
      reason,
    });

    if (!isPaceCoachingEligible(input.goal)) {
      this.clearPendingCandidate();
      return noAnnounce('ineligible_mode');
    }

    if (input.voiceEnabled === false) {
      this.clearPendingCandidate();
      return noAnnounce('voice_disabled');
    }

    if (input.isGoalCompleted) {
      this.clearPendingCandidate();
      return noAnnounce('goal_completed');
    }

    if (input.isPaused || input.isAutoPaused) {
      this.clearPendingCandidate();
      return noAnnounce('paused');
    }

    if (!input.isGpsReliable) {
      this.clearPendingCandidate();
      return noAnnounce('gps_unreliable');
    }

    if (!isValidCoachPace(input.currentPaceSecPerKm)) {
      this.clearPendingCandidate();
      return noAnnounce('invalid_pace');
    }

    if (!Number.isFinite(input.movingElapsedSec) || input.movingElapsedSec < INITIAL_WARMUP_SEC) {
      this.clearPendingCandidate();
      return noAnnounce('warmup');
    }

    if (
      this.lastPriorityCueAtMs !== null &&
      input.nowMs - this.lastPriorityCueAtMs < PRIORITY_CUE_SUPPRESSION_MS
    ) {
      this.clearPendingCandidate();
      return noAnnounce('priority_suppressed');
    }

    const referenceZone = this.lastAnnouncedZone ?? this.candidateZone;
    const zone = classifyPaceZone(
      input.currentPaceSecPerKm,
      input.goal.targetPaceSecPerKm,
      referenceZone
    );

    // Never repeat coaching while remaining in the same zone.
    if (zone === this.lastAnnouncedZone) {
      this.clearPendingCandidate();
      return noAnnounce('same_zone');
    }

    if (this.candidateZone !== zone || this.candidateSinceMs === null) {
      this.candidateZone = zone;
      this.candidateSinceMs = input.nowMs;
      return noAnnounce('stabilizing');
    }

    if (input.nowMs - this.candidateSinceMs < MIN_STABLE_DURATION_MS) {
      return noAnnounce('stabilizing');
    }

    // Do not announce "on target pace" at the very start before ever going ahead/behind.
    if (zone === 'on_target' && this.lastAnnouncedZone === null) {
      return noAnnounce('initial_on_target');
    }

    if (
      this.lastAnnouncedAtMs !== null &&
      input.nowMs - this.lastAnnouncedAtMs < COACHING_COOLDOWN_MS
    ) {
      return noAnnounce('cooldown');
    }

    if (input.isSpeechBusy) {
      return noAnnounce('speech_busy');
    }

    return {
      shouldAnnounce: true,
      zone,
      message: PACE_COACH_MESSAGES[zone],
      reason: 'announce',
    };
  }
}
