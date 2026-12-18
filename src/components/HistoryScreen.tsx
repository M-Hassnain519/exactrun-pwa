import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { User } from 'firebase/auth';
import {
  Award,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  HardDrive,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PersonalBestKind, RunnerProfile, RunRecord } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';
import {
  getPersonalBestLabel,
  PersonalBestSummary,
} from '../utils/personalBests';
import { calculateRunCalories } from '../utils/profile';
import {
  buildFullHistoryGpx,
  buildRunGpx,
  buildRunsJsonExport,
  downloadTextFile,
  mergeImportedRuns,
  parseAndValidateImportedRunsJson,
  sanitizeFilenameSlug,
} from '../utils/runExport';
import { AggregateStats } from '../utils/storage';
import AdsterraBanner300x250 from './AdsterraBanner300x250';
import { CloudSyncStrip } from './CloudSyncStrip';
import { PersonalBestsSection } from './PersonalBestsSection';

interface HistoryScreenProps {
  runs: RunRecord[];
  stats: AggregateStats;
  profile: RunnerProfile;
  personalBests: PersonalBestSummary;
  brokenPBsByRunId: Record<string, PersonalBestKind[]>;
  authReady: boolean;
  user: User | null;
  isSyncing: boolean;
  pendingSyncCount?: number;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow?: () => void;
  onImportRuns: (mergedRuns: RunRecord[], changedIds: string[]) => void;
  onSelectRun: (run: RunRecord) => void;
  onDeleteRun: (id: string) => void;
  onGoToTrack: () => void;
  isActiveTab?: boolean;
}

