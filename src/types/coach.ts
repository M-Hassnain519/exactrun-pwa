import type { RankTier, RunnerGender, WeekDayKey } from './run';

export type CoachTab = 'chat' | 'planner' | 'plans';

export type CoachMessageRole = 'user' | 'assistant';

export interface CoachMessage {
  id: string;
  role: CoachMessageRole;
  text: string;
  createdAtIso: string;
  category?: 'intro' | 'chat' | 'analysis' | 'checkin' | 'plan_notice' | 'error';
  safetyFlag?: boolean;
  offTopicRedirect?: boolean;
  usedRecordedData?: boolean;
  detectedLanguage?: string;
  assessmentReadyForPlan?: boolean;
  suggestedReplies?: string[];
  deliveryStatus?: 'sent' | 'failed';
}

export type CoachPlanPeriod = 'daily' | 'weekly' | 'monthly';
export type CoachExperienceLevel = 'beginner' | 'intermediate' | 'advanced';
export type CoachGoalDistance = '1km' | '2km' | '5km' | '10km' | 'general';

export type CoachWorkoutFormat =
  | 'continuous'
  | 'run_walk'
  | 'distance_intervals'
  | 'time_rounds'
  | 'tempo'
  | 'speed'
  | 'easy_aerobic'
  | 'recovery'
  | 'assessment'
  | 'rest';

export type CoachProgressionDecision =
  | 'establish_baseline'
  | 'progress'
  | 'maintain'
  | 'reduce';

export interface CoachIntakeInput {
  period: CoachPlanPeriod;
  experience: CoachExperienceLevel;
  goalDistance: CoachGoalDistance;
  goalNote: string;
  comfortableAbility: string;
  longestComfortableRun?: string;
  preferredStyle?: string;
  preferredLanguage?: string;
  availableDays: WeekDayKey[];
  availableMinutesPerSession: number;
  injuriesOrLimitations: string;
}

export type CoachSessionStatus = 'upcoming' | 'completed' | 'skipped';

export type CoachWorkoutKind =
  | 'easy'
  | 'intervals'
  | 'tempo'
  | 'speed'
  | 'long'
  | 'recovery'
  | 'assessment'
  | 'rest';

export interface CoachPlanSession {
  id: string;
  weekNumber: number;
  day: WeekDayKey;
  title: string;
  workoutType: CoachWorkoutKind;
  workoutFormat?: CoachWorkoutFormat;
  roundsSummary?: string | null;
  durationMin: number;
  distanceKm: number | null;
  effortGuidance: string;
  warmup: string;
  mainSet: string;
  cooldown: string;
  status: CoachSessionStatus;
  completedAtIso?: string | null;
  completedDateKey?: string | null;
  perceivedDifficulty?: number | null; // 1–10 RPE
  feedbackNote?: string | null;
}

export type CoachPlanStatus = 'draft' | 'approved' | 'rejected';

export interface CoachTrainingPlan {
  id: string;
  title: string;
  summary: string;
  period: CoachPlanPeriod;
  experience: CoachExperienceLevel;
  goalDistance: CoachGoalDistance;
  progressionDecision?: CoachProgressionDecision;
  progressionReason?: string;
  progressionNote: string;
  safetyNote: string;
  language?: string;
  basedOnRecordedData: boolean;
  availableDays: WeekDayKey[];
  availableMinutesPerSession: number;
  status: CoachPlanStatus;
  createdAtIso: string;
  updatedAtIso: string;
  sessions: CoachPlanSession[];
}

export interface CoachProgressionSummary {
  totalPlannedSessions: number;
  completedSessions: number;
  skippedSessions: number;
  averageRpe: number | null;
  latestFeedbackNote: string | null;
  latestOutcome: CoachSessionStatus | null;
}

export interface CoachAdaptiveProposal {
  summary: string;
  sessionId: string;
  sessionTitle: string;
  suggestedDurationMin?: number | null;
  suggestedDistanceKm?: number | null;
  suggestedEffortGuidance?: string | null;
  suggestedWorkoutType?: CoachWorkoutKind | null;
  rationale: string;
}

export interface CoachCheckInResponse {
  feedback: string;
  safetyAlert: boolean;
  progressionDecision?: CoachProgressionDecision;
  followUpQuestion: string | null;
  proposal: CoachAdaptiveProposal | null;
}

export interface CoachRunSummaryItem {
  dateIso: string;
  title: string;
  distanceKm: number;
  durationSec: number;
  avgPaceSecPerKm: number | null;
  mode: string;
  goalCompleted: boolean;
}

export interface CoachRunContextSummary {
  dataSource: 'recorded_exactrun';
  totalRuns: number;
  totalDistanceKm: number;
  totalDurationSec: number;
  avgPaceSecPerKm: number | null;
  longestRunKm: number | null;
  currentStreakDays: number;
  maxStreakDays: number;
  rankTier: RankTier;
  runsLast7Days: number;
  distanceLast7DaysKm: number;
  runsLast30Days: number;
  distanceLast30DaysKm: number;
  personalBests: {
    best1kmSec: number | null;
    best2kmSec: number | null;
    best5kmSec: number | null;
    longestRunKm: number | null;
  };
  profileMetrics: {
    age: number | null;
    weightKg: number;
    heightCm: number;
    gender: RunnerGender;
  };
  recentRuns: CoachRunSummaryItem[];
  trends?: {
    currentWeekDistanceKm: number;
    previousWeekDistanceKm: number;
    weekDeltaKm: number;
    paceTrendDirection: 'improving' | 'steady' | 'slower' | 'insufficient_data';
    paceTrendDeltaSecPerKm: number | null;
    activeDaysLast30: number;
    fastestKmSplitSec: number | null;
  };
}

export interface CoachServerStatus {
  configured: boolean;
  model: string;
  maxRequestsPerWindow: number;
  quotaAvailable?: boolean;
}
