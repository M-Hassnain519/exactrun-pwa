import type { RankTier, WeekDayKey } from './run';

export interface AthletePrivacySettings {
  username: string | null;
  displayName: string;
  bio: string;
  isPublic: boolean;
  showDistance: boolean;
  showRuns: boolean;
  showPBs: boolean;
  showSummaries: boolean;
  showAchievements: boolean;
  optInLeaderboard: boolean;
  updatedAtIso?: string;
}

export interface PublicAthleteStats {
  totalRuns?: number;
  totalDistanceKm?: number;
  currentStreakDays?: number;
  longestRunKm?: number | null;
  rankTier?: RankTier;
  best1kmSec?: number | null;
  best2kmSec?: number | null;
  best5kmSec?: number | null;
  weeklyDistanceKm?: number;
  weeklyRunsCount?: number;
  monthlyDistanceKm?: number;
  monthlyRunsCount?: number;
  unlockedBadgeIds?: string[];
}

/**
 * UI-safe public athlete profile model.
 * Intentionally excludes email, phone, account UID, GPS routes, and home locations.
 */
export interface PublicAthleteProfile {
  username: string;
  displayName: string;
  bio: string;
  isPublic: boolean;
  showDistance: boolean;
  showRuns: boolean;
  showPBs: boolean;
  showSummaries: boolean;
  showAchievements: boolean;
  optInLeaderboard: boolean;
  stats: PublicAthleteStats;
  followerCount: number;
  followingCount: number;
  updatedAtIso?: string;
  isSelf?: boolean;
}

export interface FollowSummaryItem {
  username: string;
  displayName: string;
  isPublic: boolean;
}

export type ChallengeMetric = 'distance_km' | 'runs_count' | 'active_days' | 'runs_2km_plus';

export interface WeeklyChallengeProgress {
  id: string;
  title: string;
  description: string;
  metric: ChallengeMetric;
  target: number;
  current: number;
  unit: string;
  progressPct: number;
  completed: boolean;
}

export type BadgeCategory = 'distance' | 'consistency' | 'speed' | 'milestone';

export interface AchievementBadge {
  id: string;
  title: string;
  description: string;
  category: BadgeCategory;
  thresholdLabel: string;
  unlocked: boolean;
  currentLabel: string;
  progressPct: number;
}

export interface PersonalMilestoneItem {
  id: string;
  label: string;
  valueLabel: string;
  detail: string;
  achieved: boolean;
}

export interface ShareableAchievementPayload {
  kind: 'badge' | 'challenge' | 'milestone';
  title: string;
  subtitle: string;
  metricLabel: string;
  metricValue: string;
  badgeTag: string;
  achievedDateLabel?: string;
}

export type CustomWorkoutCategory = 'intervals' | 'run_walk' | 'tempo' | 'race_prep';
export type IntervalUnit = 'meters' | 'seconds';

export interface CustomWorkout {
  id: string;
  title: string;
  category: CustomWorkoutCategory;
  rounds: number;
  workValue: number;
  workUnit: IntervalUnit;
  recoveryValue: number;
  recoveryUnit: IntervalUnit;
  targetPaceSecPerKm: number | null;
  warmupMin: number;
  cooldownMin: number;
  notes: string;
  isTemplate?: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface WorkoutPreviewStep {
  label: string;
  detail: string;
  kind: 'warmup' | 'work' | 'recovery' | 'cooldown';
}

export interface WorkoutPreviewResult {
  steps: WorkoutPreviewStep[];
  estimatedMinutes: number;
  estimatedDistanceKm: number | null;
  workToRestLabel: string;
  ageGuidance: string;
  recoveryNote: string;
  recommendedDaysPerWeek: string;
}

export interface SchedulePlacementConfirmation {
  workout: CustomWorkout;
  day: WeekDayKey;
}
