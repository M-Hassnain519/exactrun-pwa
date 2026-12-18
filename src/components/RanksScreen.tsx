import { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Award,
  Check,
  Copy,
  Crown,
  Flame,
  Lock,
  Medal,
  RefreshCw,
  ShieldCheck,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  GamificationState,
  LeaderboardEntry,
  RankTier,
} from '../types/run';
import { isRewardedAdsEnabled } from '../utils/adConfig';
import { fetchWeeklyLeaderboard } from '../utils/cloudSync';
import {
  addFriendToGroup,
  buildFriendsGroupLeaderboard,
  buildOverallLeaderboard,
  createOrJoinFriendsGroup,
  DAILY_RUN_POINTS_CAP,
  FriendsGroupState,
  getWeekRangeLabel,
  getWeeklyRankGuidance,
  LEADERBOARD_UNLOCK_POINTS,
  LEADERBOARD_UNLOCK_STREAK_DAYS,
  loadFriendsGroup,
  mergeLeaderboardWithBots,
  RANK_TIERS,
  RankTierDefinition,
  removeFriendFromGroup,
} from '../utils/gamification';

export type LeaderboardFilter = 'week' | 'friends' | 'overall';

interface RanksScreenProps {
  gamification: GamificationState;
  user: User | null;
  weeklyDistanceKm?: number;
  totalDistanceKm?: number;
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
  weeklyDistanceKm,
  totalDistanceKm,
  onGoToTrack,
}: RanksScreenProps) {
  const [cloudEntries, setCloudEntries] = useState<LeaderboardEntry[] | null>(null);
  const [isLoadingBoard, setIsLoadingBoard] = useState(false);
  const [boardSource, setBoardSource] = useState<'cloud' | 'local'>('local');
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [activeFilter, setActiveFilter] = useState<LeaderboardFilter>('week');
  const [friendsGroup, setFriendsGroup] = useState<FriendsGroupState>(() =>
    loadFriendsGroup()
  );
  const [groupCodeDraft, setGroupCodeDraft] = useState('');
  const [friendNameDraft, setFriendNameDraft] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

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
    if (activeFilter === 'friends') {
      return buildFriendsGroupLeaderboard(
        gamification,
        friendsGroup,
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
    friendsGroup,
    selfDisplayName,
    boardSource,
    cloudEntries,
    selfDistances,
  ]);

  const selfIndex = displayedEntries.findIndex((e) => e.isSelf);
  const selfEntry = selfIndex >= 0 ? displayedEntries[selfIndex] : null;

  const handleJoinGroupCode = () => {
    if (!groupCodeDraft.trim()) return;
    const updated = createOrJoinFriendsGroup(groupCodeDraft);
    setFriendsGroup(updated);
    setGroupCodeDraft('');
  };

  const handleCopyInviteCode = async () => {
    try {
      await navigator.clipboard?.writeText(
        `Join my ExactRun group with invite code: ${friendsGroup.groupCode}`
      );
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleAddFriend = () => {
    if (!friendNameDraft.trim()) return;
    const updated = addFriendToGroup(friendNameDraft);
    setFriendsGroup(updated);
    setFriendNameDraft('');
  };

  const handleRemoveFriend = (uid: string) => {
    setFriendsGroup(removeFriendFromGroup(uid));
  };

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
            Week {weekLabel} · Mon–Sun
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToTrack}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 whitespace-nowrap dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
        >
          Start a Verified Run
        </button>
      </div>

      {/* Primary Hero Card: Current Tier, Points, Streak & Weekly Progress */}
      <section
        aria-label="Current rank, points, and daily streak"
        className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800/90 dark:bg-[#11192B] dark:shadow-[0_10px_28px_-14px_rgba(16,185,129,0.18)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
              <RankIcon tier={gamification.rankTier} className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Current Rank · Tier {currentTierIndex + 1} of 9
              </div>
              <div
                className={`mt-0.5 font-display text-2xl font-bold sm:text-3xl ${getRankTextColor(
                  gamification.rankTier
                )}`}
              >
                {gamification.rankTier}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRulesExpanded((v) => !v)}
            className="min-h-[38px] rounded-full border border-slate-200 bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {rulesExpanded ? 'Hide Rules' : 'Rules'}
          </button>
        </div>

        {/* Next Tier / Floor Progress */}
        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              {guidance.targetLabel}
            </span>
            <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
              {gamification.weeklyPoints} / {guidance.targetPoints} pts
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
              Projected:{' '}
              <strong className={getRankTextColor(guidance.projectedEndOfWeekRank)}>
                {guidance.projectedEndOfWeekRank}
              </strong>
            </span>
          </div>
          {gamification.lastWeekOutcome && (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              Last week ({getWeekRangeLabel(gamification.lastWeekOutcome.weekKey)}):{' '}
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
              Total Points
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
              Today: {gamification.todayRunPoints}/{DAILY_RUN_POINTS_CAP} run
              {showRewardedAdsInfo ? ` · ${gamification.todayAdsWatched}/3 ads` : ' pts'}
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
              Weekly Points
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
              Resets every Sunday night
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
                ? 'Today qualified (+5 pts)'
                : '2.0+ km today for +5 pts'}
            </p>
          </div>
        </div>

        {rulesExpanded && (
          <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="space-y-1.5">
                <p>
                  <strong>Verified Distance:</strong> 10 pts/km (max 50 pts / 5.0 km per day). Manual edits do not add points.
                </p>
                <p>
                  <strong>Daily Streak:</strong> +5 pts once per day for a 2.0+ km verified run. Optional 1 weekly Rest Day Freeze is available on Profile.
                </p>
                {showRewardedAdsInfo && (
                  <p>
                    <strong>Rewarded Ads:</strong> Up to 3 optional ads/day on Profile (+3 pts each, max +9 pts/day).
                  </p>
                )}
                <p>
                  <strong>Weekly 9-Tier Cycle:</strong> Evaluates every Sunday (Mon–Sun). Hit the promotion threshold to advance 1 tier, or stay above the floor to hold rank.
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 9-Tier Rank Progression Ladder */}
      <section
        aria-label="9-tier weekly rank ladder"
        className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800/90 dark:bg-[#11192B]"
      >
        <div className="border-b border-slate-100 pb-3.5 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Rank Progression Ladder
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Step up 1 tier at week&apos;s end when you reach the promotion target, or stay above the floor to hold your tier.
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {DIVISION_GROUPS.map((group) => (
            <div key={group.division} className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <RankIcon tier={`${group.division} 1` as RankTier} className="h-4 w-4" />
                <span className={group.headingColor}>{group.division}</span>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
                {group.tiers.map((item) => {
                  const isCurrent = item.tier === gamification.rankTier;

                  return (
                    <div
                      key={item.tier}
                      className={`px-3.5 py-2.5 transition-colors first:rounded-t-xl last:rounded-b-xl ${
                        isCurrent ? 'bg-emerald-50/90 dark:bg-emerald-950/40' : ''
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
                          {isCurrent && (
                            <span className="ml-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              · Current
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                          {item.promoteThreshold !== null
                            ? `Promote: ${item.promoteThreshold}+`
                            : `Hold: ${item.retainFloor}+`}
                        </span>
                      </div>

                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {item.promoteThreshold === null
                          ? 'Top division tier'
                          : item.retainFloor === 0
                          ? 'Starting tier · No demotion'
                          : `Keep tier: ${item.retainFloor}+ pts`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Leaderboard Unlock Progress OR Unlocked Standings */}
      <section
        aria-label="Leaderboard"
        className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800/90 dark:bg-[#11192B]"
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
                  Unlock weekly, group &amp; overall standings with either milestone:
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    3-Day Streak (2.0+ km/day)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {unlockStreakVal} / {LEADERBOARD_UNLOCK_STREAK_DAYS}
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
                    Total Points
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {unlockPointsVal} / {LEADERBOARD_UNLOCK_POINTS}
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
                    {activeFilter === 'overall'
                      ? 'Overall Standings'
                      : activeFilter === 'friends'
                      ? `${friendsGroup.groupName} · Group`
                      : 'Weekly Leaderboard'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeFilter === 'overall'
                      ? 'All-time verified points & cumulative distance'
                      : activeFilter === 'friends'
                      ? `Invite Code: ${friendsGroup.groupCode} · ${weekLabel}`
                      : boardSource === 'cloud'
                      ? `Live standings · ${weekLabel}`
                      : `Local standings · ${weekLabel}${user ? '' : ' · Sign in on Profile for live rankings'}`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Filter Pills: This Week (default) | Friends / Group | Overall */}
                <div
                  className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
                  role="tablist"
                  aria-label="Leaderboard filter"
                >
                  {(
                    [
                      { id: 'week', label: 'This Week' },
                      { id: 'friends', label: 'Friends / Group' },
                      { id: 'overall', label: 'Overall' },
                    ] as Array<{ id: LeaderboardFilter; label: string }>
                  ).map((tab) => {
                    const selected = activeFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveFilter(tab.id)}
                        className={`min-h-[32px] rounded-full px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {user && (
                  <button
                    type="button"
                    onClick={() => void loadLeaderboard()}
                    disabled={isLoadingBoard}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isLoadingBoard ? 'animate-spin' : ''}`}
                    />
                    <span>Refresh</span>
                  </button>
                )}
              </div>
            </div>

            {/* Highlighted User Standing Strip */}
            {selfEntry && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-3.5 py-2.5 text-xs dark:border-emerald-500/30 dark:bg-emerald-950/35">
                <div className="flex items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-200">
                  <span className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    #{selfIndex + 1}
                  </span>
                  <span>Your Position ({selfEntry.displayName})</span>
                </div>
                <div className="flex items-center gap-3 font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  <span>
                    {(activeFilter === 'overall'
                      ? selfEntry.totalDistanceKm ?? 0
                      : selfEntry.weeklyDistanceKm ?? 0
                    ).toFixed(1)}{' '}
                    km
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {activeFilter === 'overall'
                      ? `${selfEntry.totalPoints} pts`
                      : `${selfEntry.weeklyPoints} pts`}
                  </span>
                </div>
              </div>
            )}

            {/* Lightweight Friends / Group Invite Code & Member Controls */}
            {activeFilter === 'friends' && (
              <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      Group Code:
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {friendsGroup.groupCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyInviteCode()}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Copied Invite</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy Invite</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={groupCodeDraft}
                      onChange={(e) => setGroupCodeDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleJoinGroupCode();
                      }}
                      placeholder="Enter group code (e.g. ER-5K)"
                      maxLength={14}
                      aria-label="Join or create group invite code"
                      className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleJoinGroupCode}
                      className="min-h-[36px] shrink-0 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-500 dark:text-slate-950"
                    >
                      Join / Set
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={friendNameDraft}
                      onChange={(e) => setFriendNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddFriend();
                      }}
                      placeholder="Add friend name"
                      maxLength={24}
                      aria-label="Add friend to group"
                      className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddFriend}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="overflow-x-auto" data-no-swipe="true">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 pr-3">Runner</th>
                    <th className="py-2 pr-3">Tier</th>
                    <th className="py-2 pr-3 text-right">Streak</th>
                    <th className="py-2 pr-3 text-right">
                      {activeFilter === 'overall' ? 'Total km' : 'Week km'}
                    </th>
                    <th className="py-2 text-right">
                      {activeFilter === 'overall' ? 'Total Pts' : 'Weekly Pts'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {displayedEntries.map((entry, idx) => {
                    const isCustomFriend = entry.uid.startsWith('friend_');
                    const distKm =
                      activeFilter === 'overall'
                        ? entry.totalDistanceKm ?? Number((entry.totalPoints / 11).toFixed(1))
                        : entry.weeklyDistanceKm ?? Number((entry.weeklyPoints / 11).toFixed(1));
                    const ptsVal =
                      activeFilter === 'overall' ? entry.totalPoints : entry.weeklyPoints;

                    return (
                      <tr
                        key={entry.uid}
                        className={
                          entry.isSelf
                            ? 'bg-emerald-50/80 font-semibold text-slate-900 dark:bg-emerald-950/40 dark:text-white'
                            : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate">{entry.displayName}</span>
                            {isCustomFriend && activeFilter === 'friends' && (
                              <button
                                type="button"
                                onClick={() => handleRemoveFriend(entry.uid)}
                                aria-label={`Remove ${entry.displayName}`}
                                className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-rose-600 dark:hover:bg-slate-800"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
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
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {distKm.toFixed(1)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          {ptsVal}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

