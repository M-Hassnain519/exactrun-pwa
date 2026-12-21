import { FilterStats, GpsPoint, SignalQuality } from '../types/run';

const EARTH_RADIUS_M = 6371000;
export const MAX_ACCEPTED_ACCURACY_M = 15;
export const GRACE_MAX_ACCURACY_M = 28;
export const ACCURACY_GRACE_WINDOW_MS = 2_500;
export const STRONG_ACCURACY_THRESHOLD_M = 8;
export const MIN_DISPLACEMENT_M = 2.5;
export const MAX_RUNNING_SPEED_MPS = 13.0; // 46.8 km/h (supports sprint bursts + GPS noise)
const RAW_SPIKE_SPEED_MPS = 15.5; // 55.8 km/h pre-Kalman teleport guard
const GRACE_MIN_DISPLACEMENT_M = 4.5;
const GRACE_MAX_SPEED_MPS = 11.5; // 41.4 km/h ceiling for 15-28m grace fixes
const STATIONARY_CREEP_SPEED_MPS = 0.55; // < 1.98 km/h drift while standing still

const MIN_PACE_DISTANCE_M = 50;
const MIN_PACE_MOVING_SEC = 10;
const MIN_PACE_ACCEPTED_POINTS = 3;
const MIN_VALID_PACE_SEC_PER_KM = 100; // 1:40 /km realistic sprint ceiling
const MAX_VALID_PACE_SEC_PER_KM = 2400; // 40:00 /km slow walk floor
const MAX_IDLE_GAP_MS = 15_000;
const MIN_ACTIVE_GAP_SPEED_MPS = 0.35;
const REANCHOR_MIN_GAP_MS = 3_000;
const REANCHOR_MAX_CREDIT_SPEED_MPS = 8.0; // ~2:05 /km realistic gap recovery ceiling
const LARGE_REANCHOR_DISTANCE_M = 100;
const LARGE_REANCHOR_MAX_HEADING_DIFF_DEG = 75;
const DOPPLER_STATIONARY_MAX_MPS = 0.35; // < 1.26 km/h secondary stationary confirmation
const DRIFT_LOOP_MAX_WINDOW_SEC = 180; // Keep stationary loop protection active across long red-light stops

export interface ProcessReadingOptions {
  speed?: number | null;
  heading?: number | null;
}

function bearingDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(p2);
  const x =
    Math.cos(p1) * Math.sin(p2) -
    Math.sin(p1) * Math.cos(p2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function angleDiffDegrees(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function normalizeDopplerSpeed(speed: number | null | undefined): number | null {
  return typeof speed === 'number' && Number.isFinite(speed) && speed >= 0
    ? speed
    : null;
}

export interface KalmanSnapshot {
  lat: number | null;
  lng: number | null;
  variance: number;
  lastTimestamp: number;
}

export interface AntiDriftSnapshot {
  kalman: KalmanSnapshot;
  lastAcceptedPoint: GpsPoint | null;
  lastProcessedTimestamp: number;
  totalDistanceMeters: number;
  movingTimeMs?: number;
  smoothedAvgPaceSecPerKm?: number | null;
  acceptedRoute: GpsPoint[];
  paceWindow: PaceSample[];
  stats: FilterStats;
}

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Validate that coordinates and horizontal accuracy represent a real, finite WGS84 fix.
 * Rejects NaN/Infinity, out-of-range lat/lng, non-positive accuracy, and (0, 0) Null Island glitches.
 */
export function isValidGpsCoordinate(
  lat: number,
  lng: number,
  accuracy: number
): boolean {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    !Number.isFinite(accuracy) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180 ||
    accuracy <= 0
  ) {
    return false;
  }
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) {
    return false;
  }
  return true;
}

/**
 * Classify GPS horizontal accuracy (meters) into Excellent/Strong (<8m), Good (8-15m), or Weak (>15m or invalid).
 */
export function classifySignalQuality(accuracy: number): 'strong' | 'good' | 'weak' {
  if (!Number.isFinite(accuracy) || accuracy <= 0) {
    return 'weak';
  }
  if (accuracy < STRONG_ACCURACY_THRESHOLD_M) {
    return 'strong';
  }
  if (accuracy <= MAX_ACCEPTED_ACCURACY_M) {
    return 'good';
  }
  return 'weak';
}

interface KalmanPreviewResult {
  lat: number;
  lng: number;
  nextVariance: number;
  nextTimestamp: number;
}

interface KalmanPreviewOptions {
  allowSnapBack?: boolean;
  estimatedSpeedMps?: number;
}

/**
 * Lightweight 1D Kalman Filter operating independently on latitude and longitude
 * with shared variance tracked in meters^2 so process noise and GPS accuracy
 * (meters) combine cleanly without latitude distortion.
 * Supports non-mutating preview so rejected spikes never poison filter state,
 * and dynamic process noise so fast sprints track tightly without lagging behind.
 */
export class KalmanCoordinateFilter {
  private lat: number | null = null;
  private lng: number | null = null;
  private variance = -1; // m^2
  private lastTimestamp = 0;
  private readonly baseQMetersPerSecond: number;

  constructor(qMetersPerSecond = 2.6) {
    this.baseQMetersPerSecond = qMetersPerSecond;
  }

  reset(): void {
    this.lat = null;
    this.lng = null;
    this.variance = -1;
    this.lastTimestamp = 0;
  }

  setAnchor(
    lat: number,
    lng: number,
    accuracyMeters: number,
    timestamp: number
  ): void {
    const safeAccuracy = Math.max(1, accuracyMeters);
    this.lat = lat;
    this.lng = lng;
    this.variance = safeAccuracy * safeAccuracy;
    this.lastTimestamp = timestamp;
  }

  exportSnapshot(): KalmanSnapshot {
    return {
      lat: this.lat,
      lng: this.lng,
      variance: this.variance,
      lastTimestamp: this.lastTimestamp,
    };
  }

