import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  Clock,
  Flame,
  Gauge,
  Hash,
  Route,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { RunRecord } from '../types/run';
import {
  computePerformanceAnalytics,
  type MonthlyDistanceBucket,
  type PaceTrendPoint,
  type ProgressTimelinePoint,
  type WeeklyDistanceBucket,
} from '../utils/analytics';
import { formatPace } from '../utils/gpsAccuracyEngine';
import type { PersonalBestSummary } from '../utils/personalBests';
import { PersonalBestsSection } from './PersonalBestsSection';
import { Button, Card, EmptyState, SegmentedControl, StatusBadge } from './ui';

interface AnalyticsDashboardProps {
  runs: RunRecord[];
  personalBests: PersonalBestSummary;
  currentStreak?: number;
  todayDateKey?: string;
  onGoToTrack: () => void;
}

type VolumeRange = 'weekly' | 'monthly';

function formatCompactDuration(totalSec: number): string {
  const safeSec = Number.isFinite(totalSec) ? Math.max(0, Math.floor(totalSec)) : 0;
  const hours = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const secs = safeSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

function formatSignedKm(delta: number): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(2)} km`;
}

function formatSignedDuration(deltaSec: number): string {
  const abs = Math.abs(Math.round(deltaSec));
  const sign = deltaSec > 0 ? '+' : deltaSec < 0 ? '-' : '';
  return `${sign}${formatCompactDuration(abs)}`;
}

function formatSignedPace(deltaSec: number): string {
  const abs = Math.abs(Math.round(deltaSec));
  if (abs === 0) return '0s/km';
  // Negative delta = faster pace
  return deltaSec < 0 ? `${abs}s faster` : `${abs}s slower`;
}

function getHeatmapCellClass(intensity: 0 | 1 | 2 | 3 | 4, isFuture: boolean): string {
  if (isFuture) {
    return 'bg-transparent border border-dashed border-er-divider';
  }
  switch (intensity) {
    case 4:
      return 'bg-er-brand border border-er-brand';
    case 3:
      return 'bg-er-brand/75 border border-er-brand/70';
    case 2:
      return 'bg-er-brand/45 border border-er-brand/40';
    case 1:
      return 'bg-er-brand/20 border border-er-brand/25';
    default:
      return 'bg-er-surface-muted border border-er-divider';
  }
}

function PaceTrendChart({ points }: { points: PaceTrendPoint[] }) {
  const width = 560;
  const height = 170;
  const padX = 44;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padX - 16;
  const plotH = height - padTop - padBottom;

  const paces = points.map((p) => p.paceSecPerKm);
  const rawMin = Math.min(...paces);
  const rawMax = Math.max(...paces);
  const spread = Math.max(20, rawMax - rawMin);
  // Invert Y axis so FASTER pace (lower sec/km) sits higher on the chart
  const minVal = rawMin - spread * 0.15;
  const maxVal = rawMax + spread * 0.15;
  const range = Math.max(10, maxVal - minVal);

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1 ? padX + plotW / 2 : padX + (idx / (points.length - 1)) * plotW;
    const y = padTop + ((pt.paceSecPerKm - minVal) / range) * plotH;
    return { x, y, pt };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const firstLabel = points[0]?.label ?? '';
  const midLabel = points.length >= 3 ? points[Math.floor(points.length / 2)]?.label ?? '' : '';
  const lastLabel = points[points.length - 1]?.label ?? '';

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full select-none"
        role="img"
        aria-label="Average pace trend across recent runs, faster paces higher"
      >
        {/* Horizontal guide lines */}
        {[0, 0.5, 1].map((frac) => {
          const y = padTop + frac * plotH;
          const val = Math.round(minVal + frac * range);
          return (
            <g key={frac}>
              <line
                x1={padX}
                x2={width - 16}
                y1={y}
                y2={y}
                className="stroke-er-divider"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <text
                x={padX - 6}
                y={y + 3.5}
                textAnchor="end"
                className="fill-er-muted font-mono text-[10px]"
              >
                {formatPace(val)}
              </text>
            </g>
          );
        })}

        {/* Trend line */}
        {coords.length >= 2 && (
          <path
            d={linePath}
            fill="none"
            className="stroke-er-brand"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Data points */}
        {coords.map(({ x, y, pt }) => (
          <g key={pt.runId}>
            <circle
              cx={x}
              cy={y}
              r="4"
              className="fill-er-surface stroke-er-brand"
              strokeWidth="2"
            >
              <title>
                {`${pt.dateKey}: ${formatPace(pt.paceSecPerKm)} /km · ${pt.distanceKm.toFixed(2)} km`}
              </title>
            </circle>
          </g>
        ))}

        {/* X labels */}
        <text x={padX} y={height - 8} textAnchor="start" className="fill-er-muted text-[10px]">
          {firstLabel}
        </text>
        {midLabel && (
          <text
            x={padX + plotW / 2}
            y={height - 8}
            textAnchor="middle"
            className="fill-er-muted text-[10px]"
          >
            {midLabel}
          </text>
        )}
        <text
          x={width - 16}
          y={height - 8}
          textAnchor="end"
          className="fill-er-muted text-[10px]"
        >
          {lastLabel}
        </text>
      </svg>
    </div>
  );
}

function CumulativeProgressChart({ points }: { points: ProgressTimelinePoint[] }) {
  const width = 560;
  const height = 160;
  const padX = 42;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padX - 16;
  const plotH = height - padTop - padBottom;

  const maxCum = Math.max(1, ...points.map((p) => p.cumulativeDistanceKm));
  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1 ? padX + plotW / 2 : padX + (idx / (points.length - 1)) * plotW;
    const y = padTop + (1 - pt.cumulativeDistanceKm / maxCum) * plotH;
    return { x, y, pt };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length >= 2
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(
          1
        )} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-40 w-full select-none"
        role="img"
        aria-label="Cumulative distance progression across saved runs"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padTop + frac * plotH;
          const val = maxCum * (1 - frac);
          return (
            <g key={frac}>
              <line
                x1={padX}
                x2={width - 16}
                y1={y}
                y2={y}
                className="stroke-er-divider"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <text
                x={padX - 6}
                y={y + 3.5}
                textAnchor="end"
                className="fill-er-muted font-mono text-[10px]"
              >
                {val >= 10 ? val.toFixed(0) : val.toFixed(1)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} className="fill-er-brand/15" />}

        {coords.length >= 2 && (
          <path
            d={linePath}
            fill="none"
            className="stroke-er-brand"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map(({ x, y, pt }) => (
          <circle key={pt.runId} cx={x} cy={y} r="3.5" className="fill-er-brand">
            <title>
              {`${pt.dateKey}: ${pt.cumulativeDistanceKm.toFixed(2)} km cumulative (+${pt.distanceKm.toFixed(2)} km)`}
            </title>
          </circle>
        ))}

        <text x={padX} y={height - 8} textAnchor="start" className="fill-er-muted text-[10px]">
          {points[0]?.label ?? ''}
        </text>
        <text
          x={width - 16}
          y={height - 8}
          textAnchor="end"
          className="fill-er-muted text-[10px]"
        >
          {points[points.length - 1]?.label ?? ''}
        </text>
      </svg>
    </div>
  );
}

function VolumeBarChart({
  buckets,
}: {
  buckets: Array<WeeklyDistanceBucket | MonthlyDistanceBucket>;
}) {
  const maxVal = Math.max(1, ...buckets.map((b) => b.distanceKm));

  return (
    <div className="space-y-2">
      <div className="grid h-40 grid-flow-col auto-cols-fr items-end gap-1.5 pt-5 sm:gap-2.5">
        {buckets.map((bucket) => {
          const isCurrent =
            'isCurrentWeek' in bucket ? bucket.isCurrentWeek : bucket.isCurrentMonth;
          const heightPct =
            bucket.distanceKm > 0
              ? Math.max(8, Math.round((bucket.distanceKm / maxVal) * 100))
              : 0;
          const key = 'weekKey' in bucket ? bucket.weekKey : bucket.monthKey;

          return (
            <div
              key={key}
              className="flex h-full min-w-0 flex-col items-center justify-end gap-1.5"
              title={`${bucket.label}: ${bucket.distanceKm.toFixed(2)} km (${bucket.runsCount} ${
                bucket.runsCount === 1 ? 'run' : 'runs'
              })`}
            >
              <span className="font-mono text-[10px] font-semibold tabular-nums text-er-muted whitespace-nowrap">
                {bucket.distanceKm > 0
                  ? bucket.distanceKm >= 10
                    ? bucket.distanceKm.toFixed(0)
                    : bucket.distanceKm.toFixed(1)
                  : ''}
              </span>
              <div className="flex h-[108px] w-full max-w-[36px] items-end justify-center rounded-t-md bg-er-surface-muted">
                {heightPct > 0 && (
                  <div
                    className={`w-full rounded-t-md transition-all duration-300 ${
                      isCurrent ? 'bg-er-brand' : 'bg-er-brand/55'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                )}
              </div>
              <span
                className={`truncate max-w-full text-[10px] font-medium ${
                  isCurrent ? 'text-er-brand-soft-fg font-semibold' : 'text-er-muted'
                }`}
              >
                {bucket.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AnalyticsDashboard({
  runs,
  personalBests,
  currentStreak = 0,
  todayDateKey,
  onGoToTrack,
}: AnalyticsDashboardProps) {
  const [volumeRange, setVolumeRange] = useState<VolumeRange>('weekly');

  const analytics = useMemo(
    () =>
      computePerformanceAnalytics(runs, personalBests, {
        referenceDateKey: todayDateKey,
        currentStreak,
        longestStreak: personalBests.longestStreakDays,
      }),
    [runs, personalBests, todayDateKey, currentStreak]
  );

  if (analytics.datasetState === 'empty') {
    return (
      <Card padding="md">
        <EmptyState
          icon={<BarChart3 className="h-5 w-5 text-er-brand-soft-fg" />}
          title="No analytics yet"
          description="Record your first run to unlock pace trends, weekly and monthly volume charts, split analysis, and your consistency calendar."
          action={
            <Button variant="primary" size="md" onClick={onGoToTrack}>
              Start Running
            </Button>
          }
        />
      </Card>
    );
  }

  const { totals, paceTrend, weekComparison, splitAnalysis, consistencyCalendar } = analytics;
  const activeVolumeBuckets =
    volumeRange === 'weekly' ? analytics.weeklyDistances : analytics.monthlyDistances;

  const paceTrendBadge = (() => {
    if (paceTrend.direction === 'improving' && paceTrend.deltaSecPerKm !== null) {
      return (
        <StatusBadge tone="success" icon={<TrendingUp className="h-3 w-3" />}>
          {formatSignedPace(paceTrend.deltaSecPerKm)}
        </StatusBadge>
      );
    }
    if (paceTrend.direction === 'slower' && paceTrend.deltaSecPerKm !== null) {
      return (
        <StatusBadge tone="warning" icon={<TrendingDown className="h-3 w-3" />}>
          {formatSignedPace(paceTrend.deltaSecPerKm)}
        </StatusBadge>
      );
    }
    if (paceTrend.direction === 'steady') {
      return <StatusBadge tone="info">Steady</StatusBadge>;
    }
    return <StatusBadge tone="neutral">Need 4+ runs</StatusBadge>;
  })();

  const maxSplitAvg =
    splitAnalysis.byKmIndex.length > 0
      ? Math.max(...splitAnalysis.byKmIndex.map((s) => s.avgDurationSec))
      : 1;
  const minSplitAvg =
    splitAnalysis.byKmIndex.length > 0
      ? Math.min(...splitAnalysis.byKmIndex.map((s) => s.avgDurationSec))
      : 1;

  const totalPacingClassified =
    splitAnalysis.negativeSplitRuns +
    splitAnalysis.positiveSplitRuns +
    splitAnalysis.evenSplitRuns;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Small dataset notice */}
      {analytics.datasetState === 'small' && (
        <div className="rounded-er-md border border-er-info-border bg-er-info-bg px-4 py-3 text-xs leading-relaxed text-er-info-fg">
          Showing stats from your {totals.totalRuns}{' '}
          {totals.totalRuns === 1 ? 'recorded run' : 'recorded runs'}. Log a few more runs to
          unlock stronger pace trend and week-over-week comparisons.
        </div>
      )}

      {/* 4 Core KPI Cards */}
      <section
        aria-label="Analytics key metrics"
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3"
      >
        <Card padding="sm" className="min-w-0 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-er-secondary">
            <span className="truncate">Total Distance</span>
            <Route className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 whitespace-nowrap">
            <span className="font-mono text-2xl leading-none font-bold tabular-nums text-er-brand-soft-fg sm:text-[1.45rem] lg:text-2xl">
              {totals.totalDistanceKm.toFixed(2)}
            </span>
            <span className="text-xs font-semibold text-er-muted">km</span>
          </div>
          {totals.avgDistancePerRunKm !== null && (
            <div className="mt-1 text-[11px] text-er-muted tabular-nums">
              Avg {totals.avgDistancePerRunKm.toFixed(2)} km / run
            </div>
          )}
        </Card>

        <Card padding="sm" className="min-w-0 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-er-secondary">
            <span className="truncate">Total Time</span>
            <Clock className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
          </div>
          <div className="mt-1.5 font-mono text-xl leading-tight font-bold tabular-nums text-er-primary whitespace-nowrap sm:text-2xl">
            {formatCompactDuration(totals.totalDurationSec)}
          </div>
          <div className="mt-1 text-[11px] text-er-muted">Moving duration</div>
        </Card>

        <Card padding="sm" className="min-w-0 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-er-secondary">
            <span className="truncate">Total Runs</span>
            <Hash className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
          </div>
          <div className="er-metric mt-1.5 text-2xl leading-none sm:text-[1.45rem] lg:text-2xl">
            {totals.totalRuns}
          </div>
          <div className="mt-1 text-[11px] text-er-muted tabular-nums">
            Longest {totals.longestRunKm.toFixed(2)} km
          </div>
        </Card>

        <Card padding="sm" className="min-w-0 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-er-secondary">
            <span className="truncate">Avg Pace</span>
            <Gauge className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 whitespace-nowrap">
            <span className="er-metric text-2xl leading-none sm:text-[1.45rem] lg:text-2xl">
              {totals.avgPaceSecPerKm ? formatPace(totals.avgPaceSecPerKm) : '--:--'}
            </span>
            <span className="text-xs font-semibold text-er-muted">/km</span>
          </div>
          <div className="mt-1 text-[11px] text-er-muted">Distance-weighted</div>
        </Card>
      </section>

      {/* Current Week vs Previous Week Comparison */}
      <Card as="section" aria-label="Weekly comparison" padding="md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="er-section-title">This Week vs Last Week</h2>
            <p className="mt-0.5 text-xs text-er-muted">
              Local Monday–Sunday totals from saved runs.
            </p>
          </div>
          {weekComparison.distanceDeltaPct !== null ? (
            <StatusBadge
              tone={
                weekComparison.distanceDeltaKm > 0
                  ? 'success'
                  : weekComparison.distanceDeltaKm < 0
                  ? 'warning'
                  : 'neutral'
              }
            >
              {weekComparison.distanceDeltaPct > 0 ? '+' : ''}
              {weekComparison.distanceDeltaPct}% distance
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">No prior week data</StatusBadge>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
            <div className="text-[11px] font-medium text-er-muted">Distance</div>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-er-primary whitespace-nowrap">
              {weekComparison.currentWeek.distanceKm.toFixed(2)} km
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-er-secondary">
              vs {weekComparison.previousWeek.distanceKm.toFixed(2)} km ({formatSignedKm(weekComparison.distanceDeltaKm)})
            </div>
          </div>

          <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
            <div className="text-[11px] font-medium text-er-muted">Runs</div>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-er-primary">
              {weekComparison.currentWeek.runsCount}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-er-secondary">
              vs {weekComparison.previousWeek.runsCount} (
              {weekComparison.runsDelta > 0 ? '+' : ''}
              {weekComparison.runsDelta})
            </div>
          </div>

          <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
            <div className="text-[11px] font-medium text-er-muted">Moving Time</div>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-er-primary whitespace-nowrap">
              {formatCompactDuration(weekComparison.currentWeek.durationSec)}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-er-secondary">
              {formatSignedDuration(weekComparison.durationDeltaSec)}
            </div>
          </div>

          <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
            <div className="text-[11px] font-medium text-er-muted">Weekly Avg Pace</div>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-er-primary whitespace-nowrap">
              {weekComparison.currentWeek.avgPaceSecPerKm
                ? `${formatPace(weekComparison.currentWeek.avgPaceSecPerKm)} /km`
                : '--'}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-er-secondary">
              {weekComparison.paceDeltaSecPerKm !== null
                ? formatSignedPace(weekComparison.paceDeltaSecPerKm)
                : 'No comparison'}
            </div>
          </div>
        </div>
      </Card>

      {/* Weekly & Monthly Distance Graph */}
      <Card as="section" aria-label="Distance volume chart" padding="md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="er-section-title">
              {volumeRange === 'weekly' ? 'Weekly Distance' : 'Monthly Distance'}
            </h2>
            <p className="mt-0.5 text-xs text-er-muted">
              {volumeRange === 'weekly'
                ? 'Last 8 local weeks (km)'
                : 'Last 6 local months (km)'}
            </p>
          </div>
          <SegmentedControl<VolumeRange>
            ariaLabel="Toggle weekly or monthly distance"
            size="sm"
            value={volumeRange}
            onChange={setVolumeRange}
            options={[
              { value: 'weekly', label: '8 Weeks' },
              { value: 'monthly', label: '6 Months' },
            ]}
          />
        </div>

        <div className="mt-3">
          <VolumeBarChart buckets={activeVolumeBuckets} />
        </div>
      </Card>

      {/* Pace Trend & Cumulative Distance Progress */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card as="section" aria-label="Average pace trend" padding="md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="er-section-title">Pace Trend</h2>
              <p className="mt-0.5 text-xs text-er-muted">
                Recent runs (faster pace plotted higher)
              </p>
            </div>
            {paceTrendBadge}
          </div>

          <div className="mt-3">
            {paceTrend.points.length >= 2 ? (
              <PaceTrendChart points={paceTrend.points} />
            ) : (
              <div className="rounded-er-md border border-er-border bg-er-surface-alt px-4 py-6 text-center text-xs text-er-muted">
                Record at least 2 runs with valid pace data to display your pace trend line.
              </div>
            )}
          </div>
        </Card>

        <Card as="section" aria-label="Cumulative distance progression" padding="md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="er-section-title">Cumulative Progress</h2>
              <p className="mt-0.5 text-xs text-er-muted">
                Lifetime distance growth across saved runs (km)
              </p>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-er-brand-soft-fg">
              {totals.totalDistanceKm.toFixed(2)} km
            </span>
          </div>

          <div className="mt-3">
            {analytics.progressTimeline.length >= 2 ? (
              <CumulativeProgressChart points={analytics.progressTimeline} />
            ) : (
              <div className="rounded-er-md border border-er-border bg-er-surface-alt px-4 py-6 text-center text-xs text-er-muted">
                Record at least 2 runs to plot your cumulative distance progression.
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* 1 km Split Analysis */}
      <Card as="section" aria-label="1 km split analysis" padding="md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-er-brand-soft-fg" aria-hidden="true" />
            <div>
              <h2 className="er-section-title">1 km Split Analysis</h2>
              <p className="text-xs text-er-muted">
                Aggregated from full completed 1 km splits only.
              </p>
            </div>
          </div>
          {splitAnalysis.totalFullSplits > 0 && (
            <span className="font-mono text-xs font-semibold tabular-nums text-er-secondary">
              {splitAnalysis.totalFullSplits} full{' '}
              {splitAnalysis.totalFullSplits === 1 ? 'split' : 'splits'}
            </span>
          )}
        </div>

        {splitAnalysis.totalFullSplits === 0 ? (
          <div className="mt-4 rounded-er-md border border-er-border bg-er-surface-alt px-4 py-5 text-center text-xs text-er-muted">
            Complete a run of at least 1.00 km to unlock full-kilometer split analysis.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
              <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
                <div className="text-[11px] font-medium text-er-muted">Fastest 1 km</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-er-brand-soft-fg whitespace-nowrap">
                  {splitAnalysis.fastestKmSec ? formatPace(splitAnalysis.fastestKmSec) : '--'}
                </div>
              </div>
              <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
                <div className="text-[11px] font-medium text-er-muted">Avg Full km</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-er-primary whitespace-nowrap">
                  {splitAnalysis.avgFullKmPaceSec ? formatPace(splitAnalysis.avgFullKmPaceSec) : '--'}
                </div>
              </div>
              <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
                <div className="text-[11px] font-medium text-er-muted">Pace Spread</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-er-primary whitespace-nowrap">
                  {splitAnalysis.paceSpreadSec !== null ? `${splitAnalysis.paceSpreadSec}s` : '--'}
                </div>
              </div>
              <div className="rounded-er-md border border-er-border bg-er-surface-alt p-3">
                <div className="text-[11px] font-medium text-er-muted">Negative Splits</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-er-primary whitespace-nowrap">
                  {totalPacingClassified > 0
                    ? `${splitAnalysis.negativeSplitRuns} / ${totalPacingClassified}`
                    : '--'}
                </div>
              </div>
            </div>

            {splitAnalysis.byKmIndex.length > 0 && (
              <div className="space-y-2.5 border-t border-er-divider pt-3">
                <div className="text-xs font-semibold text-er-secondary">
                  Average pace by kilometer mark
                </div>
                {splitAnalysis.byKmIndex.map((stat) => {
                  const widthPct =
                    maxSplitAvg > 0
                      ? Math.min(100, Math.max(30, (minSplitAvg / stat.avgDurationSec) * 100))
                      : 60;
                  return (
                    <div key={stat.kmIndex} className="flex items-center gap-3">
                      <span className="w-12 shrink-0 font-mono text-xs font-semibold text-er-secondary">
                        KM {stat.kmIndex}
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-er-surface-muted">
                        <div
                          className="h-full rounded-full bg-er-brand"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                      <span className="w-24 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-er-primary whitespace-nowrap">
                        {formatPace(stat.avgDurationSec)} /km
                      </span>
                      <span className="hidden w-12 shrink-0 text-right text-[11px] text-er-muted tabular-nums sm:inline">
                        n={stat.sampleCount}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Running Consistency Calendar (12 local weeks) */}
      <Card as="section" aria-label="Running consistency calendar" padding="md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-er-brand-soft-fg" aria-hidden="true" />
            <div>
              <h2 className="er-section-title">Running Consistency</h2>
              <p className="text-xs text-er-muted">
                Last 12 local weeks (Mon–Sun)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-er-secondary tabular-nums">
            <span className="inline-flex items-center gap-1 font-semibold">
              <Flame className="h-3.5 w-3.5 text-er-warning-fg" aria-hidden="true" />
              {consistencyCalendar.currentStreakDays}d streak
            </span>
            <span>{consistencyCalendar.activeDaysLast30}d / last 30d</span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto pb-1">
          <div className="inline-flex min-w-full flex-col gap-1.5 sm:min-w-0">
            <div className="grid grid-cols-12 gap-1.5">
              {consistencyCalendar.weeks.map((week, wIdx) => (
                <div key={week[0]?.dateKey ?? wIdx} className="flex flex-col gap-1.5">
                  {week.map((cell) => (
                    <div
                      key={cell.dateKey}
                      title={
                        cell.isFuture
                          ? `${cell.dateKey} (upcoming)`
                          : cell.runsCount > 0
                          ? `${cell.dateKey}: ${cell.distanceKm.toFixed(2)} km (${cell.runsCount} ${
                              cell.runsCount === 1 ? 'run' : 'runs'
                            })`
                          : `${cell.dateKey}: Rest / no run`
                      }
                      className={`h-4 w-4 rounded-[4px] transition-colors sm:h-5 sm:w-5 ${getHeatmapCellClass(
                        cell.intensity,
                        cell.isFuture
                      )} ${cell.isToday ? 'ring-2 ring-er-primary ring-offset-1 ring-offset-er-surface' : ''}`}
                    />
                  ))}
                </div>
              ))}
            </div>

            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-er-muted">
              <span>{consistencyCalendar.activeDaysLast84} active days in 12 weeks</span>
              <div className="flex items-center gap-1">
                <span>Less</span>
                {[0, 1, 2, 3, 4].map((lvl) => (
                  <span
                    key={lvl}
                    className={`inline-block h-2.5 w-2.5 rounded-[2px] ${getHeatmapCellClass(
                      lvl as 0 | 1 | 2 | 3 | 4,
                      false
                    )}`}
                  />
                ))}
                <span>More</span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Reuse existing Personal Bests section */}
      <PersonalBestsSection summary={personalBests} compact />
    </div>
  );
}
