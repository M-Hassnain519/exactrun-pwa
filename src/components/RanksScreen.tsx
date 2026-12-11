import { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Award,
  Crown,
  Flame,
  Lock,
  Medal,
  RefreshCw,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import {
  GamificationState,
  LeaderboardEntry,
  RankTier,
} from '../types/run';
import { fetchWeeklyLeaderboard } from '../utils/cloudSync';
import {
  buildFallbackLeaderboard,
  DAILY_RUN_POINTS_CAP,
  getRankDefinition,
  getWeekRangeLabel,
  getWeeklyRankGuidance,
  LEADERBOARD_UNLOCK_POINTS,
  LEADERBOARD_UNLOCK_STREAK_DAYS,
  RANK_TIERS,
  RankTierDefinition,
} from '../utils/gamification';

interface RanksScreenProps {
  gamification: GamificationState;
  user: User | null;
  onGoToTrack: () => void;
}

function getDivision(tier: RankTier): 'Bronze' | 'Gold' | 'Platinum' {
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
    return <Crown className={`${className} text-sky-600 dark:text-sky-400`} />;
  }
  if (division === 'Gold') {
    return <Award className={`${className} text-amber-500 dark:text-amber-400`} />;
  }
  return <Medal className={`${className} text-amber-700 dark:text-amber-500`} />;
}

function getRankTextColor(tier: RankTier): string {
  const division = getDivision(tier);
  if (division === 'Platinum') return 'text-sky-700 dark:text-sky-300';
  if (division === 'Gold') return 'text-amber-600 dark:text-amber-300';
  return 'text-amber-800 dark:text-amber-400';
}

function getRankProgressBarColor(tier: RankTier): string {
  const division = getDivision(tier);
  if (division === 'Platinum') return 'bg-sky-600 dark:bg-sky-400';
  if (division === 'Gold') return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-emerald-600 dark:bg-emerald-500';
}

