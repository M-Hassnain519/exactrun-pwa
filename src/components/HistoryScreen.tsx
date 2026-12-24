import { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowUpDown,
  Award,
  Calendar,
  ChevronRight,
  Clock,
  HardDrive,
  Hash,
  MapPin,
  RotateCcw,
  Route,
  Trash2,
  Trophy,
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
import { AnalyticsDashboard } from './AnalyticsDashboard';
import { CloudSyncStrip, SyncNotice } from './CloudSyncStrip';
import { PersonalBestsSection } from './PersonalBestsSection';
import {
  BadgeTone,
  Button,
  Card,
  Dialog,
  EmptyState,
  InfoChip,
  SegmentedControl,
  StatusBadge,
} from './ui';

type DateFilter = 'all' | '7d' | '30d' | 'year';
type SortOption = 'newest' | 'distance' | 'duration';
type HistoryView = 'runs' | 'analytics';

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
  currentStreak?: number;
  todayDateKey?: string;
}

function formatRunDate(dateIso: string): string {
  const parsed = new Date(dateIso);
  if (Number.isNaN(parsed.getTime())) return 'Unknown date';
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTotalTime(totalSec: number): string {
  const safeSec = Number.isFinite(totalSec) ? Math.max(0, Math.floor(totalSec)) : 0;
  const hours = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const secs = safeSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

function resolveRunModeMeta(run: RunRecord): { label: string; tone: BadgeTone } {
  const goal = run.goal;
  if (goal) {
    if (goal.mode === 'distance') {
      const dist = goal.targetDistanceKm ?? run.targetKm;
      if (dist === 2) {
        return { label: '2 km Benchmark', tone: 'brand' };
      }
      return {
        label: dist && dist > 0 ? `${dist % 1 === 0 ? dist.toFixed(0) : dist} km Goal` : 'Distance Goal',
        tone: 'brand',
      };
    }
    if (goal.mode === 'intervals') {
      return { label: 'Intervals', tone: 'info' };
    }
    if (goal.mode === 'target_pace') {
      return { label: 'Tempo / Race', tone: 'warning' };
    }
    if (goal.mode === 'time') {
      return { label: 'Time Goal', tone: 'info' };
    }
    return { label: 'Free Run', tone: 'neutral' };
  }
  if (typeof run.targetKm === 'number' && run.targetKm > 0) {
    return {
      label:
        run.targetKm === 2
          ? '2 km Benchmark'
          : `${run.targetKm % 1 === 0 ? run.targetKm.toFixed(0) : run.targetKm} km Goal`,
      tone: 'brand',
    };
  }
  return { label: 'Free Run', tone: 'neutral' };
}

function getFullHalfKmSplitCount(run: RunRecord): number {
  if (Array.isArray(run.splits500m) && run.splits500m.length > 0) {
    return run.splits500m.filter((s) => !s.isPartial).length;
  }
  if (Array.isArray(run.splits) && run.splits.length > 0) {
    return run.splits.filter((s) => !s.isPartial).length * 2;
  }
  return 0;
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
  currentStreak = 0,
  todayDateKey,
}: HistoryScreenProps) {
  const [historyView, setHistoryView] = useState<HistoryView>('runs');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [visibleCount, setVisibleCount] = useState<number>(40);
  const [pendingDeleteRun, setPendingDeleteRun] = useState<RunRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const isFilterActive = dateFilter !== 'all' || sortBy !== 'newest';

  const filteredRuns = useMemo(() => {
    const now = new Date();
    const nowMs = now.getTime();
    const currentYear = now.getFullYear();

    const filtered = runs.filter((run) => {
      if (dateFilter === 'all') return true;
      const runMs = new Date(run.dateIso).getTime();
      if (Number.isNaN(runMs)) return false;
      if (dateFilter === '7d') {
        return nowMs - runMs <= 7 * 24 * 60 * 60 * 1000;
      }
      if (dateFilter === '30d') {
        return nowMs - runMs <= 30 * 24 * 60 * 60 * 1000;
      }
      return new Date(runMs).getFullYear() === currentYear;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === 'distance') {
        return (Number(b.distanceKm) || 0) - (Number(a.distanceKm) || 0);
      }
      if (sortBy === 'duration') {
        const aDur = Number(a.movingDurationSec ?? a.durationSec) || 0;
        const bDur = Number(b.movingDurationSec ?? b.durationSec) || 0;
        return bDur - aDur;
      }
      const aTime = new Date(a.dateIso).getTime() || 0;
      const bTime = new Date(b.dateIso).getTime() || 0;
      return bTime - aTime;
    });

    return sorted;
  }, [runs, dateFilter, sortBy]);

  const handleResetFilters = () => {
    setDateFilter('all');
    setSortBy('newest');
    setVisibleCount(40);
  };

  const visibleRuns = useMemo(
    () => filteredRuns.slice(0, visibleCount),
    [filteredRuns, visibleCount]
  );
  const remainingRunCount = Math.max(0, filteredRuns.length - visibleRuns.length);

  const handleOpenDelete = (run: RunRecord) => {
    setIsDeleting(false);
    setPendingDeleteRun(run);
  };

  const handleCloseDelete = () => {
    if (isDeleting) return;
    setPendingDeleteRun(null);
  };

  const handleConfirmDelete = () => {
    if (!pendingDeleteRun || isDeleting) return;
    setIsDeleting(true);
    const idToDelete = pendingDeleteRun.id;
    setPendingDeleteRun(null);
    onDeleteRun(idToDelete);
    setIsDeleting(false);
  };

  const renderRunSyncBadge = (run: RunRecord) => {
    if (user && run.syncStatus === 'pending') {
      return (
        <StatusBadge tone="warning" icon={<Clock className="h-3 w-3" />}>
          Pending Sync
        </StatusBadge>
      );
    }
    if (user && run.syncStatus === 'synced') {
      return null;
    }
    return (
      <StatusBadge tone="neutral" icon={<HardDrive className="h-3 w-3" />}>
        Local Only
      </StatusBadge>
    );
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="er-screen-title">Run History</h1>
          <p className="mt-1 text-sm text-er-muted">
            Saved sessions, splits, route maps, and personal records.
          </p>
        </div>
        {runs.length > 0 && (
          <span className="font-mono text-xs font-semibold tabular-nums text-er-secondary whitespace-nowrap">
            {runs.length} {runs.length === 1 ? 'saved run' : 'saved runs'}
          </span>
        )}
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

      {/* View toggle: Runs log vs Performance Analytics */}
      <SegmentedControl<HistoryView>
        ariaLabel="Switch between saved runs and performance analytics"
        size="sm"
        value={historyView}
        onChange={setHistoryView}
        fullWidth
        options={[
          { value: 'runs', label: 'Runs' },
          { value: 'analytics', label: 'Analytics' },
        ]}
      />

      {historyView === 'analytics' ? (
        <AnalyticsDashboard
          runs={runs}
          personalBests={personalBests}
          currentStreak={currentStreak}
          todayDateKey={todayDateKey}
          onGoToTrack={onGoToTrack}
        />
      ) : (
        <>
      {/* Running Statistics Overview (2x2 on mobile, 4-col on sm+) */}
      <section
        aria-label="Overall running statistics"
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3"
      >
        <Card padding="sm" className="min-w-0 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-er-secondary">
            <span className="truncate">Total Distance</span>
            <Route className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 whitespace-nowrap">
            <span className="font-mono text-2xl leading-none font-bold tabular-nums text-er-brand-soft-fg sm:text-[1.45rem] lg:text-2xl">
              {stats.totalDistanceKm.toFixed(2)}
            </span>
            <span className="text-xs font-semibold text-er-muted">km</span>
          </div>
        </Card>

        <Card padding="sm" className="min-w-0 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-er-secondary">
            <span className="truncate">Total Time</span>
            <Clock className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
          </div>
          <div className="mt-1.5 font-mono text-lg leading-tight font-bold tabular-nums text-er-primary whitespace-nowrap sm:text-[1.15rem] lg:text-xl">
            {formatTotalTime(stats.totalDurationSec)}
          </div>
        </Card>

        <Card padding="sm" className="min-w-0 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-er-secondary">
            <span className="truncate">Total Runs</span>
            <Hash className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
          </div>
          <div className="er-metric mt-1.5 text-2xl leading-none sm:text-[1.45rem] lg:text-2xl">
            {stats.totalRuns}
          </div>
        </Card>

        <Card padding="sm" className="min-w-0 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-er-secondary">
            <span className="truncate">Longest Run</span>
            <Trophy className="h-4 w-4 shrink-0 text-er-warning-fg" aria-hidden="true" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 whitespace-nowrap">
            <span className="er-metric text-2xl leading-none sm:text-[1.45rem] lg:text-2xl">
              {stats.longestRunKm.toFixed(2)}
            </span>
            <span className="text-xs font-semibold text-er-muted">km</span>
          </div>
        </Card>
      </section>

      {/* Personal Bests */}
      <PersonalBestsSection summary={personalBests} compact />

      {/* Filter & Sort toolbar (shown when runs exist) */}
      {runs.length > 0 && (
        <section
          aria-label="Filter and sort runs"
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <SegmentedControl<DateFilter>
            ariaLabel="Filter runs by date"
            size="sm"
            value={dateFilter}
            onChange={setDateFilter}
            fullWidth
            className="sm:w-auto"
            options={[
              { value: 'all', label: 'All' },
              { value: '7d', label: '7 Days' },
              { value: '30d', label: '30 Days' },
              { value: 'year', label: 'Year' },
            ]}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
            <div className="relative flex min-w-0 items-center">
              <ArrowUpDown
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-er-muted"
                aria-hidden="true"
              />
              <select
                aria-label="Sort runs"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="min-h-[38px] rounded-er-md border border-er-border bg-er-surface py-1.5 pr-7 pl-8 text-xs font-semibold text-er-primary transition-colors hover:border-er-border-strong focus:border-er-brand"
              >
                <option value="newest">Newest first</option>
                <option value="distance">Longest distance</option>
                <option value="duration">Longest duration</option>
              </select>
            </div>

            {isFilterActive && (
              <Button variant="ghost" size="sm" onClick={handleResetFilters}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </Button>
            )}

            <span className="text-xs text-er-muted tabular-nums whitespace-nowrap">
              {visibleRuns.length < filteredRuns.length
                ? `${visibleRuns.length} of ${filteredRuns.length} shown`
                : filteredRuns.length === runs.length
                  ? `${runs.length} shown`
                  : `${filteredRuns.length} of ${runs.length}`}
            </span>
          </div>
        </section>
      )}

      {/* Run log list / Empty states */}
      {runs.length === 0 ? (
        <Card padding="md">
          <EmptyState
            icon={<Route className="h-5 w-5 text-er-brand-soft-fg" />}
            title="No saved runs yet"
            description="Record your first run on the Run tab to track distance, pace, splits, route maps, and personal records here."
            action={
              <Button variant="primary" size="md" onClick={onGoToTrack}>
                Start Running
              </Button>
            }
          />
        </Card>
      ) : filteredRuns.length === 0 ? (
        <Card padding="md">
          <EmptyState
            icon={<Calendar className="h-5 w-5 text-er-muted" />}
            title="No runs match this filter"
            description="Try a wider date range or reset your filters to view all saved sessions."
            action={
              <Button variant="outline" size="md" onClick={handleResetFilters}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Reset Filters</span>
              </Button>
            }
          />
        </Card>
      ) : (
        <Card as="section" aria-label="Saved runs" padding="none" className="overflow-hidden">
          <div className="divide-y divide-er-divider">
            {visibleRuns.map((run) => {
              const dateStr = formatRunDate(run.dateIso);
              const modeMeta = resolveRunModeMeta(run);
              const kcal =
                typeof run.calories === 'number' && run.calories >= 0
                  ? run.calories
                  : calculateRunCalories(run.distanceKm, run.durationSec, profile);
              const splitCount = getFullHalfKmSplitCount(run);
              const hasRoute = Array.isArray(run.route) && run.route.length >= 2;
              const runPBs = brokenPBsByRunId[run.id] ?? [];
              const displayDuration = run.movingDurationSec ?? run.durationSec;

              return (
                <div
                  key={run.id}
                  className="flex items-center gap-1.5 px-3 py-3.5 transition-colors hover:bg-er-surface-alt sm:gap-3 sm:px-5 sm:py-4"
                >
                  <button
                    type="button"
                    onClick={() => onSelectRun(run)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-er-sm py-0.5 text-left"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      {/* Title + Mode badge + Sync badge */}
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="max-w-full truncate text-sm font-bold text-er-primary sm:text-base">
                          {run.title}
                        </span>
                        <InfoChip tone={modeMeta.tone} className="py-0.5 text-[10px] sm:text-[11px]">
                          {modeMeta.label}
                        </InfoChip>
                        {renderRunSyncBadge(run)}
                      </div>

                      {/* Scannable numeric row (mobile-first prominent distance) */}
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                        <span className="font-mono text-lg leading-tight font-bold tabular-nums text-er-brand-soft-fg whitespace-nowrap sm:text-xl">
                          {run.distanceKm.toFixed(3)}{' '}
                          <span className="text-xs font-semibold text-er-muted">km</span>
                        </span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-er-primary whitespace-nowrap sm:text-sm">
                          {formatDuration(displayDuration)}
                        </span>
                        <span className="font-mono text-xs font-medium tabular-nums text-er-secondary whitespace-nowrap sm:text-sm">
                          {formatPace(run.avgPaceSecPerKm)} /km
                        </span>
                      </div>

                      {/* Quiet metadata row */}
                      <div className="er-caption flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{dateStr}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{kcal} kcal</span>
                        {splitCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{splitCount} × 500m</span>
                          </>
                        )}
                        {hasRoute && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Route</span>
                            </span>
                          </>
                        )}
                        {runPBs.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-semibold text-er-warning-fg">
                              <Award className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>
                                PB: {runPBs.map(getPersonalBestLabel).join(', ')}
                              </span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-er-muted"
                      aria-hidden="true"
                    />
                  </button>

                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleOpenDelete(run)}
                    aria-label={`Delete ${run.title}`}
                    className="text-er-muted hover:bg-er-error-bg hover:text-er-error-fg"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
          {remainingRunCount > 0 && (
            <div className="border-t border-er-divider bg-er-surface-alt px-4 py-3 text-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleCount((prev) => prev + 40)}
              >
                Show {Math.min(40, remainingRunCount)} more runs ({remainingRunCount} remaining)
              </Button>
            </div>
          )}
        </Card>
      )}
        </>
      )}

      {/* Centered 300x250 Banner Ad */}
      <AdsterraBanner300x250 enabled={isActiveTab} />

      {/* Permanent deletion confirmation dialog */}
      {pendingDeleteRun && (
        <Dialog
          title="Delete Run?"
          subtitle="This action cannot be undone."
          titleId="delete-run-modal-title"
          icon={<Trash2 className="h-5 w-5 text-er-error-fg" />}
          closeLabel="Cancel deletion"
          maxWidth="md"
          zIndexClass="z-[10000]"
          onClose={handleCloseDelete}
          footer={
            <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                size="md"
                disabled={isDeleting}
                onClick={handleCloseDelete}
                className="w-full sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="md"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="w-full sm:w-auto"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{isDeleting ? 'Deleting…' : 'Delete'}</span>
              </Button>
            </div>
          }
        >
          <p className="er-body">
            Are you sure you want to permanently remove this saved run from your history? Statistics and Personal Bests will update automatically.
          </p>

          <div className="rounded-er-md border border-er-border bg-er-surface-alt px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-bold text-er-primary">
                {pendingDeleteRun.title}
              </span>
              <InfoChip tone={resolveRunModeMeta(pendingDeleteRun).tone}>
                {resolveRunModeMeta(pendingDeleteRun).label}
              </InfoChip>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-er-muted">
              <span>{formatRunDate(pendingDeleteRun.dateIso)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-semibold tabular-nums text-er-brand-soft-fg">
                {pendingDeleteRun.distanceKm.toFixed(3)} km
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {formatDuration(pendingDeleteRun.movingDurationSec ?? pendingDeleteRun.durationSec)} ·{' '}
                {formatPace(pendingDeleteRun.avgPaceSecPerKm)} /km
              </span>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