  restoreSnapshot(snapshot: Partial<KalmanSnapshot> | null | undefined): void {
    if (!snapshot || typeof snapshot !== 'object') {
      this.reset();
      return;
    }
    this.lat =
      typeof snapshot.lat === 'number' && Number.isFinite(snapshot.lat) && Math.abs(snapshot.lat) <= 90
        ? snapshot.lat
        : null;
    this.lng =
      typeof snapshot.lng === 'number' && Number.isFinite(snapshot.lng) && Math.abs(snapshot.lng) <= 180
        ? snapshot.lng
        : null;
    this.variance =
      typeof snapshot.variance === 'number' && Number.isFinite(snapshot.variance)
        ? snapshot.variance
        : -1;
    this.lastTimestamp =
      typeof snapshot.lastTimestamp === 'number' && Number.isFinite(snapshot.lastTimestamp)
        ? snapshot.lastTimestamp
        : 0;
    if (this.lat === null || this.lng === null) {
      this.variance = -1;
    }
  }

  preview(
    rawLat: number,
    rawLng: number,
    accuracyMeters: number,
    timestamp: number,
    options: KalmanPreviewOptions = {}
  ): KalmanPreviewResult {
    const safeAccuracy = Math.max(1, accuracyMeters);

    if (this.variance < 0 || this.lat === null || this.lng === null) {
      return {
        lat: rawLat,
        lng: rawLng,
        nextVariance: safeAccuracy * safeAccuracy,
        nextTimestamp: timestamp,
      };
    }

    // Allow variance to expand up to 120s across screen-off / background gaps
    const dtSec = Math.max(0.05, Math.min(120, (timestamp - this.lastTimestamp) / 1000));

    // Scale process noise dynamically with plausible running/sprint speed so fast sprints
    // track turns cleanly without lag, while low speeds stay tightly damped against drift.
    const speedEstimate = Math.max(0, Math.min(MAX_RUNNING_SPEED_MPS, options.estimatedSpeedMps ?? 0));
    const q =
      speedEstimate >= 2.0
        ? Math.max(this.baseQMetersPerSecond, speedEstimate * 0.85)
        : speedEstimate < 0.7
        ? Math.min(this.baseQMetersPerSecond, 1.8)
        : this.baseQMetersPerSecond;

    const predictedVariance = this.variance + dtSec * q * q;

    // Update step: Kalman gain K = P / (P + R)
    const measurementVariance = safeAccuracy * safeAccuracy;
    let kalmanGain = predictedVariance / (predictedVariance + measurementVariance);

    // Only force snap-back after a genuine GPS signal gap (not while stationary fixes keep arriving).
    // For degraded (>15m) grace readings, lightly cap gain so noisier fixes don't pull the track.
    if (options.allowSnapBack && safeAccuracy <= MAX_ACCEPTED_ACCURACY_M && dtSec >= 5) {
      kalmanGain = Math.max(kalmanGain, 0.72);
    } else if (safeAccuracy > MAX_ACCEPTED_ACCURACY_M) {
      kalmanGain = Math.min(kalmanGain, 0.45);
    }

    const nextLat = this.lat + kalmanGain * (rawLat - this.lat);
    const nextLng = this.lng + kalmanGain * (rawLng - this.lng);
    const nextVariance = (1 - kalmanGain) * predictedVariance;

    return {
      lat: nextLat,
      lng: nextLng,
      nextVariance,
      nextTimestamp: timestamp,
    };
  }

  commit(previewResult: KalmanPreviewResult): void {
    this.lat = previewResult.lat;
    this.lng = previewResult.lng;
    this.variance = previewResult.nextVariance;
    this.lastTimestamp = previewResult.nextTimestamp;
  }

  process(
    rawLat: number,
    rawLng: number,
    accuracyMeters: number,
    timestamp: number
  ): { lat: number; lng: number } {
    const next = this.preview(rawLat, rawLng, accuracyMeters, timestamp);
    this.commit(next);
    return { lat: next.lat, lng: next.lng };
  }
}

export interface ProcessReadingResult {
  accepted: boolean;
  reanchored?: boolean;
  rejectionReason?: 'weak_signal' | 'micro_jump' | 'speed_spike' | 'duplicate_timestamp';
  signalQuality: SignalQuality;
  deltaMeters: number;
  totalDistanceMeters: number;
  movingTimeSec: number;
  smoothedPoint?: GpsPoint;
  currentPaceSecPerKm: number | null;
  avgPaceSecPerKm: number | null;
}

interface PaceSample {
  timestamp: number;
  distanceMeters: number;
}

interface StationaryBreakoutCandidate {
  timestamp: number;
  distanceFromAnchorM: number;
}

/**
 * Multi-layer anti-drift engine:
 * 1. Accuracy Gate: accepts <= 15m fixes immediately and 15-28m grace fixes after >= 2.5s gap
 * 2. Speed-Adaptive 1D Kalman Coordinate Filter: damps stationary drift tightly while scaling
 *    process noise during fast sprints so rapid pace changes & turns never lag or cut corners
 * 3. Stationary Breakout & Oscillation Gate: stops GPS jitter from accumulating while standing
 *    still without dropping real slow walks or breakout strides
 * 4. Speed & Spike Recovery Gate: supports high-speed sprints up to 13 m/s (with sub-second batch
 *    protection) and credits legitimate distance when recovering across gaps
 * 5. Dynamic Moving-Time Pace: computes live pace from valid distance and moving time
 */
export class AntiDriftProcessor {
  private kalman = new KalmanCoordinateFilter(2.6);
  private lastAcceptedPoint: GpsPoint | null = null;
  private lastProcessedTimestamp = 0;
  private lastGoodAccuracyTimestamp = 0;
  private lastStationaryFixTimestamp = 0;
  private totalDistanceMeters = 0;
  private movingTimeMs = 0;
  private smoothedAvgPaceSecPerKm: number | null = null;
  private smoothedCurrentPaceSecPerKm: number | null = null;
  private pendingReanchor: GpsPoint | null = null;
  private pendingBreakout: StationaryBreakoutCandidate | null = null;
  private acceptedRoute: GpsPoint[] = [];
  private paceWindow: PaceSample[] = [];
  private stats: FilterStats = {
    totalReadings: 0,
    rejectedAccuracy: 0,
    rejectedMicroJump: 0,
    rejectedSpeedSpike: 0,
    acceptedPoints: 0,
  };

