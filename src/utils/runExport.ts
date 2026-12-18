import { RunRecord, RunSyncStatus, SplitRecord } from '../types/run';
import { APP_VERSION } from './versionCheck';

export interface ExactRunJsonBackup {
  schema: 'exactrun-backup-v1';
  appVersion: string;
  exportedAtIso: string;
  userAgent: string;
  runCount: number;
  runs: RunRecord[];
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeFilenameSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'exactrun-session';
}

function buildTrackXml(run: RunRecord): string {
  const startMs = Number.isFinite(new Date(run.dateIso).getTime())
    ? new Date(run.dateIso).getTime()
    : Date.now();
  const totalSec = Math.max(1, run.totalElapsedSec ?? run.durationSec ?? 1);
  const points = Array.isArray(run.route) ? run.route : [];
  const elevations = Array.isArray(run.routeElevations) ? run.routeElevations : [];

  const trkpts = points
    .filter(
      (pt) =>
        Array.isArray(pt) &&
        pt.length >= 2 &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1]) &&
        Math.abs(pt[0]) <= 90 &&
        Math.abs(pt[1]) <= 180
    )
    .map((pt, idx, validArr) => {
      const ratio = validArr.length > 1 ? idx / (validArr.length - 1) : 0;
      const pointTimeIso = new Date(startMs + ratio * totalSec * 1000).toISOString();
      const rawEle = elevations[idx];
      const eleLine =
        typeof rawEle === 'number' && Number.isFinite(rawEle)
          ? `\n        <ele>${rawEle.toFixed(1)}</ele>`
          : '';
      return `      <trkpt lat="${pt[0].toFixed(6)}" lon="${pt[1].toFixed(6)}">${eleLine}
        <time>${pointTimeIso}</time>
      </trkpt>`;
    })
    .join('\n');

  const safeTitle = escapeXml(run.title || 'ExactRun Session');
  const desc = escapeXml(
    `Distance: ${run.distanceKm.toFixed(3)} km | Moving: ${Math.round(
      run.movingDurationSec ?? run.durationSec
    )}s | Elapsed: ${Math.round(totalSec)}s`
  );

  return `  <trk>
    <name>${safeTitle}</name>
    <desc>${desc}</desc>
    <type>running</type>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>`;
}

export function buildRunGpx(run: RunRecord): string {
  const safeName = escapeXml(run.title || 'ExactRun Session');
  const safeDate = Number.isFinite(new Date(run.dateIso).getTime())
    ? new Date(run.dateIso).toISOString()
    : new Date().toISOString();

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ExactRun v${escapeXml(APP_VERSION)}" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${safeName}</name>
    <time>${safeDate}</time>
  </metadata>
${buildTrackXml(run)}
</gpx>
`;
}

export function buildFullHistoryGpx(runs: RunRecord[]): string {
  const exportedIso = new Date().toISOString();
  const tracks = runs.map((run) => buildTrackXml(run)).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ExactRun v${escapeXml(APP_VERSION)}" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>ExactRun Full History (${runs.length} runs)</name>
    <time>${exportedIso}</time>
  </metadata>
${tracks}
</gpx>
`;
}

export function buildRunsJsonExport(runs: RunRecord[]): string {
  const payload: ExactRunJsonBackup = {
    schema: 'exactrun-backup-v1',
    appVersion: APP_VERSION,
    exportedAtIso: new Date().toISOString(),
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    runCount: runs.length,
    runs,
  };
  return JSON.stringify(payload, null, 2);
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string
): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function sanitizeSplitArray(raw: unknown): SplitRecord[] {
  if (!Array.isArray(raw)) return [];
  const valid: SplitRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<SplitRecord>;
    if (
      typeof s.kmIndex === 'number' &&
      Number.isFinite(s.kmIndex) &&
      typeof s.splitDurationSec === 'number' &&
      Number.isFinite(s.splitDurationSec) &&
      typeof s.cumulativeDurationSec === 'number' &&
      Number.isFinite(s.cumulativeDurationSec) &&
      typeof s.paceSecPerKm === 'number' &&
      Number.isFinite(s.paceSecPerKm)
    ) {
      valid.push({
        kmIndex: s.kmIndex,
        splitDurationSec: s.splitDurationSec,
        cumulativeDurationSec: s.cumulativeDurationSec,
        paceSecPerKm: s.paceSecPerKm,
        isPartial: Boolean(s.isPartial),
        partialDistanceKm:
          typeof s.partialDistanceKm === 'number' && Number.isFinite(s.partialDistanceKm)
            ? s.partialDistanceKm
            : undefined,
      });
    }
  }
  return valid;
}

