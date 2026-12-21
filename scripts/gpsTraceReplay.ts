import { AntiDriftProcessor } from '../src/utils/gpsAccuracyEngine.ts';
import type { GpsReading } from '../src/types/run.ts';

const METERS_PER_DEG_LAT = 111_320;
const BASE_LAT = 31.5204;
const BASE_LNG = 74.3587;
const METERS_PER_DEG_LNG = METERS_PER_DEG_LAT * Math.cos((BASE_LAT * Math.PI) / 180);

function offsetCoord(northM: number, eastM: number): { lat: number; lng: number } {
  return {
    lat: BASE_LAT + northM / METERS_PER_DEG_LAT,
    lng: BASE_LNG + eastM / METERS_PER_DEG_LNG,
  };
}

interface Scenario {
  name: string;
  expectedDistanceM: number;
  readings: GpsReading[];
}

function buildScenarios(): Scenario[] {
  const t0 = 1_760_000_000_000;
  const scenarios: Scenario[] = [];

  // 1. Stationary 2-point ping-pong (+/- 4m, acc 8m)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 30; i++) {
      const n = i === 0 ? 0 : i % 2 === 1 ? 4.0 : -4.0;
      const e = i === 0 ? 0 : i % 2 === 1 ? 4.0 : -4.0;
      readings.push({ ...offsetCoord(n, e), accuracy: 8, timestamp: t0 + i * 1000 });
    }
    scenarios.push({ name: 'stationary_2pt_pingpong', expectedDistanceM: 0, readings });
  }

  // 2. Stationary 3-point triangle drift (radius 6m, acc 10m, ~10.4m sides)
  {
    const readings: GpsReading[] = [];
    const pts = [
      [6.0, 0.0],
      [-3.0, 5.2],
      [-3.0, -5.2],
    ];
    for (let i = 0; i <= 36; i++) {
      const [n, e] = pts[i % 3];
      readings.push({ ...offsetCoord(n, e), accuracy: 10, timestamp: t0 + i * 1000 });
    }
    scenarios.push({ name: 'stationary_3pt_triangle', expectedDistanceM: 0, readings });
  }

  // 3. Stationary 4-point square drift loop (6m sides, acc 10m)
  {
    const readings: GpsReading[] = [];
    const pts = [
      [0.0, 0.0],
      [6.0, 0.0],
      [6.0, 6.0],
      [0.0, 6.0],
    ];
    for (let i = 0; i <= 40; i++) {
      const [n, e] = pts[i % 4];
      readings.push({ ...offsetCoord(n, e), accuracy: 10, timestamp: t0 + i * 1000 });
    }
    scenarios.push({ name: 'stationary_4pt_loop', expectedDistanceM: 0, readings });
  }

  // 3b. Stationary 2-point ping-pong extended 120s dwell (no Doppler)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 120; i++) {
      const n = i === 0 ? 0 : i % 2 === 1 ? 4.0 : -4.0;
      const e = i === 0 ? 0 : i % 2 === 1 ? 4.0 : -4.0;
      readings.push({ ...offsetCoord(n, e), accuracy: 8, timestamp: t0 + i * 1000 });
    }
    scenarios.push({ name: 'stationary_2pt_pingpong_120s', expectedDistanceM: 0, readings });
  }

  // 3c. Stationary 3-point triangle extended 120s dwell (no Doppler)
  {
    const readings: GpsReading[] = [];
    const pts = [
      [6.0, 0.0],
      [-3.0, 5.2],
      [-3.0, -5.2],
    ];
    for (let i = 0; i <= 120; i++) {
      const [n, e] = pts[i % 3];
      readings.push({ ...offsetCoord(n, e), accuracy: 10, timestamp: t0 + i * 1000 });
    }
    scenarios.push({ name: 'stationary_3pt_triangle_120s', expectedDistanceM: 0, readings });
  }

  // 4. Stationary 3-point triangle WITH Doppler speed confirming stationary (~0.05 m/s)
  {
    const readings: GpsReading[] = [];
    const pts = [
      [6.0, 0.0],
      [-3.0, 5.2],
      [-3.0, -5.2],
    ];
    for (let i = 0; i <= 36; i++) {
      const [n, e] = pts[i % 3];
      readings.push({
        ...offsetCoord(n, e),
        accuracy: 10,
        timestamp: t0 + i * 1000,
        speed: 0.05,
        heading: null,
      });
    }
    scenarios.push({ name: 'stationary_3pt_doppler_zero', expectedDistanceM: 0, readings });
  }

  // 5. Stationary 5.5m random-ish drift loop with Doppler speed = 0.0 m/s
  {
    const readings: GpsReading[] = [];
    const pts = [
      [0.0, 0.0],
      [5.5, 1.0],
      [4.5, 6.0],
      [-1.0, 5.0],
      [0.5, 0.5],
    ];
    for (let i = 0; i <= 35; i++) {
      const [n, e] = pts[i % pts.length];
      readings.push({
        ...offsetCoord(n, e),
        accuracy: 9,
        timestamp: t0 + i * 1000,
        speed: 0.0,
        heading: null,
      });
    }
    scenarios.push({ name: 'stationary_doppler_zero_drift', expectedDistanceM: 0, readings });
  }

  // 6. Forward steady run (3.2 m/s for 60s = 192m, acc 5m, no Doppler)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 60; i++) {
      readings.push({
        ...offsetCoord(i * 3.2, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
      });
    }
    scenarios.push({ name: 'forward_run_steady', expectedDistanceM: 192, readings });
  }

  // 7. Forward steady run WITH Doppler speed & heading
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 60; i++) {
      readings.push({
        ...offsetCoord(i * 3.2, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: 3.2,
        heading: 0,
      });
    }
    scenarios.push({ name: 'forward_run_with_doppler', expectedDistanceM: 192, readings });
  }

  // 8. Slow jogging under canopy (1.9 m/s for 60s = 114m, acc 10m, gentle wobble)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 60; i++) {
      const wobble = i % 2 === 0 ? 0.4 : -0.4;
      readings.push({
        ...offsetCoord(i * 1.9, wobble),
        accuracy: 10,
        timestamp: t0 + i * 1000,
        speed: 1.9,
        heading: 0,
      });
    }
    scenarios.push({ name: 'slow_jog_canopy', expectedDistanceM: 114, readings });
  }

  // 9. Sharp 90-degree turn (40s north + 40s east @ 3.0 m/s = 240m)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 40; i++) {
      readings.push({
        ...offsetCoord(i * 3.0, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: 3.0,
        heading: 0,
      });
    }
    for (let i = 1; i <= 40; i++) {
      readings.push({
        ...offsetCoord(120, i * 3.0),
        accuracy: 5,
        timestamp: t0 + (40 + i) * 1000,
        speed: 3.0,
        heading: 90,
      });
    }
    scenarios.push({ name: 'sharp_90_turn', expectedDistanceM: 240, readings });
  }

  // 10. Sharp 180-degree turnaround (30s north + 30s south @ 3.0 m/s = 180m)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 30; i++) {
      readings.push({
        ...offsetCoord(i * 3.0, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: 3.0,
        heading: 0,
      });
    }
    for (let i = 1; i <= 30; i++) {
      readings.push({
        ...offsetCoord(90 - i * 3.0, 0.8),
        accuracy: 5,
        timestamp: t0 + (30 + i) * 1000,
        speed: 3.0,
        heading: 180,
      });
    }
    scenarios.push({ name: 'sharp_180_turnaround', expectedDistanceM: 180, readings });
  }

  // 11. Curved route / circular track loop (R=25m, ~157.1m circumference, 3.5 m/s)
  {
    const readings: GpsReading[] = [];
    const r = 25;
    const speed = 3.5;
    const totalSec = Math.round((2 * Math.PI * r) / speed);
    for (let i = 0; i <= totalSec; i++) {
      const theta = (i * speed) / r;
      const n = r * Math.sin(theta);
      const e = r * (1 - Math.cos(theta));
      const heading = ((theta * 180) / Math.PI) % 360;
      readings.push({
        ...offsetCoord(n, e),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed,
        heading,
      });
    }
    scenarios.push({
      name: 'curved_track_loop',
      expectedDistanceM: totalSec * speed,
      readings,
    });
  }

  // 11b. Sharp 180-degree turnaround WITHOUT Doppler (tests drift-loop guard safety without Doppler)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 30; i++) {
      readings.push({
        ...offsetCoord(i * 3.0, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
      });
    }
    for (let i = 1; i <= 30; i++) {
      readings.push({
        ...offsetCoord(90 - i * 3.0, 0.8),
        accuracy: 5,
        timestamp: t0 + (30 + i) * 1000,
      });
    }
    scenarios.push({ name: 'sharp_180_turnaround_no_doppler', expectedDistanceM: 180, readings });
  }

  // 11c. Curved track loop WITHOUT Doppler
  {
    const readings: GpsReading[] = [];
    const r = 25;
    const speed = 3.5;
    const totalSec = Math.round((2 * Math.PI * r) / speed);
    for (let i = 0; i <= totalSec; i++) {
      const theta = (i * speed) / r;
      const n = r * Math.sin(theta);
      const e = r * (1 - Math.cos(theta));
      readings.push({
        ...offsetCoord(n, e),
        accuracy: 5,
        timestamp: t0 + i * 1000,
      });
    }
    scenarios.push({
      name: 'curved_track_loop_no_doppler',
      expectedDistanceM: totalSec * speed,
      readings,
    });
  }

  // 11d. Slow jog under canopy WITHOUT Doppler
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 60; i++) {
      const wobble = i % 2 === 0 ? 0.4 : -0.4;
      readings.push({
        ...offsetCoord(i * 1.9, wobble),
        accuracy: 10,
        timestamp: t0 + i * 1000,
      });
    }
    scenarios.push({ name: 'slow_jog_canopy_no_doppler', expectedDistanceM: 114, readings });
  }

  // 12. Sprint burst (20s @ 2.5 + 15s @ 8.5 + 20s @ 2.5 = 227.5m)
  {
    const readings: GpsReading[] = [];
    let dist = 0;
    for (let i = 0; i <= 55; i++) {
      const spd = i === 0 ? 2.5 : i <= 20 ? 2.5 : i <= 35 ? 8.5 : 2.5;
      if (i > 0) dist += spd;
      readings.push({
        ...offsetCoord(dist, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: spd,
        heading: 0,
      });
    }
    scenarios.push({ name: 'sprint_burst', expectedDistanceM: dist, readings });
  }

  // 13. Multipath single spikes during steady run (40s @ 3.0 m/s = 120m)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 40; i++) {
      const spikeEast = i === 15 || i === 28 ? 45 : 0;
      readings.push({
        ...offsetCoord(i * 3.0, spikeEast),
        accuracy: 6,
        timestamp: t0 + i * 1000,
      });
    }
    scenarios.push({ name: 'multipath_single_spike', expectedDistanceM: 120, readings });
  }

  // 14. False large >100m re-anchor jump (orthogonal 160m east jump after steady north run @ 3 m/s)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 25; i++) {
      readings.push({
        ...offsetCoord(i * 3.0, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: 3.0,
        heading: 0,
      });
    }
    // 25s @ 3 m/s = 75m north. Now two agreeing fixes jumped 160m EAST in 22s (~7.27 m/s, ~90 deg off heading)
    // followed by continuing slowly east — should re-anchor WITHOUT crediting the 160m phantom jump!
    readings.push({
      ...offsetCoord(75, 160),
      accuracy: 8,
      timestamp: t0 + 47 * 1000,
      speed: 3.0,
      heading: 0,
    });
    readings.push({
      ...offsetCoord(78, 160),
      accuracy: 8,
      timestamp: t0 + 48 * 1000,
      speed: 3.0,
      heading: 0,
    });
    for (let i = 1; i <= 10; i++) {
      readings.push({
        ...offsetCoord(78 + i * 3.0, 160),
        accuracy: 5,
        timestamp: t0 + (48 + i) * 1000,
        speed: 3.0,
        heading: 0,
      });
    }
    scenarios.push({
      name: 'multipath_large_orthogonal_reanchor',
      expectedDistanceM: 108, // 75m before + 3m + 30m after (NOT +160m phantom!)
      readings,
    });
  }

  // 15. False large >100m forward speed-surge re-anchor (150m in 20s = 7.5 m/s after slow 2.5 m/s jog)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 25; i++) {
      readings.push({
        ...offsetCoord(i * 2.5, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: 2.5,
        heading: 0,
      });
    }
    // Force speed-spike path by making first jumped point arrive in 1s (impossible 150 m/s), Wait:
    // Actually trigger re-anchor with a sudden 150m jump in 10s (15 m/s) wait: 150m in 10s triggers RAW_SPIKE!
    // And after a 1s spike reject, the 2nd fix at 20s? No, `lastAcceptedPoint` is at t=25s (62.5m).
    // At t=35s (gap 10s), 62.5 + 140 = 202.5m -> 14 m/s -> rejected, sets pendingReanchor!
    // At t=45s (gap 20s from lastAcceptedPoint, 10s from pendingReanchor), 62.5 + 145 = 207.5m ->
    // pairSpeed = 0.5 m/s, anchorSpeed = 145/20 = 7.25 m/s (> 2.5× prior 2.5 m/s!) — classic brief ride!
    readings.push({
      ...offsetCoord(62.5 + 140, 0),
      accuracy: 6,
      timestamp: t0 + 35 * 1000,
      speed: 2.5,
      heading: 0,
    });
    readings.push({
      ...offsetCoord(62.5 + 145, 0),
      accuracy: 6,
      timestamp: t0 + 45 * 1000,
      speed: 2.5,
      heading: 0,
    });
    scenarios.push({
      name: 'multipath_large_speed_surge_reanchor',
      expectedDistanceM: 62.5,
      readings,
    });
  }

  // 16. Genuine signal loss & moderate recovery (20s @ 3m/s + 18s gap 54m + 20s @ 3m/s = 174m)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 20; i++) {
      readings.push({
        ...offsetCoord(i * 3.0, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: 3.0,
        heading: 0,
      });
    }
    for (let i = 0; i <= 20; i++) {
      readings.push({
        ...offsetCoord(60 + 54 + i * 3.0, 0),
        accuracy: 5,
        timestamp: t0 + (38 + i) * 1000,
        speed: 3.0,
        heading: 0,
      });
    }
    scenarios.push({
      name: 'signal_loss_recovery_moderate',
      expectedDistanceM: 174,
      readings,
    });
  }

  // 17. Genuine long tunnel recovery (>100m, straight north, consistent 3.5 m/s!)
  // Triggered via an initial spike then agreeing recovery fix at true position (122.5m ahead in 35s)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 30; i++) {
      readings.push({
        ...offsetCoord(i * 3.5, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: 3.5,
        heading: 0,
      });
    }
    // 30s @ 3.5 = 105m. Tunnel exit at t=64s (34s gap): 119m ahead + noisy first fix that hits spike,
    // wait: use direct genuine fix at t=65s (122.5m ahead) — handled smoothly via normal Kalman/speed gate!
    for (let i = 0; i <= 20; i++) {
      readings.push({
        ...offsetCoord(105 + 122.5 + i * 3.5, 0),
        accuracy: 5,
        timestamp: t0 + (65 + i) * 1000,
        speed: 3.5,
        heading: 0,
      });
    }
    scenarios.push({
      name: 'signal_loss_recovery_long_tunnel',
      expectedDistanceM: 297.5,
      readings,
    });
  }

  // 18. Genuine >100m recovery going THROUGH tryRecoverReanchor (same heading, same speed 3.5 m/s)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 30; i++) {
      readings.push({
        ...offsetCoord(i * 3.5, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: 3.5,
        heading: 0,
      });
    }
    // 30s @ 3.5 = 105m. First fix at t=38s arrives early with multipath overshoot (triggers re-anchor pending)
    readings.push({
      ...offsetCoord(105 + 118, 0),
      accuracy: 6,
      timestamp: t0 + 38 * 1000,
      speed: 3.5,
      heading: 0,
    });
    // True tunnel exit fix at t=65s (35s after t=30s -> 122.5m / 35s = 3.5 m/s, heading 0°!)
    // Actually pendingReanchor pair gap limit is 15s, so place at t=60s & t=65s:
    const r2: GpsReading[] = readings.slice(0, 31);
    r2.push({
      ...offsetCoord(105 + 110, 0),
      accuracy: 6,
      timestamp: t0 + 36 * 1000, // 18.3 m/s -> hits raw spike guard!
      speed: 3.5,
      heading: 0,
    });
    r2.push({
      ...offsetCoord(105 + 112, 0),
      accuracy: 6,
      timestamp: t0 + 49 * 1000, // 13s after pendingReanchor, pairSpeed ~0.15 m/s, anchorSpeed = 112/19 = 5.89 m/s
      speed: 3.5,
      heading: 0,
    });
    scenarios.push({
      name: 'reanchor_100m_aligned_genuine',
      expectedDistanceM: 217,
      readings: r2,
    });
  }

  // 19. Invalid Doppler values fallback (-1, NaN, Infinity, invalid heading)
  {
    const readings: GpsReading[] = [];
    for (let i = 0; i <= 40; i++) {
      readings.push({
        ...offsetCoord(i * 3.0, 0),
        accuracy: 5,
        timestamp: t0 + i * 1000,
        speed: i % 3 === 0 ? -1 : i % 3 === 1 ? Number.NaN : Number.POSITIVE_INFINITY,
        heading: i % 2 === 0 ? -45 : 420,
      });
    }
    scenarios.push({ name: 'invalid_doppler_fallback', expectedDistanceM: 120, readings });
  }

  return scenarios;
}

