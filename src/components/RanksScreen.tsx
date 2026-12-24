import { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Crown,
  Flame,
  Lock,
  Medal,
  Play,
  RefreshCw,
  ShieldCheck,
  Trophy,
  WifiOff,
} from 'lucide-react';
import {
  GamificationState,
  LeaderboardEntry,
  RankTier,
  RunRecord,
} from '../types/run';
import { isRewardedAdsEnabled } from '../utils/adConfig';
import { fetchWeeklyLeaderboard } from '../utils/cloudSync';
import type { PersonalBestSummary } from '../utils/personalBests';
import { CommunityHubSection } from './CommunityHubSection';
import {
  buildOverallLeaderboard,
  DAILY_RUN_POINTS_CAP,
  getWeekRangeLabel,
  getWeeklyRankGuidance,
  LEADERBOARD_UNLOCK_POINTS,
  LEADERBOARD_UNLOCK_STREAK_DAYS,
  mergeLeaderboardWithBots,
  RANK_TIERS,
  RankTierDefinition,
} from '../utils/gamification';
import {
  Button,
  Card,
  Divider,
  EmptyState,
  InfoChip,
  LoadingState,
  SectionHeader,
  SegmentedControl,
  StatusBadge,
} from './ui';

export type LeaderboardFilter = 'week' | 'overall';

export type RanksViewTab = 'standings' | 'community' | 'athletes';

interface RanksScreenProps {
  gamification: GamificationState;
  user: User | null;
  weeklyDistanceKm?: number;
  totalDistanceKm?: number;
  onGoToTrack: () => void;
  runs?: RunRecord[];
  personalBests?: PersonalBestSummary;
  myUsername?: string | null;
  myDisplayName?: string;
  todayDateKey?: string;
  onOpenPrivacySettings?: () => void;
}

type DivisionName = 'Bronze' | 'Gold' | 'Platinum';

function getDivision(tier: RankTier): DivisionName {
  if (tier.startsWith('Platinum')) return 'Platinum';
  if (tier.startsWith('Gold')) return 'Gold';
  return 'Bronze';
}

function RankIcon({
  tier,
  className = 'h-5 w-5',
}: {
  tier: RankTier;
  className?: string;
}) {
  const division = getDivision(tier);
  if (division === 'Platinum') {
    return (
      <Crown
        className={`${className} text-sky-600 dark:text-sky-400`}
        aria-hidden="true"
      />
    );
  }
  if (division === 'Gold') {
    return (
      <Award
        className={`${className} text-amber-500 dark:text-amber-400`}
        aria-hidden="true"
      />
    );
  }
  return (
    <Medal
      className={`${className} text-amber-700 dark:text-amber-500`}
      aria-hidden="true"
    />
  );
}

function getRankTextColor(tier: RankTier): string {
  const division = getDivision(tier);
  if (division === 'Platinum') return 'text-sky-700 dark:text-sky-300';
  if (division === 'Gold') return 'text-amber-700 dark:text-amber-300';
  return 'text-amber-800 dark:text-amber-400';
}

function getDivisionIconSurface(tier: RankTier): string {
  const division = getDivision(tier);
  if (division === 'Platinum') {
    return 'border-sky-200 bg-sky-50 dark:border-sky-500/30 dark:bg-sky-950/40';
  }
  if (division === 'Gold') {
    return 'border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-950/40';
  }
  return 'border-orange-200 bg-orange-50/80 dark:border-amber-700/40 dark:bg-amber-950/35';
}

function getRankProgressBarColor(tier: RankTier): string {
  const division = getDivision(tier);
  if (division === 'Platinum') return 'bg-sky-600 dark:bg-sky-400';
  if (division === 'Gold') return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-er-brand';
}

function getPositionBadgeClass(position: number): string {
  if (position === 1) {
    return 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/45 dark:bg-amber-950/60 dark:text-amber-300';
  }
  if (position === 2) {
    return 'border-er-border-strong bg-er-surface-muted text-er-primary';
  }
  if (position === 3) {
    return 'border-orange-200 bg-orange-50 text-amber-900 dark:border-amber-700/45 dark:bg-amber-950/40 dark:text-amber-400';
  }
  return 'border-transparent bg-transparent text-er-muted';
}

