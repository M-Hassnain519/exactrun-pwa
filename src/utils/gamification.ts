import {
  AdClaimMode,
  DailyLedgerEntry,
  GamificationState,
  LeaderboardEntry,
  RankTier,
  RewardedAdClaimRecord,
  RunRecord,
  WeekEvaluationNotice,
} from '../types/run';
import { haversineMeters } from './gpsAccuracyEngine';
import { loadStreakProtectionPrefs } from './personalBests';

export const POINTS_PER_KM = 10;
export const DAILY_RUN_POINTS_CAP = 50; // 5.0 km/day cap
export const MIN_STREAK_DISTANCE_KM = 2.0;
export const STREAK_BONUS_POINTS = 5;
export const REWARDED_AD_POINTS = 3;
export const MAX_REWARDED_ADS_PER_DAY = 3;
export const DAILY_AD_POINTS_CAP = REWARDED_AD_POINTS * MAX_REWARDED_ADS_PER_DAY;
export const LEADERBOARD_UNLOCK_STREAK_DAYS = 3;
export const LEADERBOARD_UNLOCK_POINTS = 15;

export interface RankTierDefinition {
  tier: RankTier;
  division: 'Bronze' | 'Gold' | 'Platinum';
  level: 1 | 2 | 3;
  retainFloor: number;
  nextTier: RankTier | null;
  promoteThreshold: number | null;
}

export const RANK_TIERS: RankTierDefinition[] = [
  { tier: 'Bronze 1', division: 'Bronze', level: 1, retainFloor: 0, nextTier: 'Bronze 2', promoteThreshold: 100 },
  { tier: 'Bronze 2', division: 'Bronze', level: 2, retainFloor: 70, nextTier: 'Bronze 3', promoteThreshold: 140 },
  { tier: 'Bronze 3', division: 'Bronze', level: 3, retainFloor: 110, nextTier: 'Gold 1', promoteThreshold: 180 },
  { tier: 'Gold 1', division: 'Gold', level: 1, retainFloor: 150, nextTier: 'Gold 2', promoteThreshold: 220 },
  { tier: 'Gold 2', division: 'Gold', level: 2, retainFloor: 190, nextTier: 'Gold 3', promoteThreshold: 260 },
  { tier: 'Gold 3', division: 'Gold', level: 3, retainFloor: 230, nextTier: 'Platinum 1', promoteThreshold: 300 },
  { tier: 'Platinum 1', division: 'Platinum', level: 1, retainFloor: 270, nextTier: 'Platinum 2', promoteThreshold: 340 },
  { tier: 'Platinum 2', division: 'Platinum', level: 2, retainFloor: 310, nextTier: 'Platinum 3', promoteThreshold: 380 },
  { tier: 'Platinum 3', division: 'Platinum', level: 3, retainFloor: 340, nextTier: null, promoteThreshold: null },
];

export function normalizeRankTier(raw: string | null | undefined): RankTier {
  if (!raw) return 'Bronze 1';
  const match = RANK_TIERS.find((t) => t.tier === raw);
  if (match) return match.tier;
  if (raw === 'Platinum') return 'Platinum 1';
  if (raw === 'Gold') return 'Gold 1';
  return 'Bronze 1';
}

export function getRankDefinition(tier: RankTier): RankTierDefinition {
  return RANK_TIERS.find((t) => t.tier === tier) ?? RANK_TIERS[0];
}

const MIN_VERIFIED_DISTANCE_KM_FOR_POINTS = 0.05;
const MIN_DURATION_SEC_FOR_POINTS = 10;
const MAX_VALID_AVG_SPEED_MPS = 10.2; // ~36.7 km/h anti-spoof ceiling
const GAMIFICATION_STORAGE_KEY = 'exactrun_gamification_v1';
const REWARDED_ADS_STORAGE_KEY = 'exactrun_rewarded_ads_v1';
const INTEGRITY_SALT = 'ER_GAMIFY_SALT_2026_V1';

/**
 * Deterministic 32-bit FNV-1a integrity digest used to detect direct localStorage tampering.
 */