  reset(): void {
    this.kalman.reset();
    this.lastAcceptedPoint = null;
    this.lastProcessedTimestamp = 0;
    this.lastGoodAccuracyTimestamp = 0;
    this.lastStationaryFixTimestamp = 0;
    this.totalDistanceMeters = 0;
    this.movingTimeMs = 0;
    this.smoothedAvgPaceSecPerKm = null;
    this.smoothedCurrentPaceSecPerKm = null;
    this.pendingReanchor = null;
    this.pendingBreakout = null;
    this.acceptedRoute = [];
    this.paceWindow = [];
    this.stats = {
      totalReadings: 0,
      rejectedAccuracy: 0,
      rejectedMicroJump: 0,
      rejectedSpeedSpike: 0,
      acceptedPoints: 0,
    };
  }

  exportSnapshot(): AntiDriftSnapshot {
    return {
      kalman: this.kalman.exportSnapshot(),
      lastAcceptedPoint: this.lastAcceptedPoint ? { ...this.lastAcceptedPoint } : null,
      lastProcessedTimestamp: this.lastProcessedTimestamp,
      totalDistanceMeters: this.totalDistanceMeters,
      movingTimeMs: this.movingTimeMs,
      smoothedAvgPaceSecPerKm: this.smoothedAvgPaceSecPerKm,
      acceptedRoute: this.acceptedRoute.map((pt) => ({ ...pt })),
      paceWindow: this.paceWindow.map((s) => ({ ...s })),
      stats: { ...this.stats },
    };
  }

  restoreSnapshot(snapshot: AntiDriftSnapshot): void {
    if (!snapshot || typeof snapshot !== 'object') {
      this.reset();
      return;
    }
    this.kalman.restoreSnapshot(snapshot.kalman);
    const validLastPt =
      snapshot.lastAcceptedPoint &&
      isValidGpsCoordinate(
        snapshot.lastAcceptedPoint.lat,
        snapshot.lastAcceptedPoint.lng,
        snapshot.lastAcceptedPoint.accuracy
      ) &&
      Number.isFinite(snapshot.lastAcceptedPoint.timestamp)
        ? { ...snapshot.lastAcceptedPoint }
        : null;
    this.lastAcceptedPoint = validLastPt;
    this.lastProcessedTimestamp =
      typeof snapshot.lastProcessedTimestamp === 'number' &&
      Number.isFinite(snapshot.lastProcessedTimestamp)
        ? snapshot.lastProcessedTimestamp
        : 0;
    this.lastGoodAccuracyTimestamp = this.lastAcceptedPoint?.timestamp ?? this.lastProcessedTimestamp;
    this.lastStationaryFixTimestamp = this.lastAcceptedPoint?.timestamp ?? 0;
    this.totalDistanceMeters =
      typeof snapshot.totalDistanceMeters === 'number' &&
      Number.isFinite(snapshot.totalDistanceMeters) &&
      snapshot.totalDistanceMeters >= 0
        ? snapshot.totalDistanceMeters
        : 0;
    this.movingTimeMs =
      typeof snapshot.movingTimeMs === 'number' &&
      Number.isFinite(snapshot.movingTimeMs) &&
      snapshot.movingTimeMs >= 0
        ? snapshot.movingTimeMs
        : 0;
    this.smoothedAvgPaceSecPerKm =
      typeof snapshot.smoothedAvgPaceSecPerKm === 'number' &&
      Number.isFinite(snapshot.smoothedAvgPaceSecPerKm) &&
      snapshot.smoothedAvgPaceSecPerKm >= MIN_VALID_PACE_SEC_PER_KM &&
      snapshot.smoothedAvgPaceSecPerKm <= MAX_VALID_PACE_SEC_PER_KM
        ? snapshot.smoothedAvgPaceSecPerKm
        : null;
    this.smoothedCurrentPaceSecPerKm = null;
    this.pendingReanchor = null;
    this.pendingBreakout = null;
    this.acceptedRoute = Array.isArray(snapshot.acceptedRoute)
      ? snapshot.acceptedRoute
          .filter(
            (pt) =>
              pt &&
              isValidGpsCoordinate(pt.lat, pt.lng, pt.accuracy) &&
              Number.isFinite(pt.timestamp)
          )
          .map((pt) => ({ ...pt }))
      : [];
    this.paceWindow = Array.isArray(snapshot.paceWindow)
      ? snapshot.paceWindow
          .filter(
            (s) =>
              s &&
              typeof s.timestamp === 'number' &&
              Number.isFinite(s.timestamp) &&
              typeof s.distanceMeters === 'number' &&
              Number.isFinite(s.distanceMeters) &&
              s.distanceMeters >= 0
          )
          .map((s) => ({ ...s }))
      : [];
    this.stats =
      snapshot.stats &&
      typeof snapshot.stats.totalReadings === 'number' &&
      typeof snapshot.stats.acceptedPoints === 'number'
        ? {
            totalReadings: Math.max(0, Math.floor(snapshot.stats.totalReadings)),
            rejectedAccuracy: Math.max(0, Math.floor(Number(snapshot.stats.rejectedAccuracy) || 0)),
            rejectedMicroJump: Math.max(0, Math.floor(Number(snapshot.stats.rejectedMicroJump) || 0)),
            rejectedSpeedSpike: Math.max(0, Math.floor(Number(snapshot.stats.rejectedSpeedSpike) || 0)),
            acceptedPoints: Math.max(0, Math.floor(snapshot.stats.acceptedPoints)),
          }
        : {
            totalReadings: 0,
            rejectedAccuracy: 0,
            rejectedMicroJump: 0,
            rejectedSpeedSpike: 0,
            acceptedPoints: this.acceptedRoute.length,
          };
  }