const DIVISION_GROUPS: Array<{
  division: DivisionName;
  headingColor: string;
  tiers: RankTierDefinition[];
}> = [
  {
    division: 'Bronze',
    headingColor: 'text-amber-800 dark:text-amber-400',
    tiers: RANK_TIERS.filter((t) => t.division === 'Bronze'),
  },
  {
    division: 'Gold',
    headingColor: 'text-amber-700 dark:text-amber-300',
    tiers: RANK_TIERS.filter((t) => t.division === 'Gold'),
  },
  {
    division: 'Platinum',
    headingColor: 'text-sky-700 dark:text-sky-300',
    tiers: RANK_TIERS.filter((t) => t.division === 'Platinum'),
  },
];

export function RanksScreen({
  gamification,
  user,
  weeklyDistanceKm,
  totalDistanceKm,
  onGoToTrack,
  runs = [],
  personalBests,
  myUsername = null,
  myDisplayName = 'Runner',
  todayDateKey = '',
  onOpenPrivacySettings,
}: RanksScreenProps) {
  const [cloudEntries, setCloudEntries] = useState<LeaderboardEntry[] | null>(null);
  const [isLoadingBoard, setIsLoadingBoard] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [boardSource, setBoardSource] = useState<'cloud' | 'local'>('local');
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [ladderExpanded, setLadderExpanded] = useState(false);
  const [activeFilter, setActiveFilter] = useState<LeaderboardFilter>('week');
  const [ranksView, setRanksView] = useState<RanksViewTab>('standings');

  const isOffline =
    typeof navigator !== 'undefined' && navigator.onLine === false;
  const showRewardedAdsInfo =
    isRewardedAdsEnabled() || gamification.todayAdsWatched > 0;

  const weekLabel = getWeekRangeLabel(gamification.currentWeekKey);
  const guidance = getWeeklyRankGuidance(
    gamification.rankTier,
    gamification.weeklyPoints
  );

  const dailyCapPct = Math.min(
    100,
    Math.round((gamification.todayRunPoints / DAILY_RUN_POINTS_CAP) * 100)
  );
  const unlockStreakVal = Math.min(
    LEADERBOARD_UNLOCK_STREAK_DAYS,
    gamification.maxStreak
  );
  const unlockStreakPct = Math.min(
    100,
    Math.round((unlockStreakVal / LEADERBOARD_UNLOCK_STREAK_DAYS) * 100)
  );
  const unlockPointsVal = Math.min(
    LEADERBOARD_UNLOCK_POINTS,
    gamification.totalPoints
  );
  const unlockPointsPct = Math.min(
    100,
    Math.round((unlockPointsVal / LEADERBOARD_UNLOCK_POINTS) * 100)
  );

  const loadLeaderboard = useCallback(async () => {
    if (!gamification.leaderboardUnlocked) return;
    if (!user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      setCloudEntries(null);
      setBoardSource('local');
      setBoardError(null);
      return;
    }

    setIsLoadingBoard(true);
    setBoardError(null);
    try {
      const entries = await fetchWeeklyLeaderboard(
        gamification.currentWeekKey,
        user.uid
      );
      if (entries.length > 0) {
        setCloudEntries(entries);
        setBoardSource('cloud');
      } else {
        setCloudEntries(null);
        setBoardSource('local');
      }
    } catch {
      setCloudEntries(null);
      setBoardSource('local');
      setBoardError('Could not load live cloud standings. Showing local standings instead.');
    } finally {
      setIsLoadingBoard(false);
    }
  }, [gamification.leaderboardUnlocked, gamification.currentWeekKey, user]);

  useEffect(() => {
    void loadLeaderboard();
  }, [
    loadLeaderboard,
    gamification.weeklyPoints,
    gamification.totalPoints,
    gamification.rankTier,
  ]);

  const selfDisplayName =
    user?.displayName && !user.displayName.includes('@')
      ? `${user.displayName.split(/\s+/)[0]} (You)`
      : 'You';

  const selfDistances = useMemo(
    () => ({
      weeklyDistanceKm,
      totalDistanceKm,
    }),
    [weeklyDistanceKm, totalDistanceKm]
  );

  const displayedEntries: LeaderboardEntry[] = useMemo(() => {
    const activeCloud = boardSource === 'cloud' ? cloudEntries : null;
    if (activeFilter === 'overall') {
      return buildOverallLeaderboard(
        gamification,
        selfDisplayName,
        activeCloud,
        selfDistances
      );
    }
    return mergeLeaderboardWithBots(
      gamification,
      selfDisplayName,
      activeCloud,
      selfDistances
    );
  }, [
    activeFilter,
    gamification,
    selfDisplayName,
    boardSource,
    cloudEntries,
    selfDistances,
  ]);

  const selfIndex = displayedEntries.findIndex((e) => e.isSelf);
  const selfEntry = selfIndex >= 0 ? displayedEntries[selfIndex] : null;
  const currentTierIndex = RANK_TIERS.findIndex(
    (t) => t.tier === gamification.rankTier
  );
  const projectedTierIndex = RANK_TIERS.findIndex(
    (t) => t.tier === guidance.projectedEndOfWeekRank
  );
  const projectionPrefix =
    projectedTierIndex > currentTierIndex
      ? 'At current pts: Promote to'
      : projectedTierIndex < currentTierIndex
        ? 'If week ended now:'
        : 'At current pts: Hold';
  const lastWeek = gamification.lastWeekOutcome;
  const lastWeekPrevIdx = lastWeek
    ? RANK_TIERS.findIndex((t) => t.tier === lastWeek.previousRank)
    : -1;
  const lastWeekNextIdx = lastWeek
    ? RANK_TIERS.findIndex((t) => t.tier === lastWeek.nextRank)
    : -1;
  const lastWeekOutcomeLabel =
    lastWeek && lastWeekNextIdx > lastWeekPrevIdx
      ? 'Promoted'
      : lastWeek && lastWeekNextIdx < lastWeekPrevIdx
        ? 'Demoted'
        : 'Held';

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="er-screen-title">Ranks &amp; Leaderboard</h1>
          <p className="mt-1 text-sm text-er-muted">
            Week {weekLabel} · Mon–Sun cycle
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={onGoToTrack}
          className="w-full sm:w-auto"
        >
          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
          <span>Start a Verified Run</span>
        </Button>
      </div>

      <SegmentedControl<RanksViewTab>
        ariaLabel="Ranks and community sections"
        value={ranksView}
        onChange={setRanksView}
        fullWidth
        options={[
          { value: 'standings', label: 'Standings' },
          { value: 'community', label: 'Community' },
          { value: 'athletes', label: 'Athletes' },
        ]}
      />

      {ranksView !== 'standings' && personalBests && (
        <CommunityHubSection
          mode={ranksView}
          runs={runs}
          personalBests={personalBests}
          gamification={gamification}
          currentUid={user?.uid ?? null}
          myUsername={myUsername}
          myDisplayName={myDisplayName}
          todayDateKey={todayDateKey}
          onOpenPrivacySettings={onOpenPrivacySettings}
        />
      )}

      {ranksView === 'standings' && (
        <>
          {/* A. Current Rank Overview */}
          <Card
        as="section"
        aria-label="Current rank, points, and daily streak"
        padding="md"
        className="sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className={`flex h-13 w-13 shrink-0 items-center justify-center rounded-er-lg border ${getDivisionIconSurface(
                gamification.rankTier
              )}`}
            >
              <RankIcon tier={gamification.rankTier} className="h-7 w-7" />
            </div>
            <div className="min-w-0">
              <div className="er-label text-er-muted">
                Current Rank · Tier {currentTierIndex >= 0 ? currentTierIndex + 1 : 1} of {RANK_TIERS.length}
              </div>
              <div
                className={`mt-0.5 font-display text-3xl leading-none font-bold sm:text-4xl ${getRankTextColor(
                  gamification.rankTier
                )}`}
              >
                {gamification.rankTier}
              </div>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setRulesExpanded((v) => !v)}
            aria-expanded={rulesExpanded}
          >
            <span>{rulesExpanded ? 'Hide Rules' : 'Scoring Rules'}</span>
            {rulesExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </Button>
        </div>

        {/* Next Tier / Floor Progress */}
        <div className="mt-5 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="font-semibold text-er-primary">
              {guidance.targetLabel}
            </span>
            <span className="font-mono font-semibold tabular-nums text-er-secondary">
              {gamification.weeklyPoints} / {guidance.targetPoints} pts
            </span>
          </div>

          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-er-surface-muted"
            role="progressbar"
            aria-label="Weekly rank tier progress"
            aria-valuenow={guidance.progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`h-full rounded-full transition-all duration-200 ${getRankProgressBarColor(
                gamification.rankTier
              )}`}
              style={{ width: `${guidance.progressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-er-muted">
            <span>{guidance.statusLine}</span>
            <span className="whitespace-nowrap">
              {projectionPrefix}{' '}
              <strong className={getRankTextColor(guidance.projectedEndOfWeekRank)}>
                {guidance.projectedEndOfWeekRank}
              </strong>
            </span>
          </div>

          {lastWeek && (
            <p className="pt-0.5 text-xs text-er-secondary">
              Last week result ({getWeekRangeLabel(lastWeek.weekKey)}):{' '}
              <span className="font-mono font-semibold tabular-nums text-er-primary">
                {lastWeek.points} pts
              </span>{' '}
              · {lastWeekOutcomeLabel}{' '}
              {lastWeek.previousRank === lastWeek.nextRank ? (
                <strong className={getRankTextColor(lastWeek.nextRank)}>
                  {lastWeek.nextRank}
                </strong>
              ) : (
                <>
                  {lastWeek.previousRank} →{' '}
                  <strong className={getRankTextColor(lastWeek.nextRank)}>
                    {lastWeek.nextRank}
                  </strong>
                </>
              )}
            </p>
          )}
        </div>

        <Divider className="my-5" />

        {/* Points, Weekly Progress & Streak KPIs (2+1 mobile safe at 320px) */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
          <div className="col-span-2 min-w-0 rounded-er-md bg-er-surface-alt p-3.5 sm:col-span-1">
            <div className="er-label text-er-muted">Total Points</div>
            <div className="mt-1 flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="er-metric text-2xl leading-none sm:text-3xl">
                {gamification.totalPoints}
              </span>
              <span className="text-xs font-semibold text-er-muted">pts</span>
            </div>
            <p className="er-caption mt-1.5 truncate">
              Today: {gamification.todayRunPoints}/{DAILY_RUN_POINTS_CAP} run
              {showRewardedAdsInfo ? ` · ${gamification.todayAdsWatched}/3 ads` : ' pts'}
            </p>
            <div
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-er-border"
              role="progressbar"
              aria-label="Daily run points cap"
              aria-valuenow={dailyCapPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-er-brand transition-all duration-200"
                style={{ width: `${dailyCapPct}%` }}
              />
            </div>
          </div>

          <div className="min-w-0 rounded-er-md bg-er-surface-alt p-3.5">
            <div className="er-label text-er-muted">Weekly Points</div>
            <div className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
              <span className="font-mono text-2xl leading-none font-bold tabular-nums text-er-brand-soft-fg sm:text-3xl">
                {gamification.weeklyPoints}
              </span>
              <span className="text-xs font-semibold text-er-muted">pts</span>
            </div>
            <p className="er-caption mt-1.5">Resets Sunday night</p>
          </div>

          <div className="min-w-0 rounded-er-md bg-er-surface-alt p-3.5">
            <div className="er-label text-er-muted">Daily Streak</div>
            <div className="mt-1 flex items-center gap-1.5 whitespace-nowrap">
              <Flame
                className={`h-5 w-5 shrink-0 ${
                  gamification.currentStreak > 0
                    ? 'text-er-warning-fg'
                    : 'text-er-disabled'
                }`}
                aria-hidden="true"
              />
              <span className="er-metric text-2xl leading-none sm:text-3xl">
                {gamification.currentStreak}
              </span>
              <span className="text-xs font-semibold text-er-muted">
                {gamification.currentStreak === 1 ? 'day' : 'days'}
              </span>
            </div>
            <p className="er-caption mt-1.5">
              {gamification.todayQualifiedStreak
                ? 'Today qualified (+5 pts)'
                : '2.0+ km today (+5 pts)'}
            </p>
          </div>
        </div>

        {/* Expandable Scoring & Rewards Rules */}
        {rulesExpanded && (
          <>
            <Divider className="my-4" />
            <div className="flex items-start gap-2.5 text-xs text-er-secondary">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-er-brand-soft-fg"
                aria-hidden="true"
              />
              <div className="space-y-1.5 leading-relaxed">
                <p>
                  <strong className="text-er-primary">Verified Distance:</strong>{' '}
                  10 pts/km (max 50 pts / 5.0 km per day). Manual edits do not add points.
                </p>
                <p>
                  <strong className="text-er-primary">Daily Streak:</strong>{' '}
                  +5 pts once per day for a 2.0+ km verified run. Optional 1 weekly Rest Day Freeze is available on Profile.
                </p>
                {showRewardedAdsInfo && (
                  <p>
                    <strong className="text-er-primary">Rewarded Ads:</strong>{' '}
                    Up to 3 optional ads/day on Profile (+3 pts each, max +9 pts/day).
                  </p>
                )}
                <p>
                  <strong className="text-er-primary">Weekly 9-Tier Cycle:</strong>{' '}
                  Evaluates every Sunday (Mon–Sun). Hit the promotion threshold to advance 1 tier, or stay above the floor to hold rank.
                </p>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* B. Weekly Leaderboard / Overall Standings (prioritized above full ladder on mobile) */}
      <Card as="section" aria-label="Leaderboard" padding="md" className="sm:p-6">
        {!gamification.leaderboardUnlocked ? (
          <div className="space-y-4">
            <SectionHeader
              title="Leaderboard Locked"
              description="Unlock weekly & overall standings by reaching either milestone:"
              icon={<Lock className="h-5 w-5 text-er-muted" />}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 rounded-er-md border border-er-border bg-er-surface-alt p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-er-primary">
                    3-Day Streak (2.0+ km/day)
                  </span>
                  <span className="font-mono font-bold tabular-nums text-er-secondary">
                    {unlockStreakVal} / {LEADERBOARD_UNLOCK_STREAK_DAYS}
                  </span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-er-border"
                  role="progressbar"
                  aria-label="Leaderboard unlock streak progress"
                  aria-valuenow={unlockStreakPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all dark:bg-amber-400"
                    style={{ width: `${unlockStreakPct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5 rounded-er-md border border-er-border bg-er-surface-alt p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-er-primary">
                    Total Points
                  </span>
                  <span className="font-mono font-bold tabular-nums text-er-secondary">
                    {unlockPointsVal} / {LEADERBOARD_UNLOCK_POINTS}
                  </span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-er-border"
                  role="progressbar"
                  aria-label="Leaderboard unlock points progress"
                  aria-valuenow={unlockPointsPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-er-brand transition-all"
                    style={{ width: `${unlockPointsPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Leaderboard Header & Controls */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2.5">
                <Trophy
                  className="mt-0.5 h-5 w-5 shrink-0 text-er-brand-soft-fg"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h2 className="er-section-title">
                    {activeFilter === 'overall'
                      ? 'Overall Standings'
                      : 'Weekly Leaderboard'}
                  </h2>
                  <p className="er-caption mt-0.5">
                    {activeFilter === 'overall'
                      ? 'All-time verified points & cumulative distance'
                      : boardSource === 'cloud'
                        ? `Live cloud standings · ${weekLabel}`
                        : isOffline
                          ? `Offline · Local standings (${weekLabel})`
                          : `Local standings · ${weekLabel}${user ? '' : ' · Sign in on Profile for live rankings'}`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <SegmentedControl<LeaderboardFilter>
                  ariaLabel="Leaderboard filter"
                  size="sm"
                  value={activeFilter}
                  onChange={setActiveFilter}
                  options={[
                    { value: 'week', label: 'This Week' },
                    { value: 'overall', label: 'Overall' },
                  ]}
                />

                {user && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void loadLeaderboard()}
                    disabled={isLoadingBoard}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isLoadingBoard ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Refresh</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Loading / Error / Offline notices */}
            {isLoadingBoard && (
              <div className="rounded-er-md border border-er-border bg-er-surface-alt px-3 py-1">
                <LoadingState compact label="Updating live standings..." />
              </div>
            )}

            {boardError && !isLoadingBoard && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-er-md border border-er-warning-border bg-er-warning-bg px-3.5 py-2.5 text-xs text-er-warning-fg"
                role="alert"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{boardError}</span>
                </span>
                {user && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void loadLeaderboard()}
                    className="border-er-warning-border bg-er-surface text-er-warning-fg"
                  >
                    Retry
                  </Button>
                )}
              </div>
            )}

            {!user && !isOffline && (
              <div className="flex items-center gap-2 rounded-er-md border border-er-border bg-er-surface-alt px-3.5 py-2 text-xs text-er-secondary">
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-er-muted" aria-hidden="true" />
                <span>
                  Viewing local standings. Sign in on the Profile tab to compare live cloud rankings.
                </span>
              </div>
            )}

            {/* Highlighted Current User Standing Strip */}
            {selfEntry && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-er-md border border-er-brand-border bg-er-brand-soft px-3.5 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2 font-semibold text-er-brand-soft-fg">
                  <span className="font-mono text-sm font-bold tabular-nums whitespace-nowrap">
                    #{selfIndex + 1}
                  </span>
                  <span className="truncate">{selfEntry.displayName}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 font-mono font-bold tabular-nums text-er-primary whitespace-nowrap">
                  <span>
                    {(activeFilter === 'overall'
                      ? selfEntry.totalDistanceKm ?? 0
                      : selfEntry.weeklyDistanceKm ?? 0
                    ).toFixed(1)}{' '}
                    km
                  </span>
                  <span aria-hidden="true" className="text-er-border-strong">·</span>
                  <span className="text-er-brand-soft-fg">
                    {activeFilter === 'overall'
                      ? `${selfEntry.totalPoints} pts`
                      : `${selfEntry.weeklyPoints} pts`}
                  </span>
                </div>
              </div>
            )}

            {/* Responsive Leaderboard List (zero horizontal scroll on 320px–430px) */}
            {displayedEntries.length === 0 ? (
              <EmptyState
                icon={<Trophy className="h-5 w-5" />}
                title="No standings available"
                description="Complete a verified run to appear on the leaderboard."
              />
            ) : (
              <div className="overflow-hidden rounded-er-md border border-er-border bg-er-surface">
                {/* Desktop column header */}
                <div
                  className="hidden items-center gap-3 border-b border-er-divider bg-er-surface-alt px-4 py-2 text-[11px] font-semibold text-er-muted md:grid md:grid-cols-[2.75rem_minmax(0,1fr)_7.5rem_4rem_5rem_5rem]"
                  aria-hidden="true"
                >
                  <span className="text-center">#</span>
                  <span>Runner</span>
                  <span>Tier</span>
                  <span className="text-right">Streak</span>
                  <span className="text-right">
                    {activeFilter === 'overall' ? 'Total km' : 'Week km'}
                  </span>
                  <span className="text-right">
                    {activeFilter === 'overall' ? 'Total Pts' : 'Week Pts'}
                  </span>
                </div>

                <div className="divide-y divide-er-divider">
                  {displayedEntries.map((entry, idx) => {
                    const rankPos = idx + 1;
                    const distKm =
                      activeFilter === 'overall'
                        ? entry.totalDistanceKm ??
                          Number((entry.totalPoints / 11).toFixed(1))
                        : entry.weeklyDistanceKm ??
                          Number((entry.weeklyPoints / 11).toFixed(1));
                    const ptsVal =
                      activeFilter === 'overall'
                        ? entry.totalPoints
                        : entry.weeklyPoints;

                    return (
                      <div
                        key={entry.uid}
                        className={`px-3 py-3 transition-colors sm:px-4 ${
                          entry.isSelf
                            ? 'bg-er-brand-soft/75'
                            : 'hover:bg-er-surface-alt/60'
                        }`}
                      >
                        {/* Mobile stacked layout (< md) */}
                        <div className="flex items-center gap-2.5 md:hidden">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-er-sm border font-mono text-xs font-bold tabular-nums ${getPositionBadgeClass(
                              rankPos
                            )}`}
                          >
                            {rankPos}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`truncate text-sm ${
                                  entry.isSelf
                                    ? 'font-bold text-er-primary'
                                    : 'font-semibold text-er-primary'
                                }`}
                              >
                                {entry.displayName}
                              </span>
                              {entry.isSelf && (
                                <InfoChip tone="brand" className="px-1.5 py-0 text-[10px]">
                                  You
                                </InfoChip>
                              )}
                            </div>

                            <div className="er-caption mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${getRankTextColor(
                                  entry.rankTier
                                )}`}
                              >
                                <RankIcon tier={entry.rankTier} className="h-3 w-3" />
                                <span>{entry.rankTier}</span>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {distKm.toFixed(1)} km
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {entry.currentStreak}d
                              </span>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <div className="font-mono text-sm font-bold tabular-nums text-er-primary whitespace-nowrap">
                              {ptsVal}
                            </div>
                            <div className="er-caption">pts</div>
                          </div>
                        </div>

                        {/* Tablet & Desktop grid layout (md+) */}
                        <div className="hidden items-center gap-3 md:grid md:grid-cols-[2.75rem_minmax(0,1fr)_7.5rem_4rem_5rem_5rem]">
                          <div className="flex justify-center">
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-er-sm border font-mono text-xs font-bold tabular-nums ${getPositionBadgeClass(
                                rankPos
                              )}`}
                            >
                              {rankPos}
                            </span>
                          </div>

                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`truncate text-sm ${
                                entry.isSelf
                                  ? 'font-bold text-er-primary'
                                  : 'font-medium text-er-primary'
                              }`}
                            >
                              {entry.displayName}
                            </span>
                            {entry.isSelf && (
                              <InfoChip tone="brand" className="px-1.5 py-0 text-[10px]">
                                You
                              </InfoChip>
                            )}
                          </div>

                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${getRankTextColor(
                              entry.rankTier
                            )}`}
                          >
                            <RankIcon tier={entry.rankTier} className="h-3.5 w-3.5 shrink-0" />
                            <span>{entry.rankTier}</span>
                          </span>

                          <span className="text-right font-mono text-xs tabular-nums text-er-secondary">
                            {entry.currentStreak}d
                          </span>

                          <span className="text-right font-mono text-xs tabular-nums text-er-secondary">
                            {distKm.toFixed(1)}
                          </span>

                          <span className="text-right font-mono text-sm font-bold tabular-nums text-er-primary">
                            {ptsVal}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* C. Compact & Collapsible 9-Tier Rank Progression Ladder */}
      <Card
        as="section"
        aria-label="9-tier weekly rank ladder"
        padding="md"
        className="space-y-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionHeader
            title="Rank Progression Ladder"
            description="Step up 1 tier at week's end when you reach the promotion target, or stay above the floor to hold your tier."
          />
          <Button
            variant="outline"
            size="sm"
            aria-expanded={ladderExpanded}
            aria-controls="full-rank-ladder-panel"
            onClick={() => setLadderExpanded((prev) => !prev)}
            className="w-full sm:w-auto"
          >
            {ladderExpanded ? (
              <>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
                <span>Hide all 9 ranks</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                <span>View all 9 ranks</span>
              </>
            )}
          </Button>
        </div>

        {/* Compact Current → Next Summary */}
        <div className="rounded-er-md border border-er-brand-border bg-er-surface-alt p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-er-md border ${getDivisionIconSurface(
                  gamification.rankTier
                )}`}
              >
                <RankIcon tier={gamification.rankTier} className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="er-caption">Current Rank</div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-base font-bold ${getRankTextColor(gamification.rankTier)}`}>
                    {gamification.rankTier}
                  </span>
                  <StatusBadge tone="brand">
                    Tier {Math.max(1, currentTierIndex + 1)} / {RANK_TIERS.length}
                  </StatusBadge>
                </div>
              </div>
            </div>

            <div className="sm:text-right">
              <div className="er-caption">
                {guidance.nextTier ? 'Next Rank Target' : 'Retention Target'}
              </div>
              <div className="font-mono text-sm font-bold tabular-nums text-er-primary">
                {guidance.nextTier
                  ? `${guidance.nextTier} · ${guidance.targetPoints} pts`
                  : `Hold ${gamification.rankTier} · ${guidance.retainFloor} pts`}
              </div>
              <div className="er-caption tabular-nums">
                {guidance.nextTier
                  ? guidance.pointsToNextTier > 0
                    ? `${guidance.pointsToNextTier} pts remaining`
                    : 'Promotion target reached'
                  : gamification.weeklyPoints >= guidance.retainFloor
                    ? 'Retention floor secured'
                    : `${Math.max(0, guidance.retainFloor - gamification.weeklyPoints)} pts to hold`}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="font-semibold text-er-primary">
                {gamification.weeklyPoints} / {guidance.targetPoints} pts
              </span>
              <span className="text-er-muted">{guidance.progressPct}%</span>
            </div>
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-er-surface-muted"
              role="progressbar"
              aria-valuenow={guidance.progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress toward next rank target"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${getRankProgressBarColor(
                  gamification.rankTier
                )}`}
                style={{ width: `${guidance.progressPct}%` }}
              />
            </div>
            <div className="er-caption">
              Hold floor: <span className="font-mono font-semibold tabular-nums text-er-secondary">{guidance.retainFloor} pts</span>
              {guidance.demotesTo ? ` · Below floor moves to ${guidance.demotesTo}` : ' · Starting tier (no demotion)'}
            </div>
          </div>
        </div>

        {/* Expandable Full 9-Tier Ladder */}
        {ladderExpanded && (
          <div
            id="full-rank-ladder-panel"
            className="grid grid-cols-1 gap-4 pt-1 lg:grid-cols-3"
          >
            {DIVISION_GROUPS.map((group) => (
              <div key={group.division} className="min-w-0 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <RankIcon tier={`${group.division} 1` as RankTier} className="h-4 w-4" />
                  <span className={group.headingColor}>{group.division} Division</span>
                </div>

                <div className="divide-y divide-er-divider overflow-hidden rounded-er-md border border-er-border bg-er-surface-alt">
                  {group.tiers.map((item) => {
                    const tierIdx = RANK_TIERS.findIndex((t) => t.tier === item.tier);
                    const isCurrent = item.tier === gamification.rankTier;
                    const isUnlocked =
                      currentTierIndex >= 0 && tierIdx < currentTierIndex;

                    return (
                      <div
                        key={item.tier}
                        className={`px-3.5 py-2.5 transition-colors ${
                          isCurrent
                            ? 'bg-er-brand-soft'
                            : isUnlocked
                              ? 'bg-er-surface'
                              : 'bg-er-surface-alt opacity-85'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`text-sm font-semibold whitespace-nowrap ${
                                isCurrent
                                  ? 'text-er-brand-soft-fg'
                                  : isUnlocked
                                    ? 'text-er-primary'
                                    : 'text-er-secondary'
                              }`}
                            >
                              {item.tier}
                            </span>
                            {isCurrent ? (
                              <StatusBadge tone="brand">Current</StatusBadge>
                            ) : isUnlocked ? (
                              <StatusBadge
                                tone="success"
                                icon={<Check className="h-3 w-3" />}
                              >
                                Unlocked
                              </StatusBadge>
                            ) : (
                              <Lock
                                className="h-3 w-3 shrink-0 text-er-disabled"
                                aria-label="Locked tier"
                              />
                            )}
                          </div>

                          <span className="font-mono text-xs font-bold tabular-nums text-er-primary whitespace-nowrap">
                            {item.promoteThreshold !== null
                              ? `${item.promoteThreshold}+ pts`
                              : `Hold ${item.retainFloor}+ pts`}
                          </span>
                        </div>

                        <div className="er-caption mt-0.5">
                          {item.promoteThreshold === null
                            ? 'Top tier · No higher tier'
                            : item.retainFloor === 0
                              ? 'Starting tier · No demotion'
                              : `Promote at ${item.promoteThreshold}+ · Hold at ${item.retainFloor}+ pts`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
        </>
      )}
    </div>
  );
}