function validateRunRecordCandidate(raw: unknown): RunRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<RunRecord>;

  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) return null;
  if (typeof obj.dateIso !== 'string' || !Number.isFinite(new Date(obj.dateIso).getTime())) {
    return null;
  }
  if (typeof obj.distanceKm !== 'number' || !Number.isFinite(obj.distanceKm) || obj.distanceKm < 0 || obj.distanceKm > 500) {
    return null;
  }
  if (typeof obj.durationSec !== 'number' || !Number.isFinite(obj.durationSec) || obj.durationSec <= 0 || obj.durationSec > 86400) {
    return null;
  }

  const route: Array<[number, number]> = [];
  if (Array.isArray(obj.route)) {
    for (const pt of obj.route) {
      if (
        Array.isArray(pt) &&
        pt.length >= 2 &&
        typeof pt[0] === 'number' &&
        typeof pt[1] === 'number' &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1]) &&
        Math.abs(pt[0]) <= 90 &&
        Math.abs(pt[1]) <= 180
      ) {
        route.push([pt[0], pt[1]]);
      }
    }
  }

  const routeElevations: Array<number | null> | undefined = Array.isArray(obj.routeElevations)
    ? obj.routeElevations.slice(0, route.length).map((e) =>
        typeof e === 'number' && Number.isFinite(e) ? e : null
      )
    : undefined;

  const filterStats = obj.filterStats && typeof obj.filterStats === 'object'
    ? {
        totalReadings: Math.max(0, Math.round(Number(obj.filterStats.totalReadings) || 0)),
        rejectedAccuracy: Math.max(0, Math.round(Number(obj.filterStats.rejectedAccuracy) || 0)),
        rejectedMicroJump: Math.max(0, Math.round(Number(obj.filterStats.rejectedMicroJump) || 0)),
        rejectedSpeedSpike: Math.max(0, Math.round(Number(obj.filterStats.rejectedSpeedSpike) || 0)),
        acceptedPoints: Math.max(0, Math.round(Number(obj.filterStats.acceptedPoints) || route.length)),
      }
    : {
        totalReadings: route.length,
        rejectedAccuracy: 0,
        rejectedMicroJump: 0,
        rejectedSpeedSpike: 0,
        acceptedPoints: route.length,
      };

  const sanitized: RunRecord = {
    id: obj.id.trim().slice(0, 80),
    title:
      typeof obj.title === 'string' && obj.title.trim().length > 0
        ? obj.title.trim().slice(0, 80)
        : 'Imported Run',
    dateIso: new Date(obj.dateIso).toISOString(),
    updatedAtIso:
      typeof obj.updatedAtIso === 'string' && Number.isFinite(new Date(obj.updatedAtIso).getTime())
        ? new Date(obj.updatedAtIso).toISOString()
        : undefined,
    targetKm:
      typeof obj.targetKm === 'number' && obj.targetKm > 0 && obj.targetKm <= 500
        ? obj.targetKm
        : null,
    distanceKm: Number(obj.distanceKm.toFixed(3)),
    verifiedDistanceKm:
      typeof obj.verifiedDistanceKm === 'number' && Number.isFinite(obj.verifiedDistanceKm)
        ? obj.verifiedDistanceKm
        : Number(obj.distanceKm.toFixed(3)),
    pointsAwarded:
      typeof obj.pointsAwarded === 'number' && Number.isFinite(obj.pointsAwarded)
        ? obj.pointsAwarded
        : undefined,
    runPointsAwarded:
      typeof obj.runPointsAwarded === 'number' && Number.isFinite(obj.runPointsAwarded)
        ? obj.runPointsAwarded
        : undefined,
    streakBonusAwarded:
      typeof obj.streakBonusAwarded === 'number' && Number.isFinite(obj.streakBonusAwarded)
        ? obj.streakBonusAwarded
        : undefined,
    integritySeal:
      typeof obj.integritySeal === 'string' ? obj.integritySeal.slice(0, 32) : undefined,
    durationSec: Math.round(obj.durationSec),
    movingDurationSec:
      typeof obj.movingDurationSec === 'number' && Number.isFinite(obj.movingDurationSec)
        ? Math.max(1, Math.round(obj.movingDurationSec))
        : undefined,
    totalElapsedSec:
      typeof obj.totalElapsedSec === 'number' && Number.isFinite(obj.totalElapsedSec)
        ? Math.max(1, Math.round(obj.totalElapsedSec))
        : undefined,
    avgPaceSecPerKm:
      typeof obj.avgPaceSecPerKm === 'number' &&
      Number.isFinite(obj.avgPaceSecPerKm) &&
      obj.avgPaceSecPerKm > 0
        ? obj.avgPaceSecPerKm
        : null,
    bestSplitPaceSecPerKm:
      typeof obj.bestSplitPaceSecPerKm === 'number' &&
      Number.isFinite(obj.bestSplitPaceSecPerKm) &&
      obj.bestSplitPaceSecPerKm > 0
        ? obj.bestSplitPaceSecPerKm
        : null,
    calories:
      typeof obj.calories === 'number' && Number.isFinite(obj.calories) && obj.calories >= 0
        ? Math.round(obj.calories)
        : undefined,
    splits: sanitizeSplitArray(obj.splits),
    splits500m: Array.isArray(obj.splits500m) ? sanitizeSplitArray(obj.splits500m) : undefined,
    route,
    routeElevations,
    filterStats,
    syncStatus: obj.syncStatus,
  };

  return sanitized;
}