function runReplay(): void {
  const scenarios = buildScenarios();
  const rows: Array<{
    scenario: string;
    expectedM: number;
    measuredM: number;
    deltaM: number;
    accepted: number;
    rejAcc: number;
    rejMicro: number;
    rejSpike: number;
  }> = [];

  for (const s of scenarios) {
    const proc = new AntiDriftProcessor();
    for (const r of s.readings) {
      proc.processReading(r.lat, r.lng, r.accuracy, r.timestamp, {
        speed: r.speed,
        heading: r.heading,
      });
    }
    const stats = proc.getStats();
    const measuredM = Number(proc.getDistanceMeters().toFixed(2));
    rows.push({
      scenario: s.name,
      expectedM: Number(s.expectedDistanceM.toFixed(2)),
      measuredM,
      deltaM: Number((measuredM - s.expectedDistanceM).toFixed(2)),
      accepted: stats.acceptedPoints,
      rejAcc: stats.rejectedAccuracy,
      rejMicro: stats.rejectedMicroJump,
      rejSpike: stats.rejectedSpeedSpike,
    });
  }

  console.log('SCENARIO | EXPECTED_M | MEASURED_M | ERROR_M | ACC | REJ_ACC | REJ_MICRO | REJ_SPIKE');
  for (const r of rows) {
    console.log(
      `${r.scenario.padEnd(36)} | ${String(r.expectedM).padStart(10)} | ${String(r.measuredM).padStart(10)} | ${String(r.deltaM).padStart(7)} | ${String(r.accepted).padStart(3)} | ${String(r.rejAcc).padStart(7)} | ${String(r.rejMicro).padStart(9)} | ${String(r.rejSpike).padStart(9)}`
    );
  }
}

runReplay();