  /**
   * Call when resuming after a pause so elapsed pause time does not distort
   * the speed gate or rolling current pace window.
   */
  resetAnchorOnResume(): void {
    this.lastAcceptedPoint = null;
    this.pendingReanchor = null;
    this.pendingBreakout = null;
    this.lastStationaryFixTimestamp = 0;
    this.kalman.reset();
    this.paceWindow = [];
    this.smoothedCurrentPaceSecPerKm = null;
  }

  private tryRecoverReanchor(
    rawLat: number,
    rawLng: number,
    accuracy: number,
    timestamp: number,
    quality: SignalQuality
  ): ProcessReadingResult | null {
    if (accuracy > MAX_ACCEPTED_ACCURACY_M) {
      return null;
    }

    const candidate: GpsPoint = {
      lat: rawLat,
      lng: rawLng,
      accuracy,
      timestamp,
    };

    if (this.pendingReanchor) {
      const gapSec = (timestamp - this.pendingReanchor.timestamp) / 1000;
      if (gapSec >= 0.4 && gapSec <= 15) {
        const pairDeltaM = haversineMeters(
          this.pendingReanchor.lat,
          this.pendingReanchor.lng,
          rawLat,
          rawLng
        );
        const pairSpeedMps = pairDeltaM / Math.max(0.8, gapSec);

        // 2 consecutive accurate readings moving at plausible running/sprint speed confirm real location
        if (pairSpeedMps <= MAX_RUNNING_SPEED_MPS && pairDeltaM <= 220) {
          let creditedDeltaM = 0;
          if (this.lastAcceptedPoint) {
            const anchorDistM = haversineMeters(
              this.lastAcceptedPoint.lat,
              this.lastAcceptedPoint.lng,
              rawLat,
              rawLng
            );
            const anchorGapMs = timestamp - this.lastAcceptedPoint.timestamp;
            const anchorGapSec = Math.max(1, anchorGapMs / 1000);
            const anchorSpeedMps = anchorDistM / anchorGapSec;
            // Only credit gap distance across genuine elapsed time at sustainable running speeds;
            // reject short multipath bounces or vehicle teleports so phantom distance is never added.
            if (
              anchorGapMs >= REANCHOR_MIN_GAP_MS &&
              anchorSpeedMps <= REANCHOR_MAX_CREDIT_SPEED_MPS &&
              anchorDistM <= 400 &&
              this.isLargeJumpConsistent(
                this.lastAcceptedPoint.lat,
                this.lastAcceptedPoint.lng,
                rawLat,
                rawLng,
                anchorDistM,
                anchorSpeedMps
              )
            ) {
              creditedDeltaM = anchorDistM;
              this.totalDistanceMeters += anchorDistM;
              if (anchorGapMs <= MAX_IDLE_GAP_MS || anchorSpeedMps >= MIN_ACTIVE_GAP_SPEED_MPS) {
                this.movingTimeMs += anchorGapMs;
              }
            }
          }

          this.pendingReanchor = null;
          this.pendingBreakout = null;
          this.kalman.setAnchor(rawLat, rawLng, accuracy, timestamp);
          this.lastAcceptedPoint = candidate;
          this.acceptedRoute.push(candidate);
          this.stats.acceptedPoints += 1;
          this.paceWindow.push({ timestamp, distanceMeters: this.totalDistanceMeters });
          const cutoff = timestamp - 20_000;
          while (this.paceWindow.length > 2 && this.paceWindow[0].timestamp < cutoff) {
            this.paceWindow.shift();
          }

          const avgPaceSecPerKm =
            creditedDeltaM > 0
              ? this.updateDynamicAvgPace()
              : this.getDynamicAvgPaceSecPerKm();

          return {
            accepted: true,
            reanchored: true,
            signalQuality: quality,
            deltaMeters: creditedDeltaM,
            totalDistanceMeters: this.totalDistanceMeters,
            movingTimeSec: this.getMovingTimeSec(),
            smoothedPoint: candidate,
            currentPaceSecPerKm: this.computeCurrentPace(timestamp),
            avgPaceSecPerKm,
          };
        }
      }
    }

    this.pendingReanchor = candidate;
    return null;
  }

  /**
   * Estimates recent established running bearing & speed from the last few accepted route points.
   * Used only as a consistency check before crediting large (>100m) jumps/re-anchors.
   */
  private getRecentMotionBaseline(): {
    bearingDeg: number | null;
    speedMps: number | null;
  } {
    const len = this.acceptedRoute.length;
    if (len < 3) {
      return { bearingDeg: null, speedMps: null };
    }
    const endIdx = len - 1;
    const startIdx = Math.max(0, endIdx - 6);
    const startPt = this.acceptedRoute[startIdx];
    const endPt = this.acceptedRoute[endIdx];
    const spanDistM = haversineMeters(startPt.lat, startPt.lng, endPt.lat, endPt.lng);
    const spanSec = (endPt.timestamp - startPt.timestamp) / 1000;
    if (spanDistM < 15 || spanSec < 3) {
      return { bearingDeg: null, speedMps: null };
    }
    let pathDistM = 0;
    for (let i = startIdx + 1; i <= endIdx; i++) {
      pathDistM += haversineMeters(
        this.acceptedRoute[i - 1].lat,
        this.acceptedRoute[i - 1].lng,
        this.acceptedRoute[i].lat,
        this.acceptedRoute[i].lng
      );
    }
    // Only trust baseline bearing when recent motion is reasonably directional
    const straightness = pathDistM > 0 ? spanDistM / pathDistM : 0;
    const bearingDeg =
      straightness >= 0.75
        ? bearingDegrees(startPt.lat, startPt.lng, endPt.lat, endPt.lng)
        : null;
    const speedMps = spanSec > 0 ? pathDistM / spanSec : null;
    return {
      bearingDeg,
      speedMps:
        speedMps !== null && Number.isFinite(speedMps) && speedMps >= 1.2 && speedMps <= 10.0
          ? speedMps
          : null,
    };
  }

