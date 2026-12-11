import { FilterStats, GpsPoint, SignalQuality } from '../types/run';

const EARTH_RADIUS_M = 6371000;
export const MAX_ACCEPTED_ACCURACY_M = 15;
export const GRACE_MAX_ACCURACY_M = 25;
export const ACCURACY_GRACE_WINDOW_MS = 12_000;
export const STRONG_ACCURACY_THRESHOLD_M = 8;
export const MIN_DISPLACEMENT_M = 2.5;
export const MAX_RUNNING_SPEED_MPS = 10.0; // 36 km/h
const GRACE_MIN_DISPLACEMENT_M = 4.0;
const GRACE_MAX_SPEED_MPS = 7.5; // 27 km/h ceiling for 15-25m grace fixes
const STATIONARY_CREEP_SPEED_MPS = 0.65; // < 2.34 km/h slow drift while standing still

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
 * Classify GPS horizontal accuracy (meters) into Strong (<8m), Good (8-15m), or Weak (>15m).
 */
export function classifySignalQuality(accuracy: number): 'strong' | 'good' | 'weak' {
  if (accuracy < STRONG_ACCURACY_THRESHOLD_M) {
    return 'strong';
  }
  if (accuracy <= MAX_ACCEPTED_ACCURACY_M) {
    return 'good';
  }
  return 'weak';
}

/**
 * Lightweight 1D Kalman Filter operating independently on latitude and longitude
 * with shared variance tracked in meters^2 so process noise and GPS accuracy
 * (meters) combine cleanly without latitude distortion.
 */
export class KalmanCoordinateFilter {
  private lat: number | null = null;
  private lng: number | null = null;
  private variance = -1; // m^2
  private lastTimestamp = 0;
  private readonly qMetersPerSecond: number;

  constructor(qMetersPerSecond = 2.1) {
    this.qMetersPerSecond = qMetersPerSecond;
  }

  reset(): void {
    this.lat = null;
    this.lng = null;
    this.variance = -1;
    this.lastTimestamp = 0;
  }

  exportSnapshot(): KalmanSnapshot {
    return {
      lat: this.lat,
      lng: this.lng,
      variance: this.variance,
      lastTimestamp: this.lastTimestamp,
    };
  }

  restoreSnapshot(snapshot: KalmanSnapshot): void {
    this.lat = typeof snapshot.lat === 'number' && Number.isFinite(snapshot.lat) ? snapshot.lat : null;
    this.lng = typeof snapshot.lng === 'number' && Number.isFinite(snapshot.lng) ? snapshot.lng : null;
    this.variance = typeof snapshot.variance === 'number' && Number.isFinite(snapshot.variance) ? snapshot.variance : -1;
    this.lastTimestamp =
      typeof snapshot.lastTimestamp === 'number' && Number.isFinite(snapshot.lastTimestamp)
        ? snapshot.lastTimestamp
        : 0;
  }

  process(
    rawLat: number,
    rawLng: number,
    accuracyMeters: number,
    timestamp: number
  ): { lat: number; lng: number } {
    const safeAccuracy = Math.max(1, accuracyMeters);

    if (this.variance < 0 || this.lat === null || this.lng === null) {
      this.lat = rawLat;
      this.lng = rawLng;
      this.variance = safeAccuracy * safeAccuracy;
      this.lastTimestamp = timestamp;
      return { lat: this.lat, lng: this.lng };
    }

    // Allow variance to expand up to 120s across screen-off / background gaps
    const dtSec = Math.max(0.05, Math.min(120, (timestamp - this.lastTimestamp) / 1000));
    this.variance += dtSec * this.qMetersPerSecond * this.qMetersPerSecond;
    this.lastTimestamp = timestamp;

    // Update step: Kalman gain K = P / (P + R)
    const measurementVariance = safeAccuracy * safeAccuracy;
    let kalmanGain = this.variance / (this.variance + measurementVariance);

    // Dampen lower-confidence 8-25m readings to suppress corner/bounce zig-zags
    if (safeAccuracy > STRONG_ACCURACY_THRESHOLD_M) {
      kalmanGain = Math.min(kalmanGain, safeAccuracy > MAX_ACCEPTED_ACCURACY_M ? 0.25 : 0.35);
    }

    this.lat += kalmanGain * (rawLat - this.lat);
    this.lng += kalmanGain * (rawLng - this.lng);
    this.variance = (1 - kalmanGain) * this.variance;

    return { lat: this.lat, lng: this.lng };
  }
}

export interface ProcessReadingResult {
  accepted: boolean;
  rejectionReason?: 'weak_signal' | 'micro_jump' | 'speed_spike' | 'duplicate_timestamp';
  signalQuality: SignalQuality;
  deltaMeters: number;
  totalDistanceMeters: number;
  smoothedPoint?: GpsPoint;
  currentPaceSecPerKm: number | null;
}