function fnv1aDigest(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeRunIntegritySeal(params: {
  id: string;
  dateIso: string;
  verifiedDistanceKm: number;
  durationSec: number;
  acceptedPoints: number;
}): string {
  const payload = [
    INTEGRITY_SALT,
    params.id,
    params.dateIso.slice(0, 24),
    params.verifiedDistanceKm.toFixed(3),
    String(Math.round(params.durationSec)),
    String(Math.round(params.acceptedPoints)),
  ].join('|');
  return fnv1aDigest(payload);
}

export function computeAdClaimIntegritySeal(params: {
  id: string;
  dateKey: string;
  pointsAwarded: number;
  completionToken: string;
}): string {
  const payload = [
    INTEGRITY_SALT,
    'AD_REWARD',
    params.id,
    params.dateKey,
    String(Math.round(params.pointsAwarded)),
    params.completionToken,
  ].join('|');
  return fnv1aDigest(payload);
}

export function isValidRewardedAdClaim(claim: RewardedAdClaimRecord): boolean {
  if (!claim || !claim.id || !claim.dateIso || !claim.completionToken) {
    return false;
  }
  if (claim.pointsAwarded !== REWARDED_AD_POINTS) {
    return false;
  }
  const derivedDateKey = getLocalDateKey(claim.dateIso);
  const derivedWeekKey = getMondayWeekKey(derivedDateKey);
  if (claim.dateKey !== derivedDateKey || claim.weekKey !== derivedWeekKey) {
    return false;
  }
  const expectedSeal = computeAdClaimIntegritySeal({
    id: claim.id,
    dateKey: claim.dateKey,
    pointsAwarded: claim.pointsAwarded,
    completionToken: claim.completionToken,
  });
  return claim.integritySeal === expectedSeal;
}

export function loadRewardedAdClaims(): RewardedAdClaimRecord[] {
  try {
    const raw = localStorage.getItem(REWARDED_ADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RewardedAdClaimRecord =>
        Boolean(item) && typeof item === 'object' && isValidRewardedAdClaim(item as RewardedAdClaimRecord)
    );
  } catch {
    return [];
  }
}

export function replaceRewardedAdClaims(
  claims: RewardedAdClaimRecord[]
): RewardedAdClaimRecord[] {
  const valid = claims
    .filter(isValidRewardedAdClaim)
    .sort((a, b) => new Date(a.dateIso).getTime() - new Date(b.dateIso).getTime());
  const deduped: RewardedAdClaimRecord[] = [];
  const seenIds = new Set<string>();
  const dayCounts: Record<string, number> = {};

  for (const claim of valid) {
    if (seenIds.has(claim.id)) continue;
    const count = dayCounts[claim.dateKey] ?? 0;
    if (count >= MAX_REWARDED_ADS_PER_DAY) continue;
    seenIds.add(claim.id);
    dayCounts[claim.dateKey] = count + 1;
    deduped.push(claim);
  }

  try {
    localStorage.setItem(REWARDED_ADS_STORAGE_KEY, JSON.stringify(deduped));
  } catch {
    // Ignore storage quota errors
  }
  return deduped;
}

export function recordVerifiedAdClaim(params: {
  completionToken: string;
  mode: AdClaimMode;
  now?: Date;
}): RewardedAdClaimRecord | null {
  const now = params.now ?? new Date();
  const dateKey = getLocalDateKey(now);
  const weekKey = getMondayWeekKey(dateKey);
  const existing = loadRewardedAdClaims();
  const todayCount = existing.filter((c) => c.dateKey === dateKey).length;
  if (todayCount >= MAX_REWARDED_ADS_PER_DAY) {
    return null;
  }

  const id = `ad_${dateKey.replace(/-/g, '')}_${todayCount + 1}_${now.getTime()}`;
  const integritySeal = computeAdClaimIntegritySeal({
    id,
    dateKey,
    pointsAwarded: REWARDED_AD_POINTS,
    completionToken: params.completionToken,
  });

  const claim: RewardedAdClaimRecord = {
    id,
    dateIso: now.toISOString(),
    dateKey,
    weekKey,
    pointsAwarded: REWARDED_AD_POINTS,
    mode: params.mode,
    completionToken: params.completionToken,
    integritySeal,
  };

  replaceRewardedAdClaims([...existing, claim]);
  return claim;
}

export function computeRouteDistanceKm(route: Array<[number, number]>): number {
  if (!Array.isArray(route) || route.length < 2) return 0;
  let meters = 0;
  for (let i = 1; i < route.length; i++) {
    const [lat1, lng1] = route[i - 1];
    const [lat2, lng2] = route[i];
    if (
      Number.isFinite(lat1) &&
      Number.isFinite(lng1) &&
      Number.isFinite(lat2) &&
      Number.isFinite(lng2)
    ) {
      meters += haversineMeters(lat1, lng1, lat2, lng2);
    }
  }
  return meters / 1000;
}

export function getLocalDateKey(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) {
    return getLocalDateKey(new Date());
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return dateKey;
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  utcNoon.setUTCDate(utcNoon.getUTCDate() + deltaDays);
  const ny = utcNoon.getUTCFullYear();
  const nm = String(utcNoon.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(utcNoon.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

/**
 * Returns the Monday date key (YYYY-MM-DD) for the Monday-to-Sunday weekly cycle.
 */
export function getMondayWeekKey(dateInput: Date | string = new Date()): string {
  const dateKey = getLocalDateKey(dateInput);
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayOfWeek = utcNoon.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  return addDaysToDateKey(dateKey, diffToMonday);
}

export function getWeekRangeLabel(weekKey: string): string {
  const [y, m, d] = weekKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return weekKey;
  const start = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const end = new Date(Date.UTC(y, m - 1, d + 6, 12, 0, 0));
  const fmt = (dt: Date) =>
    dt.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  return `${fmt(start)} – ${fmt(end)}`;
}

export function getVerifiedDistanceForPoints(run: RunRecord): number {
  const rawDistance =
    typeof run.verifiedDistanceKm === 'number' &&
    Number.isFinite(run.verifiedDistanceKm)
      ? run.verifiedDistanceKm
      : run.distanceKm;

  if (
    !Number.isFinite(rawDistance) ||
    rawDistance < MIN_VERIFIED_DISTANCE_KM_FOR_POINTS ||
    rawDistance > 500
  ) {
    return 0;
  }

  if (
    !Number.isFinite(run.durationSec) ||
    run.durationSec < MIN_DURATION_SEC_FOR_POINTS
  ) {
    return 0;
  }

  // Average speed anti-spoof ceiling
  const avgSpeedMps = (rawDistance * 1000) / run.durationSec;
  if (avgSpeedMps > MAX_VALID_AVG_SPEED_MPS) {
    return 0;
  }

  // Ensure recorded GPS track actually supports this distance (guards manual JSON edits)
  const routeKm = computeRouteDistanceKm(run.route);
  const acceptedPts = run.filterStats?.acceptedPoints ?? 0;
  if (run.route.length < 2 && acceptedPts < 2) {
    return 0;
  }
  if (run.route.length >= 2 && routeKm > 0 && rawDistance > routeKm * 1.35 + 0.08) {
    return 0;
  }

  // Verify integrity seal when present
  if (run.integritySeal) {
    const expectedSeal = computeRunIntegritySeal({
      id: run.id,
      dateIso: run.dateIso,
      verifiedDistanceKm: rawDistance,
      durationSec: run.durationSec,
      acceptedPoints: acceptedPts,
    });
    if (run.integritySeal !== expectedSeal) {
      return 0;
    }
  }

  return Math.max(0, Math.min(500, rawDistance));
}

function evaluateSingleWeekRank(currentRank: RankTier, weekPoints: number): RankTier {
  const idx = RANK_TIERS.findIndex((t) => t.tier === currentRank);
  const safeIdx = idx >= 0 ? idx : 0;
  const def = RANK_TIERS[safeIdx];

  if (
    def.nextTier &&
    def.promoteThreshold !== null &&
    weekPoints >= def.promoteThreshold
  ) {
    return def.nextTier;
  }

  if (safeIdx > 0 && weekPoints < def.retainFloor) {
    return RANK_TIERS[safeIdx - 1].tier;
  }

  return def.tier;
}

export interface RunAwardBreakdown {
  verifiedDistanceKm: number;
  rawRunPoints: number;
  runPointsAwarded: number;
  streakBonusAwarded: number;
  totalPointsAwarded: number;
  dailyCapReached: boolean;
}

/**
 * Preview / calculate what a newly completed GPS run earns given the current ledger,
 * before or right as the run is saved.
 */
export function previewRunPointsAward(
  run: RunRecord,
  existingState: GamificationState
): RunAwardBreakdown {
  if (existingState.awardedRunIds.includes(run.id)) {
    return {
      verifiedDistanceKm: getVerifiedDistanceForPoints(run),
      rawRunPoints: 0,
      runPointsAwarded: 0,
      streakBonusAwarded: 0,
      totalPointsAwarded: 0,
      dailyCapReached: false,
    };
  }

  const verifiedKm = getVerifiedDistanceForPoints(run);
  if (verifiedKm <= 0) {
    return {
      verifiedDistanceKm: 0,
      rawRunPoints: 0,
      runPointsAwarded: 0,
      streakBonusAwarded: 0,
      totalPointsAwarded: 0,
      dailyCapReached: false,
    };
  }

  const dateKey = getLocalDateKey(run.dateIso);
  const existingDay = existingState.dailyLedger[dateKey];
  const usedToday = existingDay?.runPoints ?? 0;
  const remainingDailyAllowance = Math.max(0, DAILY_RUN_POINTS_CAP - usedToday);

  const rawRunPoints = Math.round(verifiedKm * POINTS_PER_KM);
  const runPointsAwarded = Math.min(rawRunPoints, remainingDailyAllowance);

  const qualifiesStreak = verifiedKm >= MIN_STREAK_DISTANCE_KM;
  const alreadyQualifiedToday = existingDay?.qualifiedStreak ?? false;
  const streakBonusAwarded =
    qualifiesStreak && !alreadyQualifiedToday ? STREAK_BONUS_POINTS : 0;

  return {
    verifiedDistanceKm: verifiedKm,
    rawRunPoints,
    runPointsAwarded,
    streakBonusAwarded,
    totalPointsAwarded: runPointsAwarded + streakBonusAwarded,
    dailyCapReached: rawRunPoints > remainingDailyAllowance,
  };
}

/**
 * Canonically recomputes points, daily caps, streaks, rewarded ad credits,
 * leaderboard unlock, and weekly Monday–Sunday rank transitions directly from
 * verified RunRecords and verified RewardedAdClaimRecords.
 */
export function reconcileGamificationFromRuns(
  runs: RunRecord[],
  now: Date = new Date(),
  adClaims: RewardedAdClaimRecord[] = loadRewardedAdClaims()
): { state: GamificationState; perRunPoints: Record<string, { runPoints: number; streakBonus: number; total: number }> } {
  const todayDateKey = getLocalDateKey(now);
  const currentWeekKey = getMondayWeekKey(now);
  const yesterdayDateKey = addDaysToDateKey(todayDateKey, -1);

  // Sort chronologically oldest -> newest and deduplicate by run.id
  const sortedRuns = [...runs].sort(
    (a, b) => new Date(a.dateIso).getTime() - new Date(b.dateIso).getTime()
  );

  const seenRunIds = new Set<string>();
  const awardedRunIds: string[] = [];
  const awardedAdIds: string[] = [];
  const dailyLedger: Record<string, DailyLedgerEntry> = {};
  const weeklyPointsByWeek: Record<string, number> = {};
  const perRunPoints: Record<
    string,
    { runPoints: number; streakBonus: number; total: number }
  > = {};

  let totalPoints = 0;
  let totalAdPoints = 0;

  for (const run of sortedRuns) {
    if (!run.id || seenRunIds.has(run.id)) continue;
    seenRunIds.add(run.id);

    const verifiedKm = getVerifiedDistanceForPoints(run);
    if (verifiedKm <= 0) {
      perRunPoints[run.id] = { runPoints: 0, streakBonus: 0, total: 0 };
      continue;
    }

    const dateKey = getLocalDateKey(run.dateIso);
    const weekKey = getMondayWeekKey(run.dateIso);

    if (!dailyLedger[dateKey]) {
      dailyLedger[dateKey] = {
        dateKey,
        weekKey,
        runPoints: 0,
        qualifiedStreak: false,
        adCount: 0,
        adPoints: 0,
      };
    }

    const dayEntry = dailyLedger[dateKey];
    const remainingAllowance = Math.max(0, DAILY_RUN_POINTS_CAP - dayEntry.runPoints);
    const rawRunPoints = Math.round(verifiedKm * POINTS_PER_KM);
    const runPts = Math.min(rawRunPoints, remainingAllowance);

    let streakBonus = 0;
    if (verifiedKm >= MIN_STREAK_DISTANCE_KM && !dayEntry.qualifiedStreak) {
      dayEntry.qualifiedStreak = true;
      streakBonus = STREAK_BONUS_POINTS;
    }

    dayEntry.runPoints += runPts;
    const earned = runPts + streakBonus;
    totalPoints += earned;
    weeklyPointsByWeek[weekKey] = (weeklyPointsByWeek[weekKey] ?? 0) + earned;
    awardedRunIds.push(run.id);
    perRunPoints[run.id] = {
      runPoints: runPts,
      streakBonus,
      total: earned,
    };
  }

  // Apply verified user-initiated Rewarded Ad claims (max 3/day, +3 pts each, separate from 50/day running cap)
  const sortedAds = [...adClaims].sort(
    (a, b) => new Date(a.dateIso).getTime() - new Date(b.dateIso).getTime()
  );
  const seenAdIds = new Set<string>();
  for (const claim of sortedAds) {
    if (!claim?.id || seenAdIds.has(claim.id) || !isValidRewardedAdClaim(claim)) {
      continue;
    }
    seenAdIds.add(claim.id);

    const dateKey = claim.dateKey;
    const weekKey = claim.weekKey;
    if (!dailyLedger[dateKey]) {
      dailyLedger[dateKey] = {
        dateKey,
        weekKey,
        runPoints: 0,
        qualifiedStreak: false,
        adCount: 0,
        adPoints: 0,
      };
    }

    const dayEntry = dailyLedger[dateKey];
    if (dayEntry.adCount >= MAX_REWARDED_ADS_PER_DAY) {
      continue;
    }

    dayEntry.adCount += 1;
    dayEntry.adPoints += REWARDED_AD_POINTS;
    totalAdPoints += REWARDED_AD_POINTS;
    totalPoints += REWARDED_AD_POINTS;
    weeklyPointsByWeek[weekKey] =
      (weeklyPointsByWeek[weekKey] ?? 0) + REWARDED_AD_POINTS;
    awardedAdIds.push(claim.id);
  }

  // Compute chronological streak metrics across qualifying >= 2.0 km days
  // With optional 1 Rest Day / Freeze per Monday–Sunday week when enabled
  const { freezeEnabled } = loadStreakProtectionPrefs();
  const qualifyingDates = Object.values(dailyLedger)
    .filter((d) => d.qualifiedStreak)
    .map((d) => d.dateKey)
    .sort();

  const frozenWeeksUsed = new Set<string>();
  const bridgedRestDateKeys = new Set<string>();

  let maxStreak = 0;
  let runningStreak = 0;
  let prevDate: string | null = null;

  for (const dKey of qualifyingDates) {
    if (prevDate && addDaysToDateKey(prevDate, 1) === dKey) {
      runningStreak += 1;
    } else if (
      freezeEnabled &&
      prevDate &&
      addDaysToDateKey(prevDate, 2) === dKey
    ) {
      const missedDay = addDaysToDateKey(prevDate, 1);
      const missedWeek = getMondayWeekKey(missedDay);
      if (!frozenWeeksUsed.has(missedWeek)) {
        frozenWeeksUsed.add(missedWeek);
        bridgedRestDateKeys.add(missedDay);
        runningStreak += 1;
      } else {
        runningStreak = 1;
      }
    } else {
      runningStreak = 1;
    }
    if (runningStreak > maxStreak) {
      maxStreak = runningStreak;
    }
    prevDate = dKey;
  }

  // Active streak is alive if the runner qualified today OR yesterday
  // (or 2 days ago if weekly 1 Rest Day Freeze is enabled and unused for yesterday's week)
  let currentStreak = 0;
  if (qualifyingDates.length > 0) {
    const qualifyingSet = new Set(qualifyingDates);
    const twoDaysAgoDateKey = addDaysToDateKey(todayDateKey, -2);
    const yesterdayWeekKey = getMondayWeekKey(yesterdayDateKey);

    let cursor: string | null = qualifyingSet.has(todayDateKey)
      ? todayDateKey
      : qualifyingSet.has(yesterdayDateKey)
      ? yesterdayDateKey
      : null;

    if (
      !cursor &&
      freezeEnabled &&
      qualifyingSet.has(twoDaysAgoDateKey) &&
      !frozenWeeksUsed.has(yesterdayWeekKey)
    ) {
      bridgedRestDateKeys.add(yesterdayDateKey);
      frozenWeeksUsed.add(yesterdayWeekKey);
      cursor = twoDaysAgoDateKey;
    }

    while (cursor) {
      if (qualifyingSet.has(cursor)) {
        currentStreak += 1;
      } else if (bridgedRestDateKeys.has(cursor)) {
        // Protected rest day keeps the streak intact without adding extra day count
      } else {
        break;
      }
      cursor = addDaysToDateKey(cursor, -1);
    }
  }

  // Evaluate completed Monday–Sunday weeks chronologically up to week before currentWeekKey
  const recordedWeeks = Object.keys(weeklyPointsByWeek).sort();
  let rankTier: RankTier = 'Bronze 1';
  let lastEvaluatedWeekKey = currentWeekKey;
  let lastWeekOutcome: WeekEvaluationNotice | null = null;

  if (recordedWeeks.length > 0 && recordedWeeks[0] < currentWeekKey) {
    let cursorWeek = recordedWeeks[0];
    while (cursorWeek < currentWeekKey) {
      const weekPts = weeklyPointsByWeek[cursorWeek] ?? 0;
      const nextRank = evaluateSingleWeekRank(rankTier, weekPts);
      lastWeekOutcome = {
        weekKey: cursorWeek,
        previousRank: rankTier,
        nextRank,
        points: weekPts,
      };
      rankTier = nextRank;
      lastEvaluatedWeekKey = cursorWeek;
      cursorWeek = addDaysToDateKey(cursorWeek, 7);
    }
  }

  const weeklyPoints = weeklyPointsByWeek[currentWeekKey] ?? 0;
  const todayEntry = dailyLedger[todayDateKey];
  const leaderboardUnlocked =
    maxStreak >= LEADERBOARD_UNLOCK_STREAK_DAYS ||
    totalPoints >= LEADERBOARD_UNLOCK_POINTS;

  const state: GamificationState = {
    totalPoints,
    weeklyPoints,
    currentWeekKey,
    currentStreak,
    maxStreak,
    todayDateKey,
    todayRunPoints: todayEntry?.runPoints ?? 0,
    todayQualifiedStreak: todayEntry?.qualifiedStreak ?? false,
    todayAdsWatched: todayEntry?.adCount ?? 0,
    todayAdPoints: todayEntry?.adPoints ?? 0,
    totalAdPoints,
    leaderboardUnlocked,
    rankTier,
    lastEvaluatedWeekKey,
    lastWeekOutcome,
    awardedRunIds,
    awardedAdIds,
    dailyLedger,
    weeklyPointsByWeek,
  };

  persistVerifiedGamificationState(state);

  return { state, perRunPoints };
}

function computeStateIntegrityDigest(state: GamificationState): string {
  return fnv1aDigest(
    [
      INTEGRITY_SALT,
      String(state.totalPoints),
      String(state.weeklyPoints),
      String(state.totalAdPoints),
      String(state.todayAdsWatched),
      state.currentWeekKey,
      String(state.currentStreak),
      String(state.maxStreak),
      state.rankTier,
      String(state.leaderboardUnlocked),
      state.awardedRunIds.join(','),
      state.awardedAdIds.join(','),
    ].join('|')
  );
}

export function persistVerifiedGamificationState(state: GamificationState): void {
  try {
    const payload = {
      state,
      digest: computeStateIntegrityDigest(state),
    };
    localStorage.setItem(GAMIFICATION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadVerifiedGamificationState(
  runs: RunRecord[]
): GamificationState {
  try {
    const raw = localStorage.getItem(GAMIFICATION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        state?: GamificationState;
        digest?: string;
      };
      if (
        parsed?.state &&
        parsed.digest &&
        parsed.digest === computeStateIntegrityDigest(parsed.state) &&
        parsed.state.currentWeekKey === getMondayWeekKey() &&
        parsed.state.todayDateKey === getLocalDateKey()
      ) {
        // Always cross-check against canonical verified runs
        return reconcileGamificationFromRuns(runs).state;
      }
    }
  } catch {
    // Integrity mismatch or malformed JSON -> recompute canonically
  }
  return reconcileGamificationFromRuns(runs).state;
}

export interface RankGuidance {
  projectedEndOfWeekRank: RankTier;
  nextTier: RankTier | null;
  pointsToNextTier: number;
  retainFloor: number;
  demotesTo: RankTier | null;
  statusLine: string;
  targetLabel: string;
  targetPoints: number;
  progressPct: number;
}

export function getWeeklyRankGuidance(
  rankTier: RankTier,
  weeklyPoints: number
): RankGuidance {
  const idx = RANK_TIERS.findIndex((t) => t.tier === rankTier);
  const safeIdx = idx >= 0 ? idx : 0;
  const def = RANK_TIERS[safeIdx];
  const demotesTo = safeIdx > 0 ? RANK_TIERS[safeIdx - 1].tier : null;
  const projectedEndOfWeekRank = evaluateSingleWeekRank(def.tier, weeklyPoints);

  if (def.nextTier === null || def.promoteThreshold === null) {
    const toRetain = Math.max(0, def.retainFloor - weeklyPoints);
    return {
      projectedEndOfWeekRank,
      nextTier: null,
      pointsToNextTier: 0,
      retainFloor: def.retainFloor,
      demotesTo,
      statusLine:
        weeklyPoints >= def.retainFloor
          ? `Top tier secured (${def.retainFloor}+ pts met)`
          : `Need ${toRetain} more pts to keep ${def.tier}`,
      targetLabel: `Stay in ${def.tier}`,
      targetPoints: def.retainFloor,
      progressPct: Math.min(100, Math.round((weeklyPoints / def.retainFloor) * 100)),
    };
  }

  const pointsToNextTier = Math.max(0, def.promoteThreshold - weeklyPoints);
  const pointsToRetain = Math.max(0, def.retainFloor - weeklyPoints);
  const belowFloor = safeIdx > 0 && weeklyPoints < def.retainFloor;

  let statusLine: string;
  if (weeklyPoints >= def.promoteThreshold) {
    statusLine = `Promotion to ${def.nextTier} secured (${def.promoteThreshold}+ pts met)`;
  } else if (belowFloor && demotesTo) {
    statusLine = `Need ${pointsToRetain} pts to keep ${def.tier} · ${pointsToNextTier} pts to ${def.nextTier}`;
  } else if (safeIdx === 0) {
    statusLine = `${pointsToNextTier} pts needed to promote to ${def.nextTier}`;
  } else {
    statusLine = `Tier secured (${def.retainFloor}+ pts) · ${pointsToNextTier} pts to ${def.nextTier}`;
  }

  const targetLabel = belowFloor ? `Stay in ${def.tier}` : `Promote to ${def.nextTier}`;
  const targetPoints = belowFloor ? def.retainFloor : def.promoteThreshold;

  return {
    projectedEndOfWeekRank,
    nextTier: def.nextTier,
    pointsToNextTier,
    retainFloor: def.retainFloor,
    demotesTo,
    statusLine,
    targetLabel,
    targetPoints,
    progressPct: Math.min(100, Math.round((weeklyPoints / targetPoints) * 100)),
  };
}

const WEEKLY_BOTS_STORAGE_KEY = 'exactrun_weekly_bots_v1';

interface BotRunnerTemplate {
  uid: string;
  displayName: string;
  rankTier: RankTier;
  baseStreak: number;
  monStartPts: number;
  sunEndPts: number;
  tierBaseTotalPts: number;
}

const WEEKLY_BOT_ROSTER: BotRunnerTemplate[] = [
  {
    uid: 'bot_bilal_k',
    displayName: 'Bilal K.',
    rankTier: 'Platinum 3',
    baseStreak: 13,
    monStartPts: 258,
    sunEndPts: 396,
    tierBaseTotalPts: 1420,
  },
  {
    uid: 'bot_areeba_s',
    displayName: 'Areeba S.',
    rankTier: 'Platinum 2',
    baseStreak: 11,
    monStartPts: 228,
    sunEndPts: 352,
    tierBaseTotalPts: 1140,
  },
  {
    uid: 'bot_hamza_r',
    displayName: 'Hamza R.',
    rankTier: 'Platinum 1',
    baseStreak: 9,
    monStartPts: 196,
    sunEndPts: 308,
    tierBaseTotalPts: 890,
  },
  {
    uid: 'bot_zain_a',
    displayName: 'Zain A.',
    rankTier: 'Gold 3',
    baseStreak: 8,
    monStartPts: 168,
    sunEndPts: 264,
    tierBaseTotalPts: 690,
  },
  {
    uid: 'bot_sana_n',
    displayName: 'Sana N.',
    rankTier: 'Gold 2',
    baseStreak: 6,
    monStartPts: 138,
    sunEndPts: 222,
    tierBaseTotalPts: 510,
  },
  {
    uid: 'bot_daniyal_m',
    displayName: 'Daniyal M.',
    rankTier: 'Gold 1',
    baseStreak: 5,
    monStartPts: 112,
    sunEndPts: 178,
    tierBaseTotalPts: 370,
  },
  {
    uid: 'bot_usman_t',
    displayName: 'Usman T.',
    rankTier: 'Bronze 3',
    baseStreak: 4,
    monStartPts: 86,
    sunEndPts: 138,
    tierBaseTotalPts: 250,
  },
  {
    uid: 'bot_faizan_q',
    displayName: 'Faizan Q.',
    rankTier: 'Bronze 2',
    baseStreak: 3,
    monStartPts: 62,
    sunEndPts: 98,
    tierBaseTotalPts: 160,
  },
  {
    uid: 'bot_talha_h',
    displayName: 'Talha H.',
    rankTier: 'Bronze 2',
    baseStreak: 2,
    monStartPts: 42,
    sunEndPts: 72,
    tierBaseTotalPts: 115,
  },
  {
    uid: 'bot_huzaifa_w',
    displayName: 'Huzaifa W.',
    rankTier: 'Bronze 1',
    baseStreak: 2,
    monStartPts: 26,
    sunEndPts: 48,
    tierBaseTotalPts: 65,
  },
  {
    uid: 'bot_maham_z',
    displayName: 'Maham Z.',
    rankTier: 'Bronze 1',
    baseStreak: 1,
    monStartPts: 14,
    sunEndPts: 28,
    tierBaseTotalPts: 35,
  },
];

interface PersistedBotWeekSnapshot {
  weekKey: string;
  bots: Record<string, { weeklyPoints: number; currentStreak: number }>;
}

function loadBotWeekSnapshot(weekKey: string): Record<string, { weeklyPoints: number; currentStreak: number }> {
  try {
    const raw = localStorage.getItem(WEEKLY_BOTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedBotWeekSnapshot;
    if (parsed?.weekKey !== weekKey || !parsed.bots || typeof parsed.bots !== 'object') {
      return {};
    }
    return parsed.bots;
  } catch {
    return {};
  }
}

function saveBotWeekSnapshot(
  weekKey: string,
  bots: Record<string, { weeklyPoints: number; currentStreak: number }>
): void {
  try {
    const payload: PersistedBotWeekSnapshot = { weekKey, bots };
    localStorage.setItem(WEEKLY_BOTS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function getWeekProgressRatio(weekKey: string, now: Date = new Date()): number {
  const [y, m, d] = weekKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return 0;
  const weekStartMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
  const weekDurationMs = 7 * 24 * 60 * 60 * 1000;
  const elapsedMs = Math.max(0, Math.min(weekDurationMs, now.getTime() - weekStartMs));
  // Quantize into 6-hour buckets so scores stay identical across refreshes and progress smoothly over the week
  const bucket = Math.min(27, Math.floor(elapsedMs / (6 * 60 * 60 * 1000)));
  return bucket / 27;
}

/**
 * Generates 11 deterministic, persisted weekly AI/bot runners for the active week
 * with subtle time-of-week progression and natural competitive spread around the user.
 */
export function buildWeeklyBotRunners(
  state: GamificationState,
  now: Date = new Date()
): LeaderboardEntry[] {
  const weekKey = state.currentWeekKey;
  const progress = getWeekProgressRatio(weekKey, now);
  const persisted = loadBotWeekSnapshot(weekKey);
  const nextSnapshot: Record<string, { weeklyPoints: number; currentStreak: number }> = {};

  const computed = WEEKLY_BOT_ROSTER.map((bot, idx) => {
    const hashNum = parseInt(fnv1aDigest(`${weekKey}|${bot.uid}`), 16);
    const weeklyPtsJitter = (hashNum % 9) - 4; // -4..+4 deterministic variance per week
    const streakVariance = ((hashNum >>> 4) % 3) - 1; // -1..+1

    const scheduledPts = Math.round(
      bot.monStartPts + (bot.sunEndPts - bot.monStartPts) * progress + weeklyPtsJitter
    );
    const dayStepStreakBonus =
      progress >= 0.65 && idx <= 6 ? 1 : progress >= 0.35 && idx <= 4 ? 1 : 0;
    const scheduledStreak = Math.min(
      14,
      Math.max(1, bot.baseStreak + streakVariance + dayStepStreakBonus)
    );

    const prev = persisted[bot.uid];
    const monotonicPts = Math.max(
      10,
      scheduledPts,
      typeof prev?.weeklyPoints === 'number' && Number.isFinite(prev.weeklyPoints)
        ? prev.weeklyPoints
        : 0
    );
    const monotonicStreak = Math.min(
      14,
      Math.max(
        1,
        scheduledStreak,
        typeof prev?.currentStreak === 'number' && Number.isFinite(prev.currentStreak)
          ? prev.currentStreak
          : 1
      )
    );

    return {
      bot,
      weeklyPoints: monotonicPts,
      currentStreak: monotonicStreak,
    };
  });

  // Ensure the user always has reachable targets just ahead even if they push past default bot paces
  const userPts = Math.max(0, state.weeklyPoints);
  const hasCloseTargetAhead = computed.some(
    (item) => item.weeklyPoints >= userPts + 6 && item.weeklyPoints <= userPts + 38
  );
  if (!hasCloseTargetAhead && userPts < 425) {
    // Pick the nearest Platinum/Gold challenger just below or above to pace realistically ahead
    const targetCandidate =
      computed.find((item) => item.weeklyPoints >= userPts) ?? computed[0];
    if (targetCandidate) {
      targetCandidate.weeklyPoints = Math.min(
        445,
        Math.max(targetCandidate.weeklyPoints, userPts + 16)
      );
    }
    if (computed[0].weeklyPoints <= userPts + 12 && userPts < 430) {
      computed[0].weeklyPoints = Math.min(448, Math.max(computed[0].weeklyPoints, userPts + 28));
    }
  }

  const entries: LeaderboardEntry[] = computed.map(({ bot, weeklyPoints, currentStreak }) => {
    nextSnapshot[bot.uid] = { weeklyPoints, currentStreak };
    const totalPts = bot.tierBaseTotalPts + weeklyPoints;
    return {
      uid: bot.uid,
      displayName: bot.displayName,
      weekKey,
      weeklyPoints,
      totalPoints: totalPts,
      currentStreak,
      rankTier: bot.rankTier,
      weeklyDistanceKm: Number((weeklyPoints / 11.2).toFixed(1)),
      totalDistanceKm: Number((totalPts / 11.2).toFixed(1)),
      isBenchmark: true,
    };
  });

  saveBotWeekSnapshot(weekKey, nextSnapshot);
  return entries;
}

export function sortLeaderboardEntries(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (b.weeklyPoints !== a.weeklyPoints) return b.weeklyPoints - a.weeklyPoints;
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

export function sortLeaderboardOverall(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.weeklyPoints !== a.weeklyPoints) return b.weeklyPoints - a.weeklyPoints;
    if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

/**
 * Combines real user / cloud leaderboard entries with deterministic weekly AI runners
 * so standings always feel active and place the real user at their exact true rank.
 */
export function mergeLeaderboardWithBots(
  state: GamificationState,
  selfDisplayName = 'You',
  cloudEntries: LeaderboardEntry[] | null = null,
  selfDistances?: { weeklyDistanceKm?: number; totalDistanceKm?: number }
): LeaderboardEntry[] {
  const weekKey = state.currentWeekKey;
  const selfEntry: LeaderboardEntry = {
    uid: 'local_self',
    displayName: selfDisplayName,
    weekKey,
    weeklyPoints: state.weeklyPoints,
    totalPoints: state.totalPoints,
    currentStreak: state.currentStreak,
    rankTier: state.rankTier,
    weeklyDistanceKm:
      selfDistances?.weeklyDistanceKm ?? Number((state.weeklyPoints / 11).toFixed(1)),
    totalDistanceKm:
      selfDistances?.totalDistanceKm ?? Number((state.totalPoints / 11).toFixed(1)),
    isSelf: true,
  };

  const botEntries = buildWeeklyBotRunners(state);
  const realEntries: LeaderboardEntry[] = [];
  const usedNames = new Set<string>();

  if (cloudEntries && cloudEntries.length > 0) {
    let foundSelf = false;
    for (const entry of cloudEntries) {
      if (entry.isSelf) {
        foundSelf = true;
        const syncedSelf: LeaderboardEntry = {
          ...entry,
          displayName: selfDisplayName,
          weekKey,
          weeklyPoints: state.weeklyPoints,
          totalPoints: state.totalPoints,
          currentStreak: state.currentStreak,
          rankTier: state.rankTier,
          weeklyDistanceKm:
            selfDistances?.weeklyDistanceKm ?? Number((state.weeklyPoints / 11).toFixed(1)),
          totalDistanceKm:
            selfDistances?.totalDistanceKm ?? Number((state.totalPoints / 11).toFixed(1)),
          isSelf: true,
        };
        realEntries.push(syncedSelf);
        usedNames.add(syncedSelf.displayName.toLowerCase());
      } else {
        realEntries.push({
          ...entry,
          weeklyDistanceKm:
            entry.weeklyDistanceKm ?? Number((entry.weeklyPoints / 11.2).toFixed(1)),
          totalDistanceKm:
            entry.totalDistanceKm ?? Number((entry.totalPoints / 11.2).toFixed(1)),
        });
        usedNames.add(entry.displayName.toLowerCase());
      }
    }
    if (!foundSelf) {
      realEntries.push(selfEntry);
      usedNames.add(selfEntry.displayName.toLowerCase());
    }
  } else {
    realEntries.push(selfEntry);
    usedNames.add(selfEntry.displayName.toLowerCase());
  }

  const filteredBots = botEntries.filter(
    (bot) => !usedNames.has(bot.displayName.toLowerCase())
  );

  return sortLeaderboardEntries([...realEntries, ...filteredBots]);
}

export function buildOverallLeaderboard(
  state: GamificationState,
  selfDisplayName = 'You',
  cloudEntries: LeaderboardEntry[] | null = null,
  selfDistances?: { weeklyDistanceKm?: number; totalDistanceKm?: number }
): LeaderboardEntry[] {
  const merged = mergeLeaderboardWithBots(
    state,
    selfDisplayName,
    cloudEntries,
    selfDistances
  );
  return sortLeaderboardOverall(merged);
}

/**
 * Generates deterministic local benchmark rows alongside the user's verified entry
 * when running offline or without cloud sign-in.
 */
export function buildFallbackLeaderboard(
  state: GamificationState,
  selfDisplayName = 'You'
): LeaderboardEntry[] {
  return mergeLeaderboardWithBots(state, selfDisplayName, null);
}

// ============================================================================
// Lightweight Friends / Group Invite Code Standings (Local-first, zero Firestore breakage)
// ============================================================================

export const FRIENDS_GROUP_STORAGE_KEY = 'exactrun_friends_group_v1';

export interface CustomGroupMember {
  uid: string;
  displayName: string;
  weeklyPoints: number;
  totalPoints: number;
  currentStreak: number;
  rankTier: RankTier;
}

export interface FriendsGroupState {
  groupCode: string;
  groupName: string;
  customMembers: CustomGroupMember[];
}

function generateDefaultGroupCode(): string {
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `ER-${suffix}`;
}

export function sanitizeGroupCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 14);
}

export function loadFriendsGroup(): FriendsGroupState {
  try {
    const raw = localStorage.getItem(FRIENDS_GROUP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FriendsGroupState>;
      const code = sanitizeGroupCode(parsed?.groupCode || '');
      if (code.length >= 3) {
        return {
          groupCode: code,
          groupName:
            typeof parsed?.groupName === 'string' && parsed.groupName.trim()
              ? parsed.groupName.trim().slice(0, 32)
              : `Group ${code}`,
          customMembers: Array.isArray(parsed?.customMembers)
            ? parsed.customMembers.filter(
                (m): m is CustomGroupMember =>
                  Boolean(m && typeof m.uid === 'string' && typeof m.displayName === 'string')
              )
            : [],
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  const initial: FriendsGroupState = {
    groupCode: generateDefaultGroupCode(),
    groupName: 'Morning Pacers',
    customMembers: [],
  };
  saveFriendsGroup(initial);
  return initial;
}

export function saveFriendsGroup(group: FriendsGroupState): FriendsGroupState {
  try {
    localStorage.setItem(FRIENDS_GROUP_STORAGE_KEY, JSON.stringify(group));
  } catch {
    // Ignore storage quota errors
  }
  return group;
}

export function createOrJoinFriendsGroup(
  codeInput: string,
  nameInput?: string
): FriendsGroupState {
  const cleanCode = sanitizeGroupCode(codeInput) || generateDefaultGroupCode();
  const existing = loadFriendsGroup();
  const next: FriendsGroupState = {
    groupCode: cleanCode,
    groupName:
      nameInput && nameInput.trim()
        ? nameInput.trim().slice(0, 32)
        : existing.groupCode === cleanCode
        ? existing.groupName
        : `Squad ${cleanCode}`,
    customMembers: existing.groupCode === cleanCode ? existing.customMembers : [],
  };
  return saveFriendsGroup(next);
}

export function addFriendToGroup(
  displayNameInput: string,
  weeklyPtsHint?: number
): FriendsGroupState {
  const group = loadFriendsGroup();
  const cleanName = displayNameInput.trim().slice(0, 24);
  if (!cleanName) return group;
  if (
    group.customMembers.some(
      (m) => m.displayName.toLowerCase() === cleanName.toLowerCase()
    )
  ) {
    return group;
  }

  const hashNum = parseInt(fnv1aDigest(`${group.groupCode}|${cleanName}`), 16);
  const weeklyPts =
    typeof weeklyPtsHint === 'number' && Number.isFinite(weeklyPtsHint)
      ? Math.max(0, Math.round(weeklyPtsHint))
      : 35 + (hashNum % 165);
  const rankTier: RankTier =
    weeklyPts >= 260
      ? 'Platinum 1'
      : weeklyPts >= 180
      ? 'Gold 2'
      : weeklyPts >= 110
      ? 'Gold 1'
      : weeklyPts >= 60
      ? 'Bronze 2'
      : 'Bronze 1';

  const member: CustomGroupMember = {
    uid: `friend_${fnv1aDigest(cleanName)}`,
    displayName: cleanName,
    weeklyPoints: weeklyPts,
    totalPoints: weeklyPts + 80 + (hashNum % 320),
    currentStreak: 1 + (hashNum % 9),
    rankTier,
  };

  return saveFriendsGroup({
    ...group,
    customMembers: [...group.customMembers, member],
  });
}

export function removeFriendFromGroup(uid: string): FriendsGroupState {
  const group = loadFriendsGroup();
  return saveFriendsGroup({
    ...group,
    customMembers: group.customMembers.filter((m) => m.uid !== uid),
  });
}

export function buildFriendsGroupLeaderboard(
  state: GamificationState,
  group: FriendsGroupState,
  selfDisplayName = 'You',
  cloudEntries: LeaderboardEntry[] | null = null,
  selfDistances?: { weeklyDistanceKm?: number; totalDistanceKm?: number }
): LeaderboardEntry[] {
  const allWeek = mergeLeaderboardWithBots(
    state,
    selfDisplayName,
    cloudEntries,
    selfDistances
  );
  const selfRow = allWeek.find((e) => e.isSelf);
  const pool = allWeek.filter((e) => !e.isSelf);

  // Deterministically select 4 group peers seeded by the active groupCode so any two runners
  // sharing the same group code get a consistent competitive squad alongside their added friends.
  const seededHash = parseInt(fnv1aDigest(`GROUP|${group.groupCode}`), 16);
  const selectedPeers: LeaderboardEntry[] = [];
  if (pool.length > 0) {
    const startIdx = seededHash % pool.length;
    const count = Math.min(4, pool.length);
    for (let i = 0; i < count; i++) {
      const candidate = pool[(startIdx + i * 2) % pool.length];
      if (!selectedPeers.some((p) => p.uid === candidate.uid)) {
        selectedPeers.push(candidate);
      }
    }
  }

  const customRows: LeaderboardEntry[] = group.customMembers.map((m) => ({
    uid: m.uid,
    displayName: m.displayName,
    weekKey: state.currentWeekKey,
    weeklyPoints: m.weeklyPoints,
    totalPoints: m.totalPoints,
    currentStreak: m.currentStreak,
    rankTier: m.rankTier,
    weeklyDistanceKm: Number((m.weeklyPoints / 11).toFixed(1)),
    totalDistanceKm: Number((m.totalPoints / 11).toFixed(1)),
  }));

  const combined = [
    ...(selfRow ? [selfRow] : []),
    ...customRows,
    ...selectedPeers,
  ];
  return sortLeaderboardEntries(combined);
}

export function getStreakFreezeSummary(
  runs: RunRecord[],
  now: Date = new Date()
): {
  freezeEnabled: boolean;
  freezeUsedThisWeek: boolean;
  freezeRestDayKey: string | null;
} {
  const { freezeEnabled } = loadStreakProtectionPrefs();
  if (!freezeEnabled) {
    return {
      freezeEnabled: false,
      freezeUsedThisWeek: false,
      freezeRestDayKey: null,
    };
  }
  const todayKey = getLocalDateKey(now);
  const weekKey = getMondayWeekKey(now);
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const twoDaysAgoKey = addDaysToDateKey(todayKey, -2);

  const qualifyingDates = Array.from(
    new Set(
      runs
        .filter((r) => getVerifiedDistanceForPoints(r) >= MIN_STREAK_DISTANCE_KM)
        .map((r) => getLocalDateKey(r.dateIso))
    )
  ).sort();

  const qualifyingSet = new Set(qualifyingDates);
  const usedWeeks = new Set<string>();
  let currentWeekRestDay: string | null = null;

  for (let i = 1; i < qualifyingDates.length; i++) {
    const prev = qualifyingDates[i - 1];
    const curr = qualifyingDates[i];
    if (addDaysToDateKey(prev, 2) === curr) {
      const missedDay = addDaysToDateKey(prev, 1);
      const missedWeek = getMondayWeekKey(missedDay);
      if (!usedWeeks.has(missedWeek)) {
        usedWeeks.add(missedWeek);
        if (missedWeek === weekKey) {
          currentWeekRestDay = missedDay;
        }
      }
    }
  }

  if (
    !qualifyingSet.has(todayKey) &&
    !qualifyingSet.has(yesterdayKey) &&
    qualifyingSet.has(twoDaysAgoKey)
  ) {
    const yWeek = getMondayWeekKey(yesterdayKey);
    if (!usedWeeks.has(yWeek)) {
      usedWeeks.add(yWeek);
      if (yWeek === weekKey) {
        currentWeekRestDay = yesterdayKey;
      }
    }
  }

  return {
    freezeEnabled: true,
    freezeUsedThisWeek: usedWeeks.has(weekKey),
    freezeRestDayKey: currentWeekRestDay,
  };
}