export function HistoryScreen({
  runs,
  stats,
  profile,
  personalBests,
  brokenPBsByRunId,
  authReady,
  user,
  isSyncing,
  pendingSyncCount = 0,
  authError,
  onSignIn,
  onSignOut,
  onSyncNow,
  onImportRuns,
  onSelectRun,
  onDeleteRun,
  onGoToTrack,
  isActiveTab = true,
}: HistoryScreenProps) {
  const [pendingDeleteRun, setPendingDeleteRun] = useState<RunRecord | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!pendingDeleteRun) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingDeleteRun(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [pendingDeleteRun]);

  const handleExportAllGpx = () => {
    if (runs.length === 0) return;
    const gpx = buildFullHistoryGpx(runs);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`exactrun-history-${stamp}.gpx`, gpx, 'application/gpx+xml');
    setBackupNotice({
      kind: 'success',
      text: `Exported ${runs.length} run${runs.length === 1 ? '' : 's'} as GPX.`,
    });
  };

  const handleExportAllJson = () => {
    if (runs.length === 0) return;
    const json = buildRunsJsonExport(runs);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`exactrun-backup-${stamp}.json`, json, 'application/json');
    setBackupNotice({
      kind: 'success',
      text: `Exported ${runs.length} run${runs.length === 1 ? '' : 's'} as JSON backup.`,
    });
  };

  const handleExportSingleGpx = (run: RunRecord) => {
    const gpx = buildRunGpx(run);
    const datePart = run.dateIso.slice(0, 10);
    downloadTextFile(
      `${sanitizeFilenameSlug(run.title)}-${datePart}.gpx`,
      gpx,
      'application/gpx+xml'
    );
  };

  const handleExportSingleJson = (run: RunRecord) => {
    const json = buildRunsJsonExport([run]);
    const datePart = run.dateIso.slice(0, 10);
    downloadTextFile(
      `${sanitizeFilenameSlug(run.title)}-${datePart}.json`,
      json,
      'application/json'
    );
  };

  const handleImportFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseAndValidateImportedRunsJson(text);
      if (parsed.error || parsed.validRuns.length === 0) {
        setBackupNotice({
          kind: 'error',
          text: parsed.error || 'Could not import JSON backup.',
        });
        return;
      }

      const defaultStatus = user ? 'pending' : 'local';
      const existingIds = new Set(runs.map((r) => r.id));
      const merged = mergeImportedRuns(runs, parsed.validRuns, defaultStatus);
      const changedIds = merged.mergedRuns
        .filter((r) => {
          if (!existingIds.has(r.id)) return true;
          const prev = runs.find((old) => old.id === r.id);
          return prev && prev.updatedAtIso !== r.updatedAtIso;
        })
        .map((r) => r.id);

      onImportRuns(merged.mergedRuns, changedIds);

      const parts: string[] = [];
      if (merged.addedCount > 0) parts.push(`${merged.addedCount} added`);
      if (merged.updatedCount > 0) parts.push(`${merged.updatedCount} updated`);
      if (merged.skippedDuplicates > 0) parts.push(`${merged.skippedDuplicates} duplicates skipped`);
      if (parsed.skippedCount > 0) parts.push(`${parsed.skippedCount} invalid ignored`);

      setBackupNotice({
        kind: 'success',
        text: `Import complete: ${parts.join(', ') || 'No new runs'}.`,
      });
    };
    reader.onerror = () => {
      setBackupNotice({
        kind: 'error',
        text: 'Failed to read selected backup file.',
      });
    };
    reader.readAsText(file);
  };

  const renderRunSyncBadge = (run: RunRecord) => {
    if (user && run.syncStatus === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 whitespace-nowrap dark:bg-amber-950/60 dark:text-amber-300">
          <Clock className="h-2.5 w-2.5" />
          <span>Pending Sync</span>
        </span>
      );
    }
    if (user && run.syncStatus === 'synced') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 whitespace-nowrap dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 className="h-2.5 w-2.5" />
          <span>Synced</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 whitespace-nowrap dark:bg-slate-800 dark:text-slate-300">
        <HardDrive className="h-2.5 w-2.5" />
        <span>Local Only</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
          Run History
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Saved sessions, splits, route maps, and portable GPX / JSON backups.
        </p>
      </div>

      {/* Compact Cloud Sync status */}
      <CloudSyncStrip
        authReady={authReady}
        user={user}
        isSyncing={isSyncing}
        pendingSyncCount={pendingSyncCount}
        authError={authError}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
        onSyncNow={onSyncNow}
      />

      {/* Aggregate KPI strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800/90 dark:bg-[#11192B] dark:shadow-[0_10px_28px_-14px_rgba(16,185,129,0.18)]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Distance</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-emerald-700 sm:text-3xl dark:text-emerald-400">
              {stats.totalDistanceKm.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">km</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800/90 dark:bg-[#11192B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Runs</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">
            {stats.totalRuns}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800/90 dark:bg-[#11192B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Longest Run</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">
              {stats.longestRunKm.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">km</span>
          </div>
        </div>
      </div>

      {/* Personal Best Badges */}
      <PersonalBestsSection summary={personalBests} compact />

      {/* GPX / JSON Backup & Restore Controls */}
      <div className="rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-2xs dark:border-slate-800/90 dark:bg-[#11192B]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Export &amp; Restore Backup
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Portable GPX tracks and full JSON backups with duplicate-ID protection.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportAllGpx}
              disabled={runs.length === 0}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export GPX</span>
            </button>
            <button
              type="button"
              onClick={handleExportAllJson}
              disabled={runs.length === 0}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import JSON</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="hidden"
              aria-label="Import ExactRun JSON backup file"
            />
          </div>
        </div>

        {backupNotice && (
          <p
            role="status"
            className={`mt-2 text-xs font-medium ${
              backupNotice.kind === 'error'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {backupNotice.text}
          </p>
        )}
      </div>

      {/* Run log list */}
      {runs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/90 bg-white px-6 py-14 text-center shadow-2xs dark:border-slate-800/90 dark:bg-[#11192B]">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">No saved runs yet</h2>
          <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            Record your first run on the Run tab or import a JSON backup above.
          </p>
          <button
            type="button"
            onClick={onGoToTrack}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-full bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            Start Running
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:divide-slate-800 dark:border-slate-800/90 dark:bg-[#11192B]">
          {runs.map((run) => {
            const dateStr = new Date(run.dateIso).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
            const kcal =
              typeof run.calories === 'number' && run.calories >= 0
                ? run.calories
                : calculateRunCalories(run.distanceKm, run.durationSec, profile);

            return (
              <div
                key={run.id}
                className="flex flex-col gap-2 px-4 py-4 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5 dark:hover:bg-slate-800/60"
              >
                <button
                  type="button"
                  onClick={() => onSelectRun(run)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left focus-visible:outline-2 focus-visible:outline-emerald-600"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
                        {run.title}
                      </span>
                      {renderRunSyncBadge(run)}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{dateStr}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {(run.splits500m?.filter((s) => !s.isPartial).length ??
                          run.splits.filter((s) => !s.isPartial).length * 2)}{' '}
                        × 500m splits
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{kcal} kcal</span>
                      {(brokenPBsByRunId[run.id]?.length ?? 0) > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                            <Award className="h-3 w-3" />
                            <span>
                              PB:{' '}
                              {brokenPBsByRunId[run.id]
                                .map(getPersonalBestLabel)
                                .join(', ')}
                            </span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 sm:gap-4">
                    <div className="text-right">
                      <div className="font-mono text-base font-bold tabular-nums text-emerald-700 sm:text-lg dark:text-emerald-400">
                        {run.distanceKm.toFixed(3)} km
                      </div>
                      <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {formatDuration(run.movingDurationSec ?? run.durationSec)} ·{' '}
                        {formatPace(run.avgPaceSecPerKm)} /km
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                  </div>
                </button>

                <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-slate-100 pt-2 sm:border-t-0 sm:pt-0 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleExportSingleGpx(run)}
                    className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    aria-label={`Export ${run.title} as GPX`}
                  >
                    GPX
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportSingleJson(run)}
                    className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    aria-label={`Export ${run.title} as JSON`}
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDeleteRun(run)}
                    className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-rose-500 dark:text-slate-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    aria-label={`Delete ${run.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Centered 300x250 Banner Ad */}
      <AdsterraBanner300x250 enabled={isActiveTab} />

      {pendingDeleteRun &&
        (() => {
          const pendingDateStr = new Date(pendingDeleteRun.dateIso).toLocaleDateString(
            undefined,
            {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            }
          );

          const modal = (
            <div
              className="fixed inset-0 z-[10000] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/60 p-4 backdrop-blur-xs"
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-run-modal-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setPendingDeleteRun(null);
                }
              }}
            >
              <div className="relative z-[1] flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0F172A]">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                      <Trash2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h2
                        id="delete-run-modal-title"
                        className="font-display text-lg font-bold leading-snug text-slate-900 dark:text-white"
                      >
                        Delete Run?
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        This action cannot be undone.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPendingDeleteRun(null)}
                    className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    aria-label="Cancel deletion"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="space-y-3 px-5 py-4">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Are you sure you want to permanently remove this saved run from your history?
                  </p>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/70">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {pendingDeleteRun.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{pendingDateStr}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {pendingDeleteRun.distanceKm.toFixed(3)} km
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatDuration(pendingDeleteRun.durationSec)} ·{' '}
                        {formatPace(pendingDeleteRun.avgPaceSecPerKm)} /km
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2.5 border-t border-slate-100 px-5 py-3.5 sm:flex-row sm:justify-end dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteRun(null)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-600 sm:w-auto dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const idToDelete = pendingDeleteRun.id;
                      setPendingDeleteRun(null);
                      onDeleteRun(idToDelete);
                    }}
                    className="min-h-[44px] w-full rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-rose-500 sm:w-auto"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          );

          return typeof document !== 'undefined'
            ? createPortal(modal, document.body)
            : modal;
        })()}
    </div>
  );
}