  /**
   * Validates whether a large (>100m) gap jump/re-anchor is consistent with recent
   * heading and running speed so parallel-street snaps and brief vehicle hops are not credited.
   */
  private isLargeJumpConsistent(
    fromLat: number,
    fromLng: number,
    toLat: number,
    toLng: number,
    distM: number,
    jumpSpeedMps: number
  ): boolean {
    if (distM <= LARGE_REANCHOR_DISTANCE_M) {
      return true;
    }
    const baseline = this.getRecentMotionBaseline();
    if (baseline.bearingDeg !== null) {
      const jumpBearing = bearingDegrees(fromLat, fromLng, toLat, toLng);
      if (angleDiffDegrees(baseline.bearingDeg, jumpBearing) > LARGE_REANCHOR_MAX_HEADING_DIFF_DEG) {
        return false;
      }
    }
    if (baseline.speedMps !== null) {
      const maxConsistentSpeed = Math.min(
        REANCHOR_MAX_CREDIT_SPEED_MPS,
        Math.max(5.5, baseline.speedMps * 1.9)
      );
      if (jumpSpeedMps > maxConsistentSpeed) {
        return false;
      }
    }
    return true;
  }

  /**
   * Detects compact 2–4 point stationary multipath oscillations/loops (e.g., 2-point ping-pong,
   * 3-point triangle, 4-point box jitter) without rejecting curves, turns, or steady jogging.
   */
  private isCompactDriftLoop(
    smoothedPoint: GpsPoint,
    accuracy: number,
    timestamp: number,
    dopplerSpeedMps: number | null
  ): boolean {
    // If GNSS Doppler confirms steady forward running, never reject as stationary loop drift
    if (dopplerSpeedMps !== null && dopplerSpeedMps >= 1.5) {
      return false;
    }
    const len = this.acceptedRoute.length;
    if (len < 2) {
      return false;
    }
    const envelopeM = Math.max(12.0, accuracy * 1.25);
    const returnTolM = Math.max(5.5, accuracy * 0.65);
    const maxK = Math.min(4, len);

    for (let k = 2; k <= maxK; k++) {
      const prevK = this.acceptedRoute[len - k];
      const windowSec = (timestamp - prevK.timestamp) / 1000;
      if (windowSec <= 0 || windowSec > DRIFT_LOOP_MAX_WINDOW_SEC) {
        continue;
      }

      const distToPrevK = haversineMeters(
        prevK.lat,
        prevK.lng,
        smoothedPoint.lat,
        smoothedPoint.lng
      );
      if (distToPrevK >= returnTolM) {
        continue;
      }

      let maxOffsetFromPrevK = distToPrevK;
      let pathMeters = 0;
      let prevPt = prevK;
      for (let i = len - k + 1; i < len; i++) {
        const pt = this.acceptedRoute[i];
        pathMeters += haversineMeters(prevPt.lat, prevPt.lng, pt.lat, pt.lng);
        const offset = haversineMeters(prevK.lat, prevK.lng, pt.lat, pt.lng);
        if (offset > maxOffsetFromPrevK) {
          maxOffsetFromPrevK = offset;
        }
        prevPt = pt;
      }
      pathMeters += haversineMeters(prevPt.lat, prevPt.lng, smoothedPoint.lat, smoothedPoint.lng);

      if (
        maxOffsetFromPrevK <= envelopeM &&
        pathMeters >= Math.max(6.0, distToPrevK * 2.2)
      ) {
        return true;
      }
    }
    return false;
  }

