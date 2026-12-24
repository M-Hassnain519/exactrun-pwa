import type {
  AchievementBadge,
  AthletePrivacySettings,
  PersonalMilestoneItem,
  PublicAthleteProfile,
  PublicAthleteStats,
  WeeklyChallengeProgress,
} from '../types/community';
import type { GamificationState, RunRecord } from '../types/run';
import { computePerformanceAnalytics } from './analytics';
import { getLocalDateKey, getMondayWeekKey } from './gamification';
import type { PersonalBestSummary } from './personalBests';

export const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'exactrun',
  'support',
  'system',
  'moderator',
  'staff',
  'root',
  'help',
  'official',
  'null',
  'undefined',
  'guest',
  'me',
  'profile',
  'community',
  'leaderboard',
]);

export const DEFAULT_ATHLETE_PRIVACY: AthletePrivacySettings = {
  username: null,
  displayName: 'Runner',
  bio: '',
  isPublic: false, // STRICT: Private by default
  showDistance: true,
  showRuns: true,
  showPBs: true,
  showSummaries: true,
  showAchievements: true,
  optInLeaderboard: false, // STRICT: Opt-in only
};

const PRIVACY_KEY_PREFIX = 'exactrun_athlete_privacy_v1_';

function getScopeKey(uid: string | null | undefined): string {
  return typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid) ? uid : 'guest';
}

export function normalizeUsername(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '');
}

export function validateUsername(
  raw: string
): { valid: true; normalized: string } | { valid: false; error: string } {
  const trimmed = (raw || '').trim().replace(/^@+/, '').toLowerCase();
  if (!trimmed) {
    return { valid: false, error: 'Enter a username (3–20 lowercase letters, numbers, or _).' };
  }
  if (trimmed.length < 3 || trimmed.length > 20) {
    return { valid: false, error: 'Username must be between 3 and 20 characters.' };
  }
  if (!USERNAME_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Use only lowercase letters, numbers, and underscores (no spaces or symbols).',
    };
  }
  if (RESERVED_USERNAMES.has(trimmed)) {
    return { valid: false, error: 'This username is reserved. Please pick another.' };
  }
  return { valid: true, normalized: trimmed };
}

export function buildFollowEdgeId(followerUsername: string, targetUsername: string): string {
  return `${normalizeUsername(followerUsername)}__${normalizeUsername(targetUsername)}`;
}