export function parseAndValidateImportedRunsJson(rawText: string): {
  validRuns: RunRecord[];
  skippedCount: number;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    let rawList: unknown[] | null = null;

    if (Array.isArray(parsed)) {
      rawList = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as { schema?: unknown; runs?: unknown };
      if (obj.schema && obj.schema !== 'exactrun-backup-v1') {
        return {
          validRuns: [],
          skippedCount: 0,
          error: 'Unsupported backup schema. Export a JSON file from ExactRun first.',
        };
      }
      if (Array.isArray(obj.runs)) {
        rawList = obj.runs;
      }
    }

    if (!rawList) {
      return {
        validRuns: [],
        skippedCount: 0,
        error: 'Invalid JSON backup format: expected a "runs" array.',
      };
    }

    const validRuns: RunRecord[] = [];
    let skippedCount = 0;
    for (const item of rawList) {
      const valid = validateRunRecordCandidate(item);
      if (valid) {
        validRuns.push(valid);
      } else {
        skippedCount += 1;
      }
    }

    if (validRuns.length === 0) {
      return {
        validRuns: [],
        skippedCount,
        error: 'No valid runs found inside this JSON file.',
      };
    }

    return { validRuns, skippedCount };
  } catch {
    return {
      validRuns: [],
      skippedCount: 0,
      error: 'Could not parse JSON file. Make sure the file is valid ExactRun JSON.',
    };
  }
}

export function mergeImportedRuns(
  existingRuns: RunRecord[],
  importedRuns: RunRecord[],
  defaultSyncStatus: RunSyncStatus
): {
  mergedRuns: RunRecord[];
  addedCount: number;
  updatedCount: number;
  skippedDuplicates: number;
} {
  const byId = new Map<string, RunRecord>();
  for (const run of existingRuns) {
    byId.set(run.id, run);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let skippedDuplicates = 0;

  for (const imported of importedRuns) {
    const current = byId.get(imported.id);
    if (!current) {
      byId.set(imported.id, {
        ...imported,
        syncStatus: defaultSyncStatus,
      });
      addedCount += 1;
      continue;
    }

    const existingUpdatedMs = current.updatedAtIso
      ? new Date(current.updatedAtIso).getTime()
      : new Date(current.dateIso).getTime();
    const importedUpdatedMs = imported.updatedAtIso
      ? new Date(imported.updatedAtIso).getTime()
      : new Date(imported.dateIso).getTime();

    if (
      Number.isFinite(importedUpdatedMs) &&
      Number.isFinite(existingUpdatedMs) &&
      importedUpdatedMs > existingUpdatedMs
    ) {
      byId.set(imported.id, {
        ...imported,
        syncStatus: defaultSyncStatus,
      });
      updatedCount += 1;
    } else {
      skippedDuplicates += 1;
    }
  }

  const mergedRuns = Array.from(byId.values()).sort(
    (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
  );

  return {
    mergedRuns,
    addedCount,
    updatedCount,
    skippedDuplicates,
  };
}