  processReading(
    rawLat: number,
    rawLng: number,
    accuracy: number,
    timestamp: number,
    options?: ProcessReadingOptions
  ): ProcessReadingResult {
    this.stats.totalReadings += 1;
    const dopplerSpeedMps = normalizeDopplerSpeed(options?.speed);

    // Anti-spoof sanity check: reject non-finite, out-of-range, non-positive accuracy, or (0, 0) Null Island fixes
    if (!Number.isFinite(timestamp) || !isValidGpsCoordinate(rawLat, rawLng, accuracy)) {
      this.stats.rejectedAccuracy += 1;
      const fallbackTs =
        this.lastProcessedTimestamp > 0
          ? this.lastProcessedTimestamp
          : Number.isFinite(timestamp) && timestamp > 0 && timestamp <= Date.now() + 30_000
          ? timestamp
          : Date.now();
      return {
        accepted: false,
        rejectionReason: 'weak_signal',
        signalQuality: 'weak',
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        movingTimeSec: this.getMovingTimeSec(),
        currentPaceSecPerKm: this.computeCurrentPace(fallbackTs),
        avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
      };
    }

    // Reject duplicate timestamps, backwards timestamps, or far-future clock spoofing
    if (
      timestamp > Date.now() + 30_000 ||
      timestamp <= this.lastProcessedTimestamp ||
      (this.lastAcceptedPoint && timestamp <= this.lastAcceptedPoint.timestamp)
    ) {
      const fallbackTs =
        this.lastProcessedTimestamp > 0 ? this.lastProcessedTimestamp : Date.now();
      return {
        accepted: false,
        rejectionReason: 'duplicate_timestamp',
        signalQuality: classifySignalQuality(accuracy),
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        movingTimeSec: this.getMovingTimeSec(),
        currentPaceSecPerKm: this.computeCurrentPace(fallbackTs),
        avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
      };
    }

    const msSinceAnyGoodFix =
      this.lastGoodAccuracyTimestamp > 0
        ? timestamp - this.lastGoodAccuracyTimestamp
        : 0;
    this.lastProcessedTimestamp = timestamp;
    const quality = classifySignalQuality(accuracy);

    // Layer 1: Accuracy Gate (> 15m rejected unless bounded 15-28m grace window triggers after >= 2.5s gap)
    const msSinceLastAccepted = this.lastAcceptedPoint
      ? timestamp - this.lastAcceptedPoint.timestamp
      : 0;
    const isGraceEligible =
      Boolean(this.lastAcceptedPoint) &&
      accuracy <= GRACE_MAX_ACCURACY_M &&
      msSinceLastAccepted >= ACCURACY_GRACE_WINDOW_MS;

    if (accuracy > MAX_ACCEPTED_ACCURACY_M && !isGraceEligible) {
      this.stats.rejectedAccuracy += 1;
      return {
        accepted: false,
        rejectionReason: 'weak_signal',
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        movingTimeSec: this.getMovingTimeSec(),
        currentPaceSecPerKm: this.computeCurrentPace(timestamp),
        avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
      };
    }

    const allowSnapBack = msSinceAnyGoodFix >= 5_000;
    if (accuracy <= MAX_ACCEPTED_ACCURACY_M) {
      this.lastGoodAccuracyTimestamp = timestamp;
    }

    // Layer 2a: Pre-Kalman teleportation & impossible jump guard (never mutates Kalman on reject)
    let estimatedRawSpeedMps = 0;
    if (this.lastAcceptedPoint) {
      const rawDeltaM = haversineMeters(
        this.lastAcceptedPoint.lat,
        this.lastAcceptedPoint.lng,
        rawLat,
        rawLng
      );
      // When recent accurate fixes confirmed the runner stayed at lastAcceptedPoint (e.g. traffic light),
      // use that confirmation timestamp so a sudden single-fix multipath jump cannot hide behind idle time.
      const spikeReferenceTs = Math.max(
        this.lastAcceptedPoint.timestamp,
        this.lastStationaryFixTimestamp
      );
      const rawDtSec = Math.max(0.25, (timestamp - spikeReferenceTs) / 1000);
      // Protect short batched GPS callbacks (< 1s) during sprints from artificial timestamp division spikes
      const effectiveRawDtSec = rawDeltaM <= 24 ? Math.max(1.0, rawDtSec) : rawDtSec;
      estimatedRawSpeedMps = rawDeltaM / effectiveRawDtSec;

      if (
        (rawDeltaM > Math.max(22, accuracy * 1.8) &&
          estimatedRawSpeedMps > RAW_SPIKE_SPEED_MPS) ||
        (rawDtSec >= 10 && rawDeltaM > 350 && estimatedRawSpeedMps > MAX_RUNNING_SPEED_MPS) ||
        (rawDtSec < 45 && rawDeltaM > 650)
      ) {
        const recovered = this.tryRecoverReanchor(
          rawLat,
          rawLng,
          accuracy,
          timestamp,
          quality
        );
        if (recovered) {
          return recovered;
        }
        this.stats.rejectedSpeedSpike += 1;
        return {
          accepted: false,
          rejectionReason: 'speed_spike',
          signalQuality: quality,
          deltaMeters: 0,
          totalDistanceMeters: this.totalDistanceMeters,
          movingTimeSec: this.getMovingTimeSec(),
          currentPaceSecPerKm: this.computeCurrentPace(timestamp),
          avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
        };
      }
    }

    // Layer 2b: Non-mutating speed-adaptive 1D Kalman Coordinate Preview
    const effectiveAccuracy =
      accuracy > MAX_ACCEPTED_ACCURACY_M ? accuracy * 1.35 : accuracy;
    const previewed = this.kalman.preview(
      rawLat,
      rawLng,
      effectiveAccuracy,
      timestamp,
      {
        allowSnapBack,
        estimatedSpeedMps: estimatedRawSpeedMps,
      }
    );
    const smoothedPoint: GpsPoint = {
      lat: previewed.lat,
      lng: previewed.lng,
      accuracy,
      timestamp,
    };

    // First valid point becomes the route origin
    if (!this.lastAcceptedPoint) {
      this.pendingReanchor = null;
      this.pendingBreakout = null;
      this.kalman.commit(previewed);
      this.lastAcceptedPoint = smoothedPoint;
      this.acceptedRoute.push(smoothedPoint);
      this.stats.acceptedPoints += 1;
      this.paceWindow.push({ timestamp, distanceMeters: this.totalDistanceMeters });
      return {
        accepted: true,
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        movingTimeSec: this.getMovingTimeSec(),
        smoothedPoint,
        currentPaceSecPerKm: null,
        avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
      };
    }

    const deltaMeters = haversineMeters(
      this.lastAcceptedPoint.lat,
      this.lastAcceptedPoint.lng,
      smoothedPoint.lat,
      smoothedPoint.lng
    );

    const dtMs = Math.max(250, timestamp - this.lastAcceptedPoint.timestamp);
    const dtSec = dtMs / 1000;
    const effectiveDtSec = deltaMeters <= 20 ? Math.max(1.0, dtSec) : dtSec;
    const speedMps = deltaMeters / dtSec;
    const effectiveSpeedMps = deltaMeters / effectiveDtSec;

    const minDisp = isGraceEligible
      ? Math.max(GRACE_MIN_DISPLACEMENT_M, accuracy * 0.25)
      : Math.max(MIN_DISPLACEMENT_M, accuracy * 0.25);
    const maxSpeed = isGraceEligible ? GRACE_MAX_SPEED_MPS : MAX_RUNNING_SPEED_MPS;

    // Layer 3a: Minimum Displacement, Stationary Creep & Oscillation Gate (Kalman NOT mutated)
    if (
      deltaMeters < minDisp ||
      (dtSec >= 3 &&
        speedMps < STATIONARY_CREEP_SPEED_MPS &&
        deltaMeters < Math.max(8.0, accuracy * 0.75))
    ) {
      // Clear pending breakout only if position collapsed back close to anchor
      if (deltaMeters < minDisp) {
        this.pendingBreakout = null;
        if (accuracy <= MAX_ACCEPTED_ACCURACY_M) {
          this.lastStationaryFixTimestamp = timestamp;
        }
      }
      this.stats.rejectedMicroJump += 1;
      return {
        accepted: false,
        rejectionReason: 'micro_jump',
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        movingTimeSec: this.getMovingTimeSec(),
        currentPaceSecPerKm: this.computeCurrentPace(timestamp),
        avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
      };
    }

    // Oscillation / Ping-Pong Guard: block back-and-forth GPS hops returning onto previous anchor
    if (
      this.acceptedRoute.length >= 2 &&
      deltaMeters < Math.max(8.0, accuracy * 0.8) &&
      effectiveSpeedMps < 2.2
    ) {
      const prev2 = this.acceptedRoute[this.acceptedRoute.length - 2];
      const prevStepDist = haversineMeters(
        prev2.lat,
        prev2.lng,
        this.lastAcceptedPoint.lat,
        this.lastAcceptedPoint.lng
      );
      const distToPrev2 = haversineMeters(
        prev2.lat,
        prev2.lng,
        smoothedPoint.lat,
        smoothedPoint.lng
      );
      if (
        distToPrev2 < Math.max(4.5, accuracy * 0.45) &&
        distToPrev2 < prevStepDist * 0.5
      ) {
        this.stats.rejectedMicroJump += 1;
        return {
          accepted: false,
          rejectionReason: 'micro_jump',
          signalQuality: quality,
          deltaMeters: 0,
          totalDistanceMeters: this.totalDistanceMeters,
          movingTimeSec: this.getMovingTimeSec(),
          currentPaceSecPerKm: this.computeCurrentPace(timestamp),
          avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
        };
      }
    }

    // Optional Doppler secondary stationary confirmation (only when valid non-negative speed < 0.35 m/s
    // and displacement stays inside plausible multipath jitter — never overrides sustained real movement)
    if (
      dopplerSpeedMps !== null &&
      dopplerSpeedMps < DOPPLER_STATIONARY_MAX_MPS &&
      accuracy > 3.0 &&
      deltaMeters < Math.max(12.0, accuracy * 1.1)
    ) {
      this.pendingBreakout = null;
      if (accuracy <= MAX_ACCEPTED_ACCURACY_M) {
        this.lastStationaryFixTimestamp = timestamp;
      }
      this.stats.rejectedMicroJump += 1;
      return {
        accepted: false,
        rejectionReason: 'micro_jump',
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        movingTimeSec: this.getMovingTimeSec(),
        currentPaceSecPerKm: this.computeCurrentPace(timestamp),
        avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
      };
    }

    // Extended 2–4 point compact drift-loop guard (blocks stationary ping-pong, triangle, and box oscillations
    // without blocking steady jogging, curved track routes, or Doppler-confirmed running turns)
    if (this.isCompactDriftLoop(smoothedPoint, accuracy, timestamp, dopplerSpeedMps)) {
      this.stats.rejectedMicroJump += 1;
      return {
        accepted: false,
        rejectionReason: 'micro_jump',
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        movingTimeSec: this.getMovingTimeSec(),
        currentPaceSecPerKm: this.computeCurrentPace(timestamp),
        avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
      };
    }

    // Stationary Breakout Confirmation: after >= 4s idle, confirm small borderline hops
    // with one follow-up reading so single stationary jitter hops don't add false distance,
    // while genuine slow walks / sprint starts confirm immediately on the next reading with 0 lost meters.
    const breakoutImmediateThresholdM = Math.max(6.5, accuracy * 0.65);
    if (dtSec >= 4 && deltaMeters < breakoutImmediateThresholdM) {
      const hasRecentCandidate =
        this.pendingBreakout !== null &&
        timestamp - this.pendingBreakout.timestamp <= 8_000 &&
        deltaMeters >= this.pendingBreakout.distanceFromAnchorM * 0.85;

      if (!hasRecentCandidate) {
        this.pendingBreakout = {
          timestamp,
          distanceFromAnchorM: deltaMeters,
        };
        this.stats.rejectedMicroJump += 1;
        return {
          accepted: false,
          rejectionReason: 'micro_jump',
          signalQuality: quality,
          deltaMeters: 0,
          totalDistanceMeters: this.totalDistanceMeters,
          movingTimeSec: this.getMovingTimeSec(),
          currentPaceSecPerKm: this.computeCurrentPace(timestamp),
          avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
        };
      }
    }

    // Layer 3b: Speed Gate & >100m Jump Consistency Gate (Kalman NOT mutated on reject;
    // fast re-anchor if 2 accurate fixes agree, with heading/speed check before crediting >100m chords)
    const isInconsistentLargeJump =
      deltaMeters > LARGE_REANCHOR_DISTANCE_M &&
      !this.isLargeJumpConsistent(
        this.lastAcceptedPoint.lat,
        this.lastAcceptedPoint.lng,
        smoothedPoint.lat,
        smoothedPoint.lng,
        deltaMeters,
        effectiveSpeedMps
      );

    if (effectiveSpeedMps > maxSpeed || isInconsistentLargeJump) {
      const recovered = this.tryRecoverReanchor(
        rawLat,
        rawLng,
        accuracy,
        timestamp,
        quality
      );
      if (recovered) {
        return recovered;
      }
      this.stats.rejectedSpeedSpike += 1;
      return {
        accepted: false,
        rejectionReason: 'speed_spike',
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        movingTimeSec: this.getMovingTimeSec(),
        currentPaceSecPerKm: this.computeCurrentPace(timestamp),
        avgPaceSecPerKm: this.getDynamicAvgPaceSecPerKm(),
      };
    }

    // Accepted movement -> commit Kalman, accumulate valid distance & moving time
    this.pendingReanchor = null;
    this.pendingBreakout = null;
    this.kalman.commit(previewed);
    this.totalDistanceMeters += deltaMeters;

    if (dtMs <= MAX_IDLE_GAP_MS || speedMps >= MIN_ACTIVE_GAP_SPEED_MPS) {
      this.movingTimeMs += dtMs;
    }

    this.lastAcceptedPoint = smoothedPoint;
    this.lastStationaryFixTimestamp = timestamp;
    this.acceptedRoute.push(smoothedPoint);
    this.stats.acceptedPoints += 1;

    this.paceWindow.push({ timestamp, distanceMeters: this.totalDistanceMeters });
    // Keep last 20 seconds of samples for smooth current pace across fast and slow runners
    const cutoff = timestamp - 20_000;
    while (this.paceWindow.length > 2 && this.paceWindow[0].timestamp < cutoff) {
      this.paceWindow.shift();
    }

    const avgPaceSecPerKm = this.updateDynamicAvgPace();

    return {
      accepted: true,
      signalQuality: quality,
      deltaMeters,
      totalDistanceMeters: this.totalDistanceMeters,
      movingTimeSec: this.getMovingTimeSec(),
      smoothedPoint,
      currentPaceSecPerKm: this.computeCurrentPace(timestamp),
      avgPaceSecPerKm,
    };
  }