export function sanitizeDisplayName(raw: string, fallback = 'Runner'): string {
  const trimmed = (raw || '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!trimmed || trimmed.includes('@')) return fallback;
  const clean = trimmed
    .replace(/[^\p{L}\p{N}\s._-]/gu, '')
    .trim()
    .slice(0, 40);
  if (!clean) return fallback;
  return clean;
}

export function sanitizeBio(raw: string): string {
  return (raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

export function loadLocalAthletePrivacy(
  uid: string | null | undefined,
  fallbackDisplayName = 'Runner'
): AthletePrivacySettings {
  const scope = getScopeKey(uid);
  const safeName = sanitizeDisplayName(fallbackDisplayName, 'Runner');
  try {
    const raw = localStorage.getItem(`${PRIVACY_KEY_PREFIX}${scope}`);
    if (!raw) {
      return { ...DEFAULT_ATHLETE_PRIVACY, displayName: safeName };
    }
    const parsed = JSON.parse(raw) as Partial<AthletePrivacySettings>;
    const normalizedUser =
      typeof parsed.username === 'string' && USERNAME_REGEX.test(parsed.username)
        ? parsed.username
        : null;
    return {
      username: normalizedUser,
      displayName: sanitizeDisplayName(parsed.displayName || safeName, safeName),
      bio: sanitizeBio(parsed.bio || ''),
      isPublic: Boolean(parsed.isPublic),
      showDistance: parsed.showDistance !== false,
      showRuns: parsed.showRuns !== false,
      showPBs: parsed.showPBs !== false,
      showSummaries: parsed.showSummaries !== false,
      showAchievements: parsed.showAchievements !== false,
      optInLeaderboard: Boolean(parsed.optInLeaderboard),
      updatedAtIso:
        typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : undefined,
    };
  } catch {
    return { ...DEFAULT_ATHLETE_PRIVACY, displayName: safeName };
  }
}

export function saveLocalAthletePrivacy(
  uid: string | null | undefined,
  settings: AthletePrivacySettings
): AthletePrivacySettings {
  const scope = getScopeKey(uid);
  const clean: AthletePrivacySettings = {
    ...settings,
    username:
      typeof settings.username === 'string' && USERNAME_REGEX.test(settings.username)
        ? settings.username
        : null,
    displayName: sanitizeDisplayName(settings.displayName, 'Runner'),
    bio: sanitizeBio(settings.bio),
    isPublic: Boolean(settings.isPublic),
    showDistance: Boolean(settings.showDistance),
    showRuns: Boolean(settings.showRuns),
    showPBs: Boolean(settings.showPBs),
    showSummaries: Boolean(settings.showSummaries),
    showAchievements: Boolean(settings.showAchievements),
    optInLeaderboard: Boolean(settings.optInLeaderboard),
    updatedAtIso: settings.updatedAtIso || new Date().toISOString(),
  };
  try {
    localStorage.setItem(`${PRIVACY_KEY_PREFIX}${scope}`, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function computeAchievementBadges(
  runs: RunRecord[],
  personalBests: PersonalBestSummary,
  gamification: GamificationState
): AchievementBadge[] {
  const totalDistanceKm = runs.reduce(
    (sum, r) => sum + (Number.isFinite(r.distanceKm) && r.distanceKm > 0 ? r.distanceKm : 0),
    0
  );
  const totalRuns = runs.length;
  const maxStreak = Math.max(gamification.maxStreak || 0, gamification.currentStreak || 0);
  const longestRunKm = personalBests.longestRunKm ?? 0;
  const has5kRun = longestRunKm >= 4.99 || personalBests.best5kmSec !== null;
  const hasFast1k = personalBests.best1kmSec !== null && personalBests.best1kmSec <= 300; // 5:00/km

  const makePct = (cur: number, target: number) =>
    Math.min(100, Math.max(0, Math.round((cur / Math.max(0.01, target)) * 100)));

  return [
    {
      id: 'first_run',
      title: 'First Step',
      description: 'Complete and save your first verified ExactRun session.',
      category: 'milestone',
      thresholdLabel: '1 run',
      unlocked: totalRuns >= 1,
      currentLabel: `${totalRuns} / 1 run`,
      progressPct: makePct(totalRuns, 1),
    },
    {
      id: 'dist_10km',
      title: '10 km Club',
      description: 'Log 10 cumulative kilometers of recorded running.',
      category: 'distance',
      thresholdLabel: '10 km total',
      unlocked: totalDistanceKm >= 10,
      currentLabel: `${totalDistanceKm.toFixed(1)} / 10 km`,
      progressPct: makePct(totalDistanceKm, 10),
    },
    {
      id: 'dist_25km',
      title: 'Quarter Century',
      description: 'Reach 25 cumulative kilometers across saved runs.',
      category: 'distance',
      thresholdLabel: '25 km total',
      unlocked: totalDistanceKm >= 25,
      currentLabel: `${totalDistanceKm.toFixed(1)} / 25 km`,
      progressPct: makePct(totalDistanceKm, 25),
    },
    {
      id: 'dist_50km',
      title: '50 km Strider',
      description: 'Build strong consistency to hit 50 total kilometers.',
      category: 'distance',
      thresholdLabel: '50 km total',
      unlocked: totalDistanceKm >= 50,
      currentLabel: `${totalDistanceKm.toFixed(1)} / 50 km`,
      progressPct: makePct(totalDistanceKm, 50),
    },
    {
      id: 'dist_100km',
      title: 'Century Runner',
      description: 'Cross 100 lifetime kilometers tracked with ExactRun.',
      category: 'distance',
      thresholdLabel: '100 km total',
      unlocked: totalDistanceKm >= 100,
      currentLabel: `${totalDistanceKm.toFixed(1)} / 100 km`,
      progressPct: makePct(totalDistanceKm, 100),
    },
    {
      id: 'dist_250km',
      title: 'Road Captain',
      description: 'Accumulate 250 lifetime kilometers of recorded training.',
      category: 'distance',
      thresholdLabel: '250 km total',
      unlocked: totalDistanceKm >= 250,
      currentLabel: `${totalDistanceKm.toFixed(1)} / 250 km`,
      progressPct: makePct(totalDistanceKm, 250),
    },
    {
      id: 'streak_3d',
      title: '3-Day Spark',
      description: 'Run 2.0+ km for 3 consecutive days.',
      category: 'consistency',
      thresholdLabel: '3-day streak',
      unlocked: maxStreak >= 3,
      currentLabel: `${Math.min(maxStreak, 3)} / 3 days`,
      progressPct: makePct(maxStreak, 3),
    },
    {
      id: 'streak_7d',
      title: 'Full Week Flow',
      description: 'Hold a 7-day running streak (2.0+ km/day).',
      category: 'consistency',
      thresholdLabel: '7-day streak',
      unlocked: maxStreak >= 7,
      currentLabel: `${Math.min(maxStreak, 7)} / 7 days`,
      progressPct: makePct(maxStreak, 7),
    },
    {
      id: 'single_5k',
      title: '5K Finisher',
      description: 'Complete a single run of 5.0 km or longer.',
      category: 'milestone',
      thresholdLabel: '5 km run',
      unlocked: has5kRun,
      currentLabel: `${Math.min(longestRunKm, 5).toFixed(1)} / 5.0 km`,
      progressPct: makePct(longestRunKm, 5),
    },
    {
      id: 'sub5_km',
      title: 'Sub-5:00 km',
      description: 'Record a verified 1 km split or run at 5:00 /km or faster.',
      category: 'speed',
      thresholdLabel: '≤ 5:00 /km',
      unlocked: hasFast1k,
      currentLabel: personalBests.best1kmSec
        ? `Best ${Math.floor(personalBests.best1kmSec / 60)}:${String(
            Math.round(personalBests.best1kmSec % 60)
          ).padStart(2, '0')} /km`
        : 'No 1 km yet',
      progressPct: hasFast1k ? 100 : personalBests.best1kmSec ? Math.min(95, Math.round((300 / personalBests.best1kmSec) * 100)) : 0,
    },
  ];
}

export function computeWeeklyChallenges(
  runs: RunRecord[],
  referenceDateKey?: string
): WeeklyChallengeProgress[] {
  const safeToday =
    referenceDateKey && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateKey)
      ? referenceDateKey
      : getLocalDateKey();
  const currentWeekKey = getMondayWeekKey(safeToday);

  let weeklyDistKm = 0;
  let weeklyRunsCount = 0;
  let runs2kmPlus = 0;
  const activeDayKeys = new Set<string>();

  for (const run of runs) {
    if (!run.dateIso) continue;
    const parsed = new Date(run.dateIso);
    if (Number.isNaN(parsed.getTime())) continue;
    const dayKey = getLocalDateKey(parsed);
    if (getMondayWeekKey(dayKey) !== currentWeekKey) continue;

    const dist = Number.isFinite(run.distanceKm) && run.distanceKm > 0 ? run.distanceKm : 0;
    weeklyDistKm += dist;
    weeklyRunsCount += 1;
    activeDayKeys.add(dayKey);
    if (dist >= 2.0) runs2kmPlus += 1;
  }

  const pct = (cur: number, target: number) =>
    Math.min(100, Math.max(0, Math.round((cur / Math.max(0.01, target)) * 100)));

  return [
    {
      id: `wk_10k_${currentWeekKey}`,
      title: 'Weekly 10 km Builder',
      description: 'Accumulate 10.0 km of recorded running this Monday–Sunday week.',
      metric: 'distance_km',
      target: 10,
      current: Number(weeklyDistKm.toFixed(2)),
      unit: 'km',
      progressPct: pct(weeklyDistKm, 10),
      completed: weeklyDistKm >= 10,
    },
    {
      id: `wk_3runs_${currentWeekKey}`,
      title: 'Consistency Trio',
      description: 'Finish 3 separate running sessions before Sunday night.',
      metric: 'runs_count',
      target: 3,
      current: weeklyRunsCount,
      unit: 'runs',
      progressPct: pct(weeklyRunsCount, 3),
      completed: weeklyRunsCount >= 3,
    },
    {
      id: `wk_3days_${currentWeekKey}`,
      title: '3 Active Days',
      description: 'Get out and move on 3 different calendar days this week.',
      metric: 'active_days',
      target: 3,
      current: activeDayKeys.size,
      unit: 'days',
      progressPct: pct(activeDayKeys.size, 3),
      completed: activeDayKeys.size >= 3,
    },
    {
      id: `wk_2k2_${currentWeekKey}`,
      title: 'Double 2 km Check',
      description: 'Log two sessions of at least 2.0 km this week.',
      metric: 'runs_2km_plus',
      target: 2,
      current: runs2kmPlus,
      unit: 'runs',
      progressPct: pct(runs2kmPlus, 2),
      completed: runs2kmPlus >= 2,
    },
  ];
}

export function computePersonalMilestones(
  runs: RunRecord[],
  personalBests: PersonalBestSummary,
  gamification: GamificationState
): PersonalMilestoneItem[] {
  const totalDist = runs.reduce(
    (sum, r) => sum + (Number.isFinite(r.distanceKm) && r.distanceKm > 0 ? r.distanceKm : 0),
    0
  );
  const longest = personalBests.longestRunKm ?? 0;

  return [
    {
      id: 'ms_total_runs',
      label: 'Lifetime Sessions',
      valueLabel: `${runs.length}`,
      detail: runs.length > 0 ? 'Real saved runs in ExactRun' : 'Complete your first run',
      achieved: runs.length > 0,
    },
    {
      id: 'ms_total_km',
      label: 'Lifetime Distance',
      valueLabel: `${totalDist.toFixed(1)} km`,
      detail: 'GPS-tracked cumulative total',
      achieved: totalDist >= 1,
    },
    {
      id: 'ms_longest_run',
      label: 'Longest Run',
      valueLabel: longest > 0 ? `${longest.toFixed(2)} km` : '--',
      detail: longest > 0 ? 'Personal distance high' : 'No run recorded yet',
      achieved: longest > 0,
    },
    {
      id: 'ms_best_streak',
      label: 'Longest Streak',
      valueLabel: `${gamification.maxStreak}d`,
      detail: 'Consecutive days with 2.0+ km',
      achieved: gamification.maxStreak >= 2,
    },
  ];
}

/**
 * Strictly projects only aggregate statistics explicitly permitted by the user's
 * privacy flags. Never includes email, phone, account UID, GPS coords, or routes.
 */
export function buildPublicProfileStats(
  privacy: AthletePrivacySettings,
  runs: RunRecord[],
  personalBests: PersonalBestSummary,
  gamification: GamificationState,
  referenceDateKey?: string
): PublicAthleteStats {
  if (!privacy.isPublic) {
    return {};
  }

  const analytics = computePerformanceAnalytics(runs, personalBests, {
    referenceDateKey: referenceDateKey || getLocalDateKey(),
    currentStreak: gamification.currentStreak,
    longestStreak: gamification.maxStreak,
  });

  const stats: PublicAthleteStats = {};

  if (privacy.showDistance) {
    stats.totalDistanceKm = Number(analytics.totals.totalDistanceKm.toFixed(2));
    stats.longestRunKm =
      analytics.totals.longestRunKm > 0
        ? Number(analytics.totals.longestRunKm.toFixed(2))
        : null;
  }

  if (privacy.showRuns) {
    stats.totalRuns = analytics.totals.totalRuns;
    stats.currentStreakDays = Math.max(0, Math.round(gamification.currentStreak));
  }

  if (privacy.showPBs) {
    stats.best1kmSec = personalBests.best1kmSec;
    stats.best2kmSec = personalBests.best2kmSec;
    stats.best5kmSec = personalBests.best5kmSec;
  }

  if (privacy.showSummaries) {
    const currentMonth = analytics.monthlyDistances[analytics.monthlyDistances.length - 1];
    stats.weeklyDistanceKm = analytics.weekComparison.currentWeek.distanceKm;
    stats.weeklyRunsCount = analytics.weekComparison.currentWeek.runsCount;
    stats.monthlyDistanceKm = currentMonth?.distanceKm ?? 0;
    stats.monthlyRunsCount = currentMonth?.runsCount ?? 0;
  }

  if (privacy.showAchievements) {
    stats.rankTier = gamification.rankTier;
    stats.unlockedBadgeIds = computeAchievementBadges(runs, personalBests, gamification)
      .filter((b) => b.unlocked)
      .map((b) => b.id)
      .slice(0, 20);
  }

  return stats;
}

/**
 * Masks any fields hidden by privacy settings even if a stale cloud document contained them.
 */
export function applyPrivacyDisplayFilter(profile: PublicAthleteProfile): PublicAthleteProfile {
  const safeStats: PublicAthleteStats = {};
  if (profile.isPublic) {
    if (profile.showDistance) {
      safeStats.totalDistanceKm = profile.stats.totalDistanceKm;
      safeStats.longestRunKm = profile.stats.longestRunKm;
    }
    if (profile.showRuns) {
      safeStats.totalRuns = profile.stats.totalRuns;
      safeStats.currentStreakDays = profile.stats.currentStreakDays;
    }
    if (profile.showPBs) {
      safeStats.best1kmSec = profile.stats.best1kmSec;
      safeStats.best2kmSec = profile.stats.best2kmSec;
      safeStats.best5kmSec = profile.stats.best5kmSec;
    }
    if (profile.showSummaries) {
      safeStats.weeklyDistanceKm = profile.stats.weeklyDistanceKm;
      safeStats.weeklyRunsCount = profile.stats.weeklyRunsCount;
      safeStats.monthlyDistanceKm = profile.stats.monthlyDistanceKm;
      safeStats.monthlyRunsCount = profile.stats.monthlyRunsCount;
    }
    if (profile.showAchievements) {
      safeStats.rankTier = profile.stats.rankTier;
      safeStats.unlockedBadgeIds = Array.isArray(profile.stats.unlockedBadgeIds)
        ? profile.stats.unlockedBadgeIds.slice(0, 20)
        : [];
    }
  }
  return {
    ...profile,
    stats: safeStats,
  };
}

export const FOLLOW_VISIBILITY_BATCH_LIMIT = 400;

/**
 * Checks whether a viewer is authorized to see a profile record based on
 * explicit public visibility or ownership.
 */
export function isProfileAccessibleToViewer(
  profile: { isPublic?: boolean; ownerId?: string | null } | null | undefined,
  viewerUid?: string | null
): boolean {
  if (!profile) return false;
  if (profile.isPublic === true) return true;
  if (
    typeof viewerUid === 'string' &&
    viewerUid.length > 0 &&
    typeof profile.ownerId === 'string' &&
    profile.ownerId === viewerUid
  ) {
    return true;
  }
  return false;
}

/**
 * Computes the minimal owner-only patch needed on an incoming /follows/{a}__{b}
 * edge when athlete B transitions between public and private states.
 * - On true -> false: flips isTargetPublic to false and backfills missing targetOwnerId
 *   so legacy edges are hidden immediately without deleting the legitimate relationship.
 * - On false -> true: restores isTargetPublic to true ONLY on edges verified to belong
 *   to targetOwnerId.
 */
export function computeFollowEdgeVisibilityPatch(
  edge: { isTargetPublic?: boolean; targetOwnerId?: string | null },
  nextIsPublic: boolean,
  targetOwnerId: string
): { isTargetPublic: boolean; targetOwnerId?: string } | null {
  if (!targetOwnerId) return null;
  if (!nextIsPublic) {
    const needsFlagFlip = edge.isTargetPublic === true;
    const needsOwnerBackfill = !edge.targetOwnerId;
    if (!needsFlagFlip && !needsOwnerBackfill) return null;
    if (edge.targetOwnerId && edge.targetOwnerId !== targetOwnerId) return null;
    return needsOwnerBackfill
      ? { isTargetPublic: false, targetOwnerId }
      : { isTargetPublic: false };
  }
  if (edge.targetOwnerId !== targetOwnerId) return null;
  if (edge.isTargetPublic === true) return null;
  return { isTargetPublic: true };
}

/**
 * Defense-in-depth filter ensuring public following lists never surface private
 * profiles even if a stale follow edge temporarily persisted after a network error.
 */
export function filterPublicVisibleFollowEdges<
  T extends { isTargetPublic?: boolean; targetUsername?: string; username?: string }
>(edges: T[], publicUsernames?: ReadonlySet<string>): T[] {
  return edges.filter((edge) => {
    if (edge.isTargetPublic !== true) return false;
    if (!publicUsernames) return true;
    const candidate = normalizeUsername(edge.targetUsername || edge.username || '');
    return Boolean(candidate && publicUsernames.has(candidate));
  });
}
