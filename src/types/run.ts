export type SignalQuality = 'strong' | 'good' | 'weak' | 'acquiring' | 'denied' | 'unavailable';

export type AppScreen = 'calibration' | 'live' | 'summary' | 'history' | 'ranks' | 'profile';

export type RunnerGender = 'unspecified' | 'female' | 'male' | 'other';

export interface RunnerProfile {
  age: number | null;
  weightKg: number;
  heightCm: number;
  gender: RunnerGender;
}

export interface GpsReading {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

export interface GpsPoint {
  lat: number;
  lng: number;
  timestamp: number;
  accuracy: number;
}

export interface FilterStats {
  totalReadings: number;
  rejectedAccuracy: number;
  rejectedMicroJump: number;
  rejectedSpeedSpike: number;
  acceptedPoints: number;
}

export interface SplitRecord {
  kmIndex: number;
  splitDurationSec: number;
  cumulativeDurationSec: number;
  paceSecPerKm: number;
  isPartial?: boolean;
  partialDistanceKm?: number;
}

export type RankTier =
  | 'Bronze 1'
  | 'Bronze 2'
  | 'Bronze 3'
  | 'Gold 1'
  | 'Gold 2'
  | 'Gold 3'
  | 'Platinum 1'
  | 'Platinum 2'
  | 'Platinum 3';

export type AdClaimMode = 'preview' | 'adsense_ima' | 'admob_twa' | 'custom_sdk';

export interface RewardedAdClaimRecord {
  id: string;
  dateIso: string;
  dateKey: string;
  weekKey: string;
  pointsAwarded: number;
  mode: AdClaimMode;
  completionToken: string;
  integritySeal: string;
}

export interface DailyLedgerEntry {
  dateKey: string;
  weekKey: string;
  runPoints: number;
  qualifiedStreak: boolean;
  adCount: number;
  adPoints: number;
}

export interface WeekEvaluationNotice {
  weekKey: string;
  previousRank: RankTier;
  nextRank: RankTier;
  points: number;
}

export interface GamificationState {
  totalPoints: number;
  weeklyPoints: number;
  currentWeekKey: string;
  currentStreak: number;
  maxStreak: number;
  todayDateKey: string;
  todayRunPoints: number;
  todayQualifiedStreak: boolean;
  todayAdsWatched: number;
  todayAdPoints: number;
  totalAdPoints: number;
  leaderboardUnlocked: boolean;
  rankTier: RankTier;
  lastEvaluatedWeekKey: string;
  lastWeekOutcome: WeekEvaluationNotice | null;
  awardedRunIds: string[];
  awardedAdIds: string[];
  dailyLedger: Record<string, DailyLedgerEntry>;
  weeklyPointsByWeek: Record<string, number>;
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  weekKey: string;
  weeklyPoints: number;
  totalPoints: number;
  currentStreak: number;
  rankTier: RankTier;
  isSelf?: boolean;
  isBenchmark?: boolean;
}

export interface RunRecord {
  id: string;
  title: string;
  dateIso: string;
  targetKm: number | null;
  distanceKm: number;
  verifiedDistanceKm?: number;
  pointsAwarded?: number;
  runPointsAwarded?: number;
  streakBonusAwarded?: number;
  integritySeal?: string;
  durationSec: number;
  avgPaceSecPerKm: number | null;
  bestSplitPaceSecPerKm: number | null;
  calories?: number;
  splits: SplitRecord[];
  splits500m?: SplitRecord[];
  route: Array<[number, number]>;
  filterStats: FilterStats;
}
