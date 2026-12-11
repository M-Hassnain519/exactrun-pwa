import { RunRecord, SplitRecord } from '../types/run';

/**
 * Derive approximate 500m (0.50 km) split intervals from legacy 1 km splits
 * for historical runs recorded prior to native 500m interval tracking.
 */
export function deriveHalfKmSplitsFallback(splits1Km: SplitRecord[]): SplitRecord[] {
  if (!Array.isArray(splits1Km) || splits1Km.length === 0) return [];

  const result: SplitRecord[] = [];
  let index = 1;
  let prevCumulative = 0;

  for (const s of splits1Km) {
    if (!s.isPartial) {
      const halfDur = Math.max(1, Math.round(s.splitDurationSec / 2));
      const secondHalfDur = Math.max(1, s.splitDurationSec - halfDur);

      result.push({
        kmIndex: index++,
        splitDurationSec: halfDur,
        cumulativeDurationSec: prevCumulative + halfDur,
        paceSecPerKm: s.paceSecPerKm,
      });

      result.push({
        kmIndex: index++,
        splitDurationSec: secondHalfDur,
        cumulativeDurationSec: prevCumulative + s.splitDurationSec,
        paceSecPerKm: s.paceSecPerKm,
      });
      prevCumulative += s.splitDurationSec;
    } else if (s.partialDistanceKm && s.partialDistanceKm > 0.5) {
      const fullHalfRatio = 0.5 / s.partialDistanceKm;
      const firstHalfDur = Math.max(1, Math.round(s.splitDurationSec * fullHalfRatio));
      const remDur = Math.max(1, s.splitDurationSec - firstHalfDur);
      const remDist = Number((s.partialDistanceKm - 0.5).toFixed(2));

      result.push({
        kmIndex: index++,
        splitDurationSec: firstHalfDur,
        cumulativeDurationSec: prevCumulative + firstHalfDur,
        paceSecPerKm: s.paceSecPerKm,
      });

      if (remDist >= 0.05) {
        result.push({
          kmIndex: index++,
          splitDurationSec: remDur,
          cumulativeDurationSec: prevCumulative + s.splitDurationSec,
          paceSecPerKm: s.paceSecPerKm,
          isPartial: true,
          partialDistanceKm: remDist,
        });
      }
      prevCumulative += s.splitDurationSec;
    } else {
      result.push({
        ...s,
        kmIndex: index++,
      });
      prevCumulative += s.splitDurationSec;
    }
  }

  return result;
}

export function getRunHalfKmSplits(run: Pick<RunRecord, 'splits' | 'splits500m'>): SplitRecord[] {
  if (Array.isArray(run.splits500m) && run.splits500m.length > 0) {
    return run.splits500m;
  }
  return deriveHalfKmSplitsFallback(run.splits);
}

export function formatHalfKmMarkLabel(split: SplitRecord): string {
  if (split.isPartial && split.partialDistanceKm) {
    return `+${split.partialDistanceKm.toFixed(2)} km`;
  }
  return `${(split.kmIndex * 0.5).toFixed(2)} km`;
}