  private updateDynamicAvgPace(): number | null {
    const movingTimeSec = this.movingTimeMs / 1000;
    if (
      this.totalDistanceMeters < MIN_PACE_DISTANCE_M ||
      movingTimeSec < MIN_PACE_MOVING_SEC ||
      this.stats.acceptedPoints < MIN_PACE_ACCEPTED_POINTS
    ) {
      return null;
    }

    const rawAvgPace = movingTimeSec / (this.totalDistanceMeters / 1000);
    if (
      !Number.isFinite(rawAvgPace) ||
      rawAvgPace < MIN_VALID_PACE_SEC_PER_KM ||
      rawAvgPace > MAX_VALID_PACE_SEC_PER_KM
    ) {
      return this.smoothedAvgPaceSecPerKm;
    }

    if (this.smoothedAvgPaceSecPerKm === null) {
      this.smoothedAvgPaceSecPerKm = rawAvgPace;
      return rawAvgPace;
    }

    // Smooth visual updates with bounded step change so sudden single-fix spikes never jar the display,
    // while converging rapidly to exact movingTimeSec / distanceKm for any runner speed.
    const maxStepRatio = this.totalDistanceMeters < 300 ? 0.12 : 0.08;
    const minAllowed = this.smoothedAvgPaceSecPerKm * (1 - maxStepRatio);
    const maxAllowed = this.smoothedAvgPaceSecPerKm * (1 + maxStepRatio);
    const blended = this.smoothedAvgPaceSecPerKm * 0.6 + rawAvgPace * 0.4;
    this.smoothedAvgPaceSecPerKm = Math.min(maxAllowed, Math.max(minAllowed, blended));
    return this.smoothedAvgPaceSecPerKm;
  }

