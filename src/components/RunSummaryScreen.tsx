import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Pencil,
  Satellite,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { PersonalBestKind, RunnerProfile, RunRecord } from '../types/run';
import { formatDuration, formatPace } from '../utils/gpsAccuracyEngine';
import { getPersonalBestLabel } from '../utils/personalBests';
import { calculateRunCalories } from '../utils/profile';
import { formatHalfKmMarkLabel, getRunHalfKmSplits } from '../utils/splits';
import { AppTheme } from '../utils/theme';
import { RouteMap } from './RouteMap';
import { ShareCardModal } from './ShareCardModal';

interface RunSummaryScreenProps {
  run: RunRecord;
  profile: RunnerProfile;
  currentStreak?: number;
  brokenPBs?: PersonalBestKind[];
  theme: AppTheme;
  isSignedIn?: boolean;
  onUpdateTitle: (id: string, title: string) => void;
  onUpdateDistance: (id: string, nextDistanceKm: number) => void;
  onDeleteRun: (id: string) => void;
  onViewHistory: () => void;
}

export function RunSummaryScreen({
  run,
  profile,
  currentStreak = 0,
  brokenPBs = [],
  theme,
  isSignedIn = false,
  onUpdateTitle,
  onUpdateDistance,
  onDeleteRun,
  onViewHistory,
}: RunSummaryScreenProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(run.title);
  const [editingDistance, setEditingDistance] = useState(false);
  const [distanceDraft, setDistanceDraft] = useState(run.distanceKm.toFixed(2));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [splitMode, setSplitMode] = useState<'500m' | '1km'>('500m');
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  useEffect(() => {
    setTitleDraft(run.title);
    setDistanceDraft(run.distanceKm.toFixed(2));
  }, [run.id, run.title, run.distanceKm]);

  const formattedDate = new Date(run.dateIso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const halfKmSplits = getRunHalfKmSplits(run);
  const visibleSplits = splitMode === '500m' ? halfKmSplits : run.splits;

  const maxSplitPace =
    visibleSplits.length > 0
      ? Math.max(...visibleSplits.map((s) => s.paceSecPerKm))
      : null;
  const minSplitPace =
    visibleSplits.length > 0
      ? Math.min(...visibleSplits.map((s) => s.paceSecPerKm))
      : null;

  const displayCalories =
    typeof run.calories === 'number' && run.calories >= 0
      ? run.calories
      : calculateRunCalories(run.distanceKm, run.durationSec, profile);

  const handleSaveTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed) {
      onUpdateTitle(run.id, trimmed);
    } else {
      setTitleDraft(run.title);
    }
    setEditingTitle(false);
  };

  const handleSaveDistance = () => {
    const parsed = parseFloat(distanceDraft);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 500) {
      onUpdateDistance(run.id, Number(parsed.toFixed(3)));
    } else {
      setDistanceDraft(run.distanceKm.toFixed(2));
    }
    setEditingDistance(false);
  };

  const movingSec = run.movingDurationSec ?? run.durationSec;

  return (
    <div className="space-y-6">
      {showShareModal && (
        <ShareCardModal
          run={run}
          calories={displayCalories}
          currentStreak={currentStreak}
          theme={theme}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {/* Header row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <button
            type="button"
            onClick={onViewHistory}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>History</span>
          </button>

          {editingTitle ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                maxLength={80}
                autoFocus
                className="min-w-0 flex-1 rounded-xl border border-emerald-600 bg-white px-3 py-1.5 text-lg font-bold text-slate-900 focus:outline-none sm:max-w-md sm:text-xl dark:border-emerald-500 dark:bg-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={handleSaveTitle}
                className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                aria-label="Save title"
              >
                <Check className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h1 className="min-w-0 truncate font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
                {run.title}
              </h1>
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(run.title);
                  setEditingTitle(true);
                }}
                className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                aria-label="Rename run"
              >
                <Pencil className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{formattedDate}</span>
            <span aria-hidden="true">·</span>
            <span>
              {run.goal && run.goal.mode !== 'free'
                ? `${run.goal.label}${run.goalCompleted ? ' ✓' : ''}`
                : run.targetKm
                ? `Target ${run.targetKm.toFixed(1)} km`
                : 'Free Run'}
            </span>
            {typeof run.pointsAwarded === 'number' && run.pointsAwarded > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  +{run.pointsAwarded} pts verified
                </span>
              </>
            )}
            {isSignedIn && run.syncStatus === 'pending' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                  <Clock className="h-3 w-3" />
                  <span>Pending Sync</span>
                </span>
              </>
            )}
            {isSignedIn && run.syncStatus === 'synced' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Synced</span>
                </span>
              </>
            )}
          </div>

          {brokenPBs.length > 0 && (
            <div className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
              <Award className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
              <span>
                New Personal Best: {brokenPBs.map(getPersonalBestLabel).join(' · ')}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="flex min-h-[42px] items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 whitespace-nowrap dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <Share2 className="h-4 w-4" />
            <span>Share</span>
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex min-h-[42px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-rose-500/40 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
            >
              <Trash2 className="h-4 w-4" />
              <span>Delete</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onDeleteRun(run.id)}
              className="flex min-h-[42px] items-center gap-1.5 rounded-full bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 whitespace-nowrap"
            >
              <span>Confirm Delete</span>
            </button>
          )}
        </div>
      </div>

      {/* Route Map at top */}
      <RouteMap
        route={run.route}
        mode="summary"
        className="h-64 w-full sm:h-80"
      />

      {/* Four crisp stat cards with inline distance adjustment */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19] dark:shadow-[0_10px_28px_-14px_rgba(16,185,129,0.18)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Distance</span>
            {!editingDistance && (
              <button
                type="button"
                onClick={() => {
                  setDistanceDraft(run.distanceKm.toFixed(2));
                  setEditingDistance(true);
                }}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/60"
                aria-label="Edit recorded distance"
              >
                <Pencil className="h-3 w-3" />
                <span>Edit</span>
              </button>
            )}
          </div>

          {editingDistance ? (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  max="500"
                  value={distanceDraft}
                  onChange={(e) => setDistanceDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveDistance();
                    if (e.key === 'Escape') setEditingDistance(false);
                  }}
                  autoFocus
                  aria-label="Edited distance in kilometers"
                  className="min-w-0 flex-1 rounded-lg border border-emerald-600 bg-slate-50 px-2.5 py-1.5 font-mono text-base font-bold tabular-nums text-slate-900 focus:outline-none dark:border-emerald-500 dark:bg-slate-950 dark:text-white"
                />
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">km</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSaveDistance}
                  className="inline-flex min-h-[32px] flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingDistance(false)}
                  className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  aria-label="Cancel distance edit"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold tabular-nums text-emerald-700 sm:text-3xl dark:text-emerald-400">
                  {run.distanceKm.toFixed(3)}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">km</span>
              </div>
              {typeof run.verifiedDistanceKm === 'number' &&
                Math.abs(run.distanceKm - run.verifiedDistanceKm) >= 0.005 && (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Points anchored to {run.verifiedDistanceKm.toFixed(3)} km GPS
                  </p>
                )}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Time</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">
            {formatDuration(movingSec)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Avg Pace</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">
              {formatPace(run.avgPaceSecPerKm)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">/km</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Calories</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">
              {displayCalories}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">kcal</span>
          </div>
        </div>
      </div>

      {/* 500m / 1 km Split Breakdown */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {splitMode === '500m' ? '500m Splits' : '1 km Splits'}
          </h2>
          <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setSplitMode('500m')}
              className={`min-h-[34px] rounded-full px-3.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                splitMode === '500m'
                  ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              500m
            </button>
            <button
              type="button"
              onClick={() => setSplitMode('1km')}
              className={`min-h-[34px] rounded-full px-3.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                splitMode === '1km'
                  ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              1 km
            </button>
          </div>
        </div>

        {visibleSplits.length === 0 ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400">
            Runs over 0.05 km record split breakdown here.
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {visibleSplits.map((split) => {
              const ratio =
                minSplitPace && maxSplitPace && split.paceSecPerKm > 0
                  ? Math.min(100, Math.max(28, (minSplitPace / split.paceSecPerKm) * 100))
                  : 65;

              const splitLabel =
                splitMode === '500m'
                  ? split.isPartial && split.partialDistanceKm
                    ? `#${split.kmIndex} · Final ${formatHalfKmMarkLabel(split)}`
                    : `#${split.kmIndex} · ${formatHalfKmMarkLabel(split)}`
                  : split.isPartial && split.partialDistanceKm
                  ? `Final ${split.partialDistanceKm.toFixed(2)} km`
                  : `Kilometer ${split.kmIndex}`;

              return (
                <div
                  key={`${splitMode}-${split.kmIndex}-${split.isPartial ? 'p' : 'f'}`}
                  className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs">
                      <span className="font-semibold text-slate-800 tabular-nums dark:text-slate-100">
                        {splitLabel}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          split.isPartial ? 'bg-slate-400 dark:bg-slate-600' : 'bg-emerald-600 dark:bg-emerald-500'
                        }`}
                        style={{ width: `${ratio}%` }}
                      />
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatPace(split.paceSecPerKm)}
                      <span className="ml-1 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        /km
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {formatDuration(split.splitDurationSec)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsible GPS Quality & Filter Diagnostics (real recorded stats only) */}
      {run.filterStats && run.filterStats.totalReadings > 0 && (() => {
        const fs = run.filterStats;
        const acceptancePct = Math.min(
          100,
          Math.max(0, Math.round((fs.acceptedPoints / fs.totalReadings) * 100))
        );
        return (
          <div className="rounded-2xl border border-er-border bg-er-surface p-4 shadow-2xs">
            <button
              type="button"
              onClick={() => setShowDiagnostics((prev) => !prev)}
              aria-expanded={showDiagnostics}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-er-brand-soft text-er-brand-soft-fg">
                  <Satellite className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-er-primary">
                    GPS Signal Diagnostics
                  </div>
                  <div className="text-xs text-er-muted tabular-nums">
                    {fs.acceptedPoints} of {fs.totalReadings} fixes accepted ({acceptancePct}%)
                  </div>
                </div>
              </div>
              {showDiagnostics ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-er-muted" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-er-muted" aria-hidden="true" />
              )}
            </button>

            {showDiagnostics && (
              <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-er-divider pt-3 sm:grid-cols-4">
                <div className="rounded-xl border border-er-border bg-er-surface-alt p-3">
                  <div className="text-[11px] font-medium text-er-muted">Accepted Fixes</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums text-er-brand-soft-fg">
                    {fs.acceptedPoints}
                  </div>
                </div>
                <div className="rounded-xl border border-er-border bg-er-surface-alt p-3">
                  <div className="text-[11px] font-medium text-er-muted">Weak Signal Skipped</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums text-er-primary">
                    {fs.rejectedAccuracy}
                  </div>
                </div>
                <div className="rounded-xl border border-er-border bg-er-surface-alt p-3">
                  <div className="text-[11px] font-medium text-er-muted">Drift Filtered</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums text-er-primary">
                    {fs.rejectedMicroJump}
                  </div>
                </div>
                <div className="rounded-xl border border-er-border bg-er-surface-alt p-3">
                  <div className="text-[11px] font-medium text-er-muted">GPS Spikes Blocked</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums text-er-primary">
                    {fs.rejectedSpeedSpike}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
