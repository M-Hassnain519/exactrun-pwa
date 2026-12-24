export type SignalQuality = 'strong' | 'good' | 'weak' | 'acquiring' | 'denied' | 'unavailable';

export type AppScreen = 'calibration' | 'live' | 'summary' | 'history' | 'ranks' | 'profile' | 'coach';

export type RunnerGender = 'unspecified' | 'female' | 'male' | 'other';

export interface RunnerProfile {
  age: number | null;
  weightKg: number;
  heightCm: number;
  gender: RunnerGender;
}

export type WeekDayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type ScheduledWorkoutType =
  | 'easy'
  | 'intervals'
  | 'tempo'
  | 'long'
  | 'recovery'
  | 'assessment'
  | 'rest';

export interface ScheduleDayPlan {
  day: WeekDayKey;
  type: ScheduledWorkoutType;
  title: string;
  details: string;
  workoutFormat?: string | null;
  roundsSummary?: string | null;
  durationMin?: number | null;
  distanceKm?: number | null;
  warmup?: string | null;
  mainSet?: string | null;
  cooldown?: string | null;
  effortGuidance?: string | null;
  sourcePlanId?: string | null;
  sourceSessionId?: string | null;
  weekNumber?: number | null;
  status?: 'upcoming' | 'completed' | 'skipped';
  completedAtIso?: string | null;
  completedDateKey?: string | null;
  perceivedDifficulty?: number | null;
  feedbackNote?: string | null;
}

export interface WeeklySchedule {
  days: ScheduleDayPlan[];
  updatedAtIso: string;
  presetName?: string | null;
  sourcePlanId?: string | null;
  sourcePlanTitle?: string | null;
  sourceWeekNumber?: number | null;
}

export interface GpsReading {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
  altitude?: number | null;
  speed?: number | null;
  heading?: number | null;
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

export type GoalModeType = 'free' | 'distance' | 'time' | 'target_pace' | 'intervals';

export interface RunGoalConfig {
  mode: GoalModeType;
  targetDistanceKm?: number | null;
  targetDurationSec?: number | null;
  targetPaceSecPerKm?: number | null;
  intervalRounds?: number;
  workDistanceMeters?: number;
  restDurationSec?: number;
  label: string;
}

export type PersonalBestKind =
  | 'best_1km'
  | 'best_2km'
  | 'best_5km'
  | 'longest_run';

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  weekKey: string;
  weeklyPoints: number;
  totalPoints: number;
  currentStreak: number;
  rankTier: RankTier;
  weeklyDistanceKm?: number;
  totalDistanceKm?: number;
  isSelf?: boolean;
  isBenchmark?: boolean;
}

export type RunSyncStatus = 'synced' | 'pending' | 'local';

export type RunActivityType = 'running' | 'cycling' | 'walking' | 'driving' | 'other';

export interface RunRecord {
  id: string;
  title: string;
  dateIso: string;
  updatedAtIso?: string;
  activityType?: RunActivityType;
  targetKm: number | null;
  goal?: RunGoalConfig | null;
  goalCompleted?: boolean;
  distanceKm: number;
  verifiedDistanceKm?: number;
  pointsAwarded?: number;
  runPointsAwarded?: number;
  streakBonusAwarded?: number;
  integritySeal?: string;
  durationSec: number;
  movingDurationSec?: number;
  totalElapsedSec?: number;
  avgPaceSecPerKm: number | null;
  bestSplitPaceSecPerKm: number | null;
  calories?: number;
  splits: SplitRecord[];
  splits500m?: SplitRecord[];
  route: Array<[number, number]>;
  routeElevations?: Array<number | null>;
  filterStats: FilterStats;
  syncStatus?: RunSyncStatus;
}