  getDynamicAvgPaceSecPerKm(): number | null {
    const movingTimeSec = this.movingTimeMs / 1000;
    if (
      this.totalDistanceMeters < MIN_PACE_DISTANCE_M ||
      movingTimeSec < MIN_PACE_MOVING_SEC ||
      this.stats.acceptedPoints < MIN_PACE_ACCEPTED_POINTS
    ) {
      return null;
    }
    if (this.smoothedAvgPaceSecPerKm !== null) {
      return this.smoothedAvgPaceSecPerKm;
    }
    const raw = movingTimeSec / (this.totalDistanceMeters / 1000);
    return Number.isFinite(raw) &&
      raw >= MIN_VALID_PACE_SEC_PER_KM &&
      raw <= MAX_VALID_PACE_SEC_PER_KM
      ? raw
      : null;
  }

  getCurrentPaceSecPerKm(nowMs = Date.now()): number | null {
    return this.computeCurrentPace(nowMs);
  }

  private computeCurrentPace(nowMs: number): number | null {
    if (this.paceWindow.length < 2) {
      this.smoothedCurrentPaceSecPerKm = null;
      return null;
    }
    const newest = this.paceWindow[this.paceWindow.length - 1];
    // If no accepted movement in last 10 seconds, runner is paused/stationary — clear stale EMA
    if (nowMs - newest.timestamp > 10_000) {
      this.smoothedCurrentPaceSecPerKm = null;
      return null;
    }

    const oldest = this.paceWindow[0];
    const distDeltaM = newest.distanceMeters - oldest.distanceMeters;
    const timeDeltaSec = (newest.timestamp - oldest.timestamp) / 1000;

    if (distDeltaM < 12 || timeDeltaSec < 4) {
      this.smoothedCurrentPaceSecPerKm = null;
      return null;
    }
    const secPerKm = (timeDeltaSec / distDeltaM) * 1000;
    if (
      !Number.isFinite(secPerKm) ||
      secPerKm < MIN_VALID_PACE_SEC_PER_KM ||
      secPerKm > MAX_VALID_PACE_SEC_PER_KM
    ) {
      return this.smoothedCurrentPaceSecPerKm;
    }

    if (this.smoothedCurrentPaceSecPerKm === null) {
      this.smoothedCurrentPaceSecPerKm = secPerKm;
      return secPerKm;
    }

    const blended = this.smoothedCurrentPaceSecPerKm * 0.6 + secPerKm * 0.4;
    this.smoothedCurrentPaceSecPerKm = blended;
    return blended;
  }

  getMovingTimeSec(): number {
    return this.movingTimeMs / 1000;
  }

  getDistanceMeters(): number {
    return this.totalDistanceMeters;
  }

  getRoute(): GpsPoint[] {
    return [...this.acceptedRoute];
  }

  getStats(): FilterStats {
    return { ...this.stats };
  }
}

export function formatPace(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return '--:--';
  }
  const rounded = Math.round(secPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function formatDistanceKm(meters: number): string {
  return (Math.max(0, meters) / 1000).toFixed(3);
}
