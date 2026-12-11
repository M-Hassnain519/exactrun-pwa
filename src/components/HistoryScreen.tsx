import { User } from 'firebase/auth';
import { ChevronRight, Trash2 } from 'lucide-react';
import { RunnerProfile, RunRecord } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';
import { calculateRunCalories } from '../utils/profile';
import { AggregateStats } from '../utils/storage';
import { CloudSyncStrip } from './CloudSyncStrip';

interface HistoryScreenProps {
  runs: RunRecord[];
  stats: AggregateStats;
  profile: RunnerProfile;
  authReady: boolean;
  user: User | null;
  isSyncing: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSelectRun: (run: RunRecord) => void;
  onDeleteRun: (id: string) => void;
  onGoToTrack: () => void;
}

export function HistoryScreen({
  runs,
  stats,
  profile,
  authReady,
  user,
  isSyncing,
  authError,
  onSignIn,
  onSignOut,
  onSelectRun,
  onDeleteRun,
  onGoToTrack,
}: HistoryScreenProps) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
          Run History
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Saved sessions, splits, and route maps.
        </p>
      </div>

      {/* Compact Cloud Sync status */}
      <CloudSyncStrip
        authReady={authReady}
        user={user}
        isSyncing={isSyncing}
        authError={authError}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
      />

      {/* Aggregate KPI strip (zero Best Pace clutter) */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Distance</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-emerald-700 sm:text-3xl dark:text-emerald-400">
              {stats.totalDistanceKm.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">km</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Runs</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">
            {stats.totalRuns}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Longest Run</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">
              {stats.longestRunKm.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">km</span>
          </div>
        </div>
      </div>

      {/* Run log list */}
      {runs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">No saved runs yet</h2>
          <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            Record your first run on the Track tab to see your distance, splits, and route map here.
          </p>
          <button
            type="button"
            onClick={onGoToTrack}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-emerald-600/30 bg-emerald-50 px-5 py-2.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
          >
            Go to Track
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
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
                className="flex items-center justify-between gap-3 px-4 py-4 transition-colors hover:bg-slate-50 sm:px-5 dark:hover:bg-slate-800/60"
              >
                <button
                  type="button"
                  onClick={() => onSelectRun(run)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left focus-visible:outline-2 focus-visible:outline-emerald-600"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
                      {run.title}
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
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 sm:gap-5">
                    <div className="text-right">
                      <div className="font-mono text-base font-bold tabular-nums text-emerald-700 sm:text-lg dark:text-emerald-400">
                        {run.distanceKm.toFixed(3)} km
                      </div>
                      <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {formatDuration(run.durationSec)} · {formatPace(run.avgPaceSecPerKm)} /km
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteRun(run.id)}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-2 focus-visible:outline-rose-500 dark:text-slate-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                  aria-label={`Delete ${run.title}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
