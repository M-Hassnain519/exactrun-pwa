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
  { tier: 'Bronze 1', division: 'Bronze', level: 1, retainFloor: 0, nextTier: 'Bronze 2', promoteThreshold: 40 },
  { tier: 'Bronze 2', division: 'Bronze', level: 2, retainFloor: 25, nextTier: 'Bronze 3', promoteThreshold: 80 },
  { tier: 'Bronze 3', division: 'Bronze', level: 3, retainFloor: 60, nextTier: 'Gold 1', promoteThreshold: 125 },
  { tier: 'Gold 1', division: 'Gold', level: 1, retainFloor: 100, nextTier: 'Gold 2', promoteThreshold: 165 },
  { tier: 'Gold 2', division: 'Gold', level: 2, retainFloor: 135, nextTier: 'Gold 3', promoteThreshold: 205 },
  { tier: 'Gold 3', division: 'Gold', level: 3, retainFloor: 175, nextTier: 'Platinum 1', promoteThreshold: 250 },
  { tier: 'Platinum 1', division: 'Platinum', level: 1, retainFloor: 215, nextTier: 'Platinum 2', promoteThreshold: 290 },
  { tier: 'Platinum 2', division: 'Platinum', level: 2, retainFloor: 255, nextTier: 'Platinum 3', promoteThreshold: 330 },
  { tier: 'Platinum 3', division: 'Platinum', level: 3, retainFloor: 295, nextTier: null, promoteThreshold: null },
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
  const qualifyingDates = Object.values(dailyLedger)
    .filter((d) => d.qualifiedStreak)
    .map((d) => d.dateKey)
    .sort();

  let maxStreak = 0;
  let runningStreak = 0;
  let prevDate: string | null = null;

  for (const dKey of qualifyingDates) {
    if (prevDate && addDaysToDateKey(prevDate, 1) === dKey) {
      runningStreak += 1;
    } else {
      runningStreak = 1;
    }
    if (runningStreak > maxStreak) {
      maxStreak = runningStreak;
    }
    prevDate = dKey;
  }

  // Active streak is alive if the runner qualified today OR yesterday
  let currentStreak = 0;
  if (qualifyingDates.length > 0) {
    const qualifyingSet = new Set(qualifyingDates);
    let cursor = qualifyingSet.has(todayDateKey)
      ? todayDateKey
      : qualifyingSet.has(yesterdayDateKey)
      ? yesterdayDateKey
      : null;

    while (cursor && qualifyingSet.has(cursor)) {
      currentStreak += 1;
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
          ? `Top tier secured for Sunday reset (${def.retainFloor}+ pts met)`
          : `Need ${toRetain} more pts by Sunday to stay in ${def.tier} (else ${demotesTo})`,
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
    statusLine = `Promotion to ${def.nextTier} secured for Sunday reset (${def.promoteThreshold}+ pts met)`;
  } else if (belowFloor && demotesTo) {
    statusLine = `Need ${pointsToRetain} pts to stay in ${def.tier} (else ${demotesTo}) · ${pointsToNextTier} pts to ${def.nextTier}`;
  } else if (safeIdx === 0) {
    statusLine = `${pointsToNextTier} pts needed to promote to ${def.nextTier} (no demotion below Bronze 1)`;
  } else {
    statusLine = `${def.tier} floor met (${def.retainFloor}+ pts) · ${pointsToNextTier} pts to ${def.nextTier}`;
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

/**
 * Generates deterministic local benchmark rows alongside the user's verified entry
 * when running offline or without cloud sign-in.
 */
export function buildFallbackLeaderboard(
  state: GamificationState,
  selfDisplayName = 'You'
): LeaderboardEntry[] {
  const weekKey = state.currentWeekKey;
  const benchmarks: LeaderboardEntry[] = [
    {
      uid: 'local_bench_1',
      displayName: 'Maya R.',
      weekKey,
      weeklyPoints: 295,
      totalPoints: 1080,
      currentStreak: 6,
      rankTier: 'Platinum 2',
      isBenchmark: true,
    },
    {
      uid: 'local_bench_2',
      displayName: 'Kenji T.',
      weekKey,
      weeklyPoints: 215,
      totalPoints: 740,
      currentStreak: 5,
      rankTier: 'Gold 3',
      isBenchmark: true,
    },
    {
      uid: 'local_bench_3',
      displayName: 'Elena S.',
      weekKey,
      weeklyPoints: 145,
      totalPoints: 490,
      currentStreak: 4,
      rankTier: 'Gold 1',
      isBenchmark: true,
    },
    {
      uid: 'local_bench_4',
      displayName: 'Devon K.',
      weekKey,
      weeklyPoints: 90,
      totalPoints: 280,
      currentStreak: 2,
      rankTier: 'Bronze 3',
      isBenchmark: true,
    },
    {
      uid: 'local_bench_5',
      displayName: 'Samir P.',
      weekKey,
      weeklyPoints: 45,
      totalPoints: 165,
      currentStreak: 1,
      rankTier: 'Bronze 2',
      isBenchmark: true,
    },
  ];

  const selfEntry: LeaderboardEntry = {
    uid: 'local_self',
    displayName: selfDisplayName,
    weekKey,
    weeklyPoints: state.weeklyPoints,
    totalPoints: state.totalPoints,
    currentStreak: state.currentStreak,
    rankTier: state.rankTier,
    isSelf: true,
  };

  return [...benchmarks, selfEntry].sort((a, b) => {
    if (b.weeklyPoints !== a.weeklyPoints) return b.weeklyPoints - a.weeklyPoints;
    return b.totalPoints - a.totalPoints;
  });
}