interface PaceSample {
  timestamp: number;
  distanceMeters: number;
}

/**
 * Multi-layer anti-drift engine:
 * 1. Accuracy Gate: rejects > 15m readings (with bounded 15-25m grace fallback after >=12s gap)
 * 2. 1D Kalman Coordinate Filter: smooths zig-zag GPS jitter
 * 3. Minimum Displacement & Stationary Creep Gate: ignores micro-jumps < 2.5m and slow stationary wander
 * 4. Speed & Post-Sleep Jump Gate: ignores duplicate timestamps and unrealistic spikes > 10 m/s (36 km/h)
 */
export class AntiDriftProcessor {
  private kalman = new KalmanCoordinateFilter(2.1);
  private lastAcceptedPoint: GpsPoint | null = null;
  private lastProcessedTimestamp = 0;
  private totalDistanceMeters = 0;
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
    this.totalDistanceMeters = 0;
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
      acceptedRoute: this.acceptedRoute.map((pt) => ({ ...pt })),
      paceWindow: this.paceWindow.map((s) => ({ ...s })),
      stats: { ...this.stats },
    };
  }

  restoreSnapshot(snapshot: AntiDriftSnapshot): void {
    this.kalman.restoreSnapshot(snapshot.kalman);
    this.lastAcceptedPoint = snapshot.lastAcceptedPoint ? { ...snapshot.lastAcceptedPoint } : null;
    this.lastProcessedTimestamp = Number.isFinite(snapshot.lastProcessedTimestamp)
      ? snapshot.lastProcessedTimestamp
      : 0;
    this.totalDistanceMeters =
      typeof snapshot.totalDistanceMeters === 'number' &&
      Number.isFinite(snapshot.totalDistanceMeters) &&
      snapshot.totalDistanceMeters >= 0
        ? snapshot.totalDistanceMeters
        : 0;
    this.acceptedRoute = Array.isArray(snapshot.acceptedRoute)
      ? snapshot.acceptedRoute.map((pt) => ({ ...pt }))
      : [];
    this.paceWindow = Array.isArray(snapshot.paceWindow)
      ? snapshot.paceWindow.map((s) => ({ ...s }))
      : [];
    this.stats = snapshot.stats
      ? { ...snapshot.stats }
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
    this.kalman.reset();
    this.paceWindow = [];
  }

  processReading(
    rawLat: number,
    rawLng: number,
    accuracy: number,
    timestamp: number
  ): ProcessReadingResult {
    this.stats.totalReadings += 1;

    // Anti-spoof sanity check: reject non-finite or out-of-range WGS84 coordinates
    if (
      !Number.isFinite(rawLat) ||
      !Number.isFinite(rawLng) ||
      !Number.isFinite(accuracy) ||
      !Number.isFinite(timestamp) ||
      Math.abs(rawLat) > 90 ||
      Math.abs(rawLng) > 180 ||
      accuracy <= 0
    ) {
      this.stats.rejectedAccuracy += 1;
      return {
        accepted: false,
        rejectionReason: 'weak_signal',
        signalQuality: 'weak',
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        currentPaceSecPerKm: this.computeCurrentPace(Date.now()),
      };
    }

    // Reject duplicate timestamps, backwards timestamps, or far-future clock spoofing
    if (
      timestamp > Date.now() + 30_000 ||
      timestamp <= this.lastProcessedTimestamp ||
      (this.lastAcceptedPoint && timestamp <= this.lastAcceptedPoint.timestamp)
    ) {
      return {
        accepted: false,
        rejectionReason: 'duplicate_timestamp',
        signalQuality: classifySignalQuality(accuracy),
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        currentPaceSecPerKm: this.computeCurrentPace(Date.now()),
      };
    }

    this.lastProcessedTimestamp = timestamp;
    const quality = classifySignalQuality(accuracy);

    // Layer 1: Accuracy Gate (> 15m rejected unless bounded 15-25m grace window triggers after >= 12s gap)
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
        currentPaceSecPerKm: this.computeCurrentPace(timestamp),
      };
    }

    // Pre-Kalman teleportation & post-background jump guard
    if (this.lastAcceptedPoint) {
      const rawDeltaM = haversineMeters(
        this.lastAcceptedPoint.lat,
        this.lastAcceptedPoint.lng,
        rawLat,
        rawLng
      );
      const rawDtSec = Math.max(
        0.25,
        (timestamp - this.lastAcceptedPoint.timestamp) / 1000
      );
      const rawSpeed = rawDeltaM / rawDtSec;

      if (
        (rawDeltaM > 80 && rawSpeed > MAX_RUNNING_SPEED_MPS) ||
        (rawDtSec >= 10 && rawDeltaM > 250 && rawSpeed > 7.0) ||
        (rawDtSec < 45 && rawDeltaM > 500)
      ) {
        this.stats.rejectedSpeedSpike += 1;
        return {
          accepted: false,
          rejectionReason: 'speed_spike',
          signalQuality: quality,
          deltaMeters: 0,
          totalDistanceMeters: this.totalDistanceMeters,
          currentPaceSecPerKm: this.computeCurrentPace(timestamp),
        };
      }
    }

    // Layer 2: 1D Kalman Coordinate Smoothing before Haversine calculation
    const effectiveAccuracy =
      accuracy > MAX_ACCEPTED_ACCURACY_M ? accuracy * 1.5 : accuracy;
    const smoothed = this.kalman.process(rawLat, rawLng, effectiveAccuracy, timestamp);
    const smoothedPoint: GpsPoint = {
      lat: smoothed.lat,
      lng: smoothed.lng,
      accuracy,
      timestamp,
    };

    // First valid point becomes the route origin
    if (!this.lastAcceptedPoint) {
      this.lastAcceptedPoint = smoothedPoint;
      this.acceptedRoute.push(smoothedPoint);
      this.stats.acceptedPoints += 1;
      this.paceWindow.push({ timestamp, distanceMeters: this.totalDistanceMeters });
      return {
        accepted: true,
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        smoothedPoint,
        currentPaceSecPerKm: null,
      };
    }

    const deltaMeters = haversineMeters(
      this.lastAcceptedPoint.lat,
      this.lastAcceptedPoint.lng,
      smoothedPoint.lat,
      smoothedPoint.lng
    );

    const dtSec = Math.max(0.25, (timestamp - this.lastAcceptedPoint.timestamp) / 1000);
    const speedMps = deltaMeters / dtSec;
    const minDisp = isGraceEligible ? GRACE_MIN_DISPLACEMENT_M : MIN_DISPLACEMENT_M;
    const maxSpeed = isGraceEligible ? GRACE_MAX_SPEED_MPS : MAX_RUNNING_SPEED_MPS;

    // Layer 3a: Minimum Displacement & Stationary Creep Gate
    if (
      deltaMeters < minDisp ||
      (dtSec >= 4 && speedMps < STATIONARY_CREEP_SPEED_MPS && deltaMeters < 6.0)
    ) {
      this.stats.rejectedMicroJump += 1;
      return {
        accepted: false,
        rejectionReason: 'micro_jump',
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        currentPaceSecPerKm: this.computeCurrentPace(timestamp),
      };
    }

    // Layer 3b: Speed Gate (> 10 m/s = 36 km/h spike ignored; 7.5 m/s in grace window)
    if (speedMps > maxSpeed) {
      this.stats.rejectedSpeedSpike += 1;
      return {
        accepted: false,
        rejectionReason: 'speed_spike',
        signalQuality: quality,
        deltaMeters: 0,
        totalDistanceMeters: this.totalDistanceMeters,
        currentPaceSecPerKm: this.computeCurrentPace(timestamp),
      };
    }

    // Accepted movement
    this.totalDistanceMeters += deltaMeters;
    this.lastAcceptedPoint = smoothedPoint;
    this.acceptedRoute.push(smoothedPoint);
    this.stats.acceptedPoints += 1;

    this.paceWindow.push({ timestamp, distanceMeters: this.totalDistanceMeters });
    // Keep last 15 seconds of samples for responsive yet smooth current pace
    const cutoff = timestamp - 15000;
    while (this.paceWindow.length > 2 && this.paceWindow[0].timestamp < cutoff) {
      this.paceWindow.shift();
    }

    return {
      accepted: true,
      signalQuality: quality,
      deltaMeters,
      totalDistanceMeters: this.totalDistanceMeters,
      smoothedPoint,
      currentPaceSecPerKm: this.computeCurrentPace(timestamp),
    };
  }

  private computeCurrentPace(nowMs: number): number | null {
    if (this.paceWindow.length < 2) return null;
    const newest = this.paceWindow[this.paceWindow.length - 1];
    // If no accepted movement in last 10 seconds, runner is paused/stationary
    if (nowMs - newest.timestamp > 10000) return null;

    const oldest = this.paceWindow[0];
    const distDeltaM = newest.distanceMeters - oldest.distanceMeters;
    const timeDeltaSec = (newest.timestamp - oldest.timestamp) / 1000;

    if (distDeltaM < 5 || timeDeltaSec < 1) return null;
    const secPerKm = (timeDeltaSec / distDeltaM) * 1000;
    if (!Number.isFinite(secPerKm) || secPerKm > 1800) return null; // > 30:00 /km
    return secPerKm;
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
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 1800) {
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