const DIVISION_GROUPS: Array<{
  division: 'Bronze' | 'Gold' | 'Platinum';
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
    headingColor: 'text-amber-600 dark:text-amber-300',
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
  onGoToTrack,
}: RanksScreenProps) {
  const [cloudEntries, setCloudEntries] = useState<LeaderboardEntry[] | null>(null);
  const [isLoadingBoard, setIsLoadingBoard] = useState(false);
  const [boardSource, setBoardSource] = useState<'cloud' | 'local'>('local');
  const [rulesExpanded, setRulesExpanded] = useState(false);

  const weekLabel = getWeekRangeLabel(gamification.currentWeekKey);
  const currentDef = getRankDefinition(gamification.rankTier);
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
      return;
    }

    setIsLoadingBoard(true);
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
    } finally {
      setIsLoadingBoard(false);
    }
  }, [gamification.leaderboardUnlocked, gamification.currentWeekKey, user]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard, gamification.weeklyPoints, gamification.totalPoints, gamification.rankTier]);

  const selfDisplayName =
    user?.displayName && !user.displayName.includes('@')
      ? `${user.displayName.split(/\s+/)[0]} (You)`
      : 'You';

  const displayedEntries: LeaderboardEntry[] =
    boardSource === 'cloud' && cloudEntries && cloudEntries.length > 0
      ? cloudEntries
      : buildFallbackLeaderboard(gamification, selfDisplayName);

  const currentTierIndex = RANK_TIERS.findIndex(
    (t) => t.tier === gamification.rankTier
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
            Weekly Ranks &amp; Standings
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Cycle {weekLabel} (Mon–Sun) · 10 pts/km verified GPS (50/day cap) · +5 streak bonus · +3/ad (max 3/day)
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToTrack}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap"
        >
          Start a Verified Run
        </button>
      </div>

      {/* Primary Hero Card: Current Tier, Points, Streak & Weekly Progress */}
      <section
        aria-label="Current rank, points, and daily streak"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
              <RankIcon tier={gamification.rankTier} className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Current Weekly Rank (Tier {currentTierIndex + 1} of 9)
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
                <span
                  className={`font-display text-2xl font-bold sm:text-3xl ${getRankTextColor(
                    gamification.rankTier
                  )}`}
                >
                  {gamification.rankTier}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {guidance.nextTier
                    ? `Next: ${guidance.nextTier} (${currentDef.promoteThreshold} pts)`
                    : 'Top division tier'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRulesExpanded((v) => !v)}
            className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {rulesExpanded ? 'Hide Rules' : 'Scoring & Reset Rules'}
          </button>
        </div>

        {/* Next Tier / Floor Progress */}
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              {guidance.targetLabel}
            </span>
            <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
              {gamification.weeklyPoints} / {guidance.targetPoints} weekly pts
            </span>
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all ${getRankProgressBarColor(
                gamification.rankTier
              )}`}
              style={{ width: `${guidance.progressPct}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{guidance.statusLine}</span>
            <span>
              Sunday evaluation:{' '}
              <strong className={getRankTextColor(guidance.projectedEndOfWeekRank)}>
                {guidance.projectedEndOfWeekRank}
              </strong>
            </span>
          </div>
          {gamification.lastWeekOutcome && (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              Previous week ({getWeekRangeLabel(gamification.lastWeekOutcome.weekKey)}):{' '}
              <span className="font-mono font-semibold tabular-nums">
                {gamification.lastWeekOutcome.points} pts
              </span>{' '}
              · {gamification.lastWeekOutcome.previousRank} →{' '}
              <strong className={getRankTextColor(gamification.lastWeekOutcome.nextRank)}>
                {gamification.lastWeekOutcome.nextRank}
              </strong>
            </p>
          )}
        </div>

        {/* 3 KPI Columns */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-3 dark:border-slate-800">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Verified Points
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {gamification.totalPoints}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                pts
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Today: {gamification.todayRunPoints} / {DAILY_RUN_POINTS_CAP} run pts · {gamification.todayAdsWatched}/3 ads (+{gamification.todayAdPoints} pts)
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all dark:bg-emerald-500"
                style={{ width: `${dailyCapPct}%` }}
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Weekly Points (Mon–Sun)
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="font-mono text-3xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {gamification.weeklyPoints}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                pts
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {guidance.nextTier
                ? `${guidance.pointsToNextTier} pts needed for ${guidance.nextTier}`
                : 'Top tier threshold active'}
            </p>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Daily Streak (2.0+ km)
            </div>
            <div className="mt-1 flex items-center gap-2">
              <Flame
                className={`h-5 w-5 shrink-0 ${
                  gamification.currentStreak > 0
                    ? 'text-amber-500 dark:text-amber-400'
                    : 'text-slate-400 dark:text-slate-600'
                }`}
              />
              <span className="font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {gamification.currentStreak}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {gamification.currentStreak === 1 ? 'day' : 'days'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {gamification.todayQualifiedStreak
                ? 'Today qualified (+5 bonus pts earned)'
                : 'Run 2.0+ km today for +5 bonus pts'}
            </p>
          </div>
        </div>

        {rulesExpanded && (
          <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="space-y-1.5">
                <p>
                  <strong>Verified Distance Points:</strong> Earn 10 pts per 1.0 km of verified GPS distance (fractional supported, capped at 50 running pts / 5.0 km per day). Post-run manual distance edits recalculate pace and calories only and never grant extra points.
                </p>
                <p>
                  <strong>Daily Streak Bonus:</strong> Complete 2.0+ km in a verified GPS run on consecutive calendar days for +5 bonus pts once per qualifying day.
                </p>
                <p>
                  <strong>Rewarded Ad Bonus (Optional):</strong> Watch up to 3 user-initiated rewarded ads per calendar day on Profile (+3 pts each, up to +9 pts/day), kept completely separate from your 50 pts/day running cap.
                </p>
                <p>
                  <strong>Weekly 9-Tier Reset (Mon–Sun):</strong> Meet or exceed the next tier threshold to promote 1 tier at week&apos;s end. Stay above your current tier&apos;s minimum floor to hold rank, or step down 1 tier if below floor (never drops below Bronze 1).
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 9-Tier Rank Progression Ladder */}
      <section
        aria-label="9-tier weekly rank ladder"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              9-Tier Progression Ladder
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Promote at week&apos;s end by hitting the next threshold; stay at or above the floor to keep your tier.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
            Bronze 1–3 · Gold 1–3 · Platinum 1–3
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {DIVISION_GROUPS.map((group) => (
            <div
              key={group.division}
              className="space-y-2.5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <RankIcon tier={`${group.division} 1` as RankTier} className="h-4 w-4" />
                <span className={group.headingColor}>{group.division} Division</span>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
                {group.tiers.map((item) => {
                  const isCurrent = item.tier === gamification.rankTier;
                  const tierIdx = RANK_TIERS.findIndex((t) => t.tier === item.tier);
                  const prevTierName =
                    tierIdx > 0 ? RANK_TIERS[tierIdx - 1].tier : null;

                  return (
                    <div
                      key={item.tier}
                      className={`px-3.5 py-3 transition-colors first:rounded-t-xl last:rounded-b-xl ${
                        isCurrent
                          ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm font-semibold ${
                            isCurrent
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {item.tier}
                        </span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                          {isCurrent
                            ? 'Current Tier'
                            : item.promoteThreshold !== null
                            ? `Next: ${item.promoteThreshold}+ pts`
                            : `Floor: ${item.retainFloor}+ pts`}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          {item.retainFloor === 0
                            ? 'No demotion below Bronze 1'
                            : `Keep: ${item.retainFloor}+ pts (else ${prevTierName})`}
                        </span>
                        {item.nextTier && item.promoteThreshold !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Promote ({item.nextTier}): {item.promoteThreshold}+ pts
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Leaderboard Unlock Progress OR Unlocked Weekly Standings */}
      <section
        aria-label="Weekly leaderboard"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        {!gamification.leaderboardUnlocked ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Leaderboard Locked
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Unlock weekly standings permanently by completing either milestone below:
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    3 Consecutive Days (2.0+ km/day)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {unlockStreakVal} / {LEADERBOARD_UNLOCK_STREAK_DAYS} days
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all dark:bg-amber-400"
                    style={{ width: `${unlockStreakPct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Total Points (15 pts)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {unlockPointsVal} / {LEADERBOARD_UNLOCK_POINTS} pts
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all dark:bg-emerald-500"
                    style={{ width: `${unlockPointsPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Trophy className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Weekly Leaderboard
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {boardSource === 'cloud'
                      ? `Live cloud standings · ${weekLabel}`
                      : `Local benchmark standings · ${weekLabel}${user ? '' : ' · Sign in on Profile to sync live rankings'}`}
                  </p>
                </div>
              </div>

              {user && (
                <button
                  type="button"
                  onClick={() => void loadLeaderboard()}
                  disabled={isLoadingBoard}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isLoadingBoard ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh</span>
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 pr-3">Runner</th>
                    <th className="py-2 pr-3">Rank Tier</th>
                    <th className="py-2 pr-3 text-right">Streak</th>
                    <th className="py-2 text-right">Weekly Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {displayedEntries.map((entry, idx) => (
                    <tr
                      key={entry.uid}
                      className={
                        entry.isSelf
                          ? 'bg-emerald-50/70 font-semibold text-slate-900 dark:bg-emerald-950/35 dark:text-white'
                          : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="truncate">{entry.displayName}</span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${getRankTextColor(
                            entry.rankTier
                          )}`}
                        >
                          <RankIcon tier={entry.rankTier} className="h-3.5 w-3.5" />
                          <span>{entry.rankTier}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {entry.currentStreak}d
                      </td>
                      <td className="py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {entry.weeklyPoints}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
