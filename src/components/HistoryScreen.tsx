import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { User } from 'firebase/auth';
import {
  Award,
  ChevronRight,
  Clock,
  HardDrive,
  Trash2,
  X,
} from 'lucide-react';
import { PersonalBestKind, RunnerProfile, RunRecord } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';
import {
  getPersonalBestLabel,
  PersonalBestSummary,
} from '../utils/personalBests';
import { calculateRunCalories } from '../utils/profile';
import { AggregateStats } from '../utils/storage';
import AdsterraBanner300x250 from './AdsterraBanner300x250';
import { CloudSyncStrip, SyncNotice } from './CloudSyncStrip';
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
  quarantinedSyncCount?: number;
  authError: string | null;
  syncNotice?: SyncNotice | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow?: () => void;
  onExportBackup?: () => void;
  onDiscardFailedSyncItems?: () => void;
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
  quarantinedSyncCount = 0,
  authError,
  syncNotice = null,
  onSignIn,
  onSignOut,
  onSyncNow,
  onExportBackup,
  onDiscardFailedSyncItems,
  onSelectRun,
  onDeleteRun,
  onGoToTrack,
  isActiveTab = true,
}: HistoryScreenProps) {
  const [pendingDeleteRun, setPendingDeleteRun] = useState<RunRecord | null>(null);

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
      return null;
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
          Saved sessions, splits, route maps, and synced runs.
        </p>
      </div>

      {/* Compact Cloud Sync status */}
      <CloudSyncStrip
        authReady={authReady}
        user={user}
        isSyncing={isSyncing}
        pendingSyncCount={pendingSyncCount}
        quarantinedSyncCount={quarantinedSyncCount}
        authError={authError}
        syncNotice={syncNotice}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
        onSyncNow={onSyncNow}
        onExportBackup={onExportBackup}
        onDiscardFailedSyncItems={onDiscardFailedSyncItems}
      />

      {/* Aggregate KPI strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-[#DCE7E2] bg-white p-4 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19] dark:shadow-[0_10px_28px_-14px_rgba(16,185,129,0.18)]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Distance</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-emerald-700 sm:text-3xl dark:text-emerald-400">
              {stats.totalDistanceKm.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">km</span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#DCE7E2] bg-white p-4 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Runs</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">
            {stats.totalRuns}
          </div>
        </div>

        <div className="rounded-2xl border border-[#DCE7E2] bg-white p-4 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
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

      {/* Run log list */}
      {runs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#DCE7E2] bg-white px-6 py-14 text-center shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">No saved runs yet</h2>
          <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            Record your first run on the Run tab to see it saved here.
          </p>
          <button
            type="button"
            onClick={onGoToTrack}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-full bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#04140F] dark:hover:bg-emerald-400"
          >
            Start Running
          </button>
        </div>
      ) : (
        <div className="divide-y divide-[#E7EFEA] overflow-hidden rounded-2xl border border-[#DCE7E2] bg-white shadow-2xs dark:divide-[#1A352C] dark:border-[#1A352C] dark:bg-[#0D1E19]">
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
                className="flex items-center gap-2 px-4 py-4 transition-colors hover:bg-slate-50 sm:gap-3 sm:px-5 dark:hover:bg-slate-800/60"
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

                <button
                  type="button"
                  onClick={() => setPendingDeleteRun(run)}
                  className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-rose-500 dark:text-slate-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  aria-label={`Delete ${run.title}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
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
              <div className="relative z-[1] flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#DCE7E2] bg-white shadow-2xl dark:border-[#1A352C] dark:bg-[#0D1E19]">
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
