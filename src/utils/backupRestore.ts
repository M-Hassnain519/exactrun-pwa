import type { CoachMessage, CoachTrainingPlan } from '../types/coach';
import type { AthletePrivacySettings, CustomWorkout } from '../types/community';
import type { RunnerProfile, RunRecord, RunSyncStatus, WeeklySchedule } from '../types/run';
import {
  DEFAULT_ATHLETE_PRIVACY,
  sanitizeBio,
  sanitizeDisplayName,
  USERNAME_REGEX,
} from './community';
import { mergeImportedRuns, parseAndValidateImportedRunsJson } from './runExport';
import { sanitizeRunRecord } from './storage';
import { sanitizeWeeklySchedule, isPlaceholderWeeklySchedule } from './weeklySchedule';
import { validateCustomWorkout } from './workoutBuilder';

export const MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024; // 5 MB safety ceiling
const MAX_RESTORE_RUNS = 2000;
const MAX_RESTORE_PLANS = 12;
const MAX_RESTORE_WORKOUTS = 20;
const MAX_RESTORE_MESSAGES = 60;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_DAYS = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const VALID_PERIODS = new Set(['daily', 'weekly', 'monthly']);
const VALID_LEVELS = new Set(['beginner', 'intermediate', 'advanced']);
const VALID_GOALS = new Set(['1km', '2km', '5km', '10km', 'general']);
const VALID_SESSION_STATUS = new Set(['upcoming', 'completed', 'skipped']);

export type BackupFormatKind = 'exactrun-v2' | 'exactrun-v1-runs';

export interface ParsedExactRunBackup {
  format: BackupFormatKind;
  exportedAtIso: string | null;
  backupUid: string | null;
  runs: RunRecord[];
  skippedRunCount: number;
  profile: RunnerProfile | null;
  weeklySchedule: WeeklySchedule | null;
  coachPlans: CoachTrainingPlan[];
  skippedPlanCount: number;
  coachChatHistory: CoachMessage[];
  customWorkouts: CustomWorkout[];
  skippedWorkoutCount: number;
  athletePrivacy: AthletePrivacySettings | null;
}

export interface BackupRestoreSelection {
  restoreRuns: boolean;
  restoreProfile: boolean;
  restoreScheduleAndPlans: boolean;
  restoreCustomWorkouts: boolean;
  restoreCoachChat: boolean;
  restorePrivacy: boolean;
}

export interface BackupRestorePreview {
  runsToAdd: number;
  runsToUpdate: number;
  runsSkippedDuplicates: number;
  plansToAdd: number;
  plansToUpdate: number;
  workoutsToAdd: number;
  workoutsToUpdate: number;
  hasAccountMismatch: boolean;
  mismatchLabel: string | null;
}

export interface BackupRestoreCurrentState {
  runs: RunRecord[];
  profile: RunnerProfile;
  coachPlans: CoachTrainingPlan[];
  weeklySchedule: WeeklySchedule | null;
  customWorkouts: CustomWorkout[];
  coachChatHistory: CoachMessage[];
  athletePrivacy: AthletePrivacySettings;
}

export interface BackupRestoreResult {
  runs: RunRecord[];
  profile: RunnerProfile;
  coachPlans: CoachTrainingPlan[];
  weeklySchedule: WeeklySchedule | null;
  customWorkouts: CustomWorkout[];
  coachChatHistory: CoachMessage[];
  athletePrivacy: AthletePrivacySettings;
  addedRuns: number;
  updatedRuns: number;
  addedPlans: number;
  updatedPlans: number;
  addedWorkouts: number;
  updatedWorkouts: number;
  restoredProfile: boolean;
  restoredSchedule: boolean;
  restoredChat: boolean;
  restoredPrivacy: boolean;
}

function isSafeUid(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(raw);
}

function isSafeId(raw: unknown): raw is string {
  return (
    typeof raw === 'string' &&
    !FORBIDDEN_KEYS.has(raw) &&
    /^[a-zA-Z0-9_-]{1,80}$/.test(raw)
  );
}

function sanitizeProfileCandidate(raw: unknown): RunnerProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Partial<RunnerProfile>;
  if (
    typeof obj.weightKg !== 'number' ||
    !Number.isFinite(obj.weightKg) ||
    obj.weightKg < 20 ||
    obj.weightKg > 350
  ) {
    return null;
  }
  if (
    typeof obj.heightCm !== 'number' ||
    !Number.isFinite(obj.heightCm) ||
    obj.heightCm < 80 ||
    obj.heightCm > 260
  ) {
    return null;
  }
  const age =
    typeof obj.age === 'number' && Number.isFinite(obj.age) && obj.age >= 10 && obj.age <= 120
      ? Math.round(obj.age)
      : null;
  const gender =
    obj.gender === 'female' || obj.gender === 'male' || obj.gender === 'other'
      ? obj.gender
      : 'unspecified';
  return {
    age,
    weightKg: Number(obj.weightKg.toFixed(1)),
    heightCm: Math.round(obj.heightCm),
    gender,
  };
}

function sanitizeCoachPlanCandidate(raw: unknown): CoachTrainingPlan | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const p = raw as Partial<CoachTrainingPlan>;
  if (!isSafeId(p.id)) return null;
  if (typeof p.title !== 'string' || !p.title.trim()) return null;
  if (!Array.isArray(p.sessions)) return null;

  const sessions = p.sessions
    .slice(0, 28)
    .filter((s) => {
      if (!s || typeof s !== 'object') return false;
      return isSafeId(s.id) && typeof s.title === 'string' && VALID_DAYS.has(s.day);
    })
    .map((s) => ({
      ...s,
      id: s.id,
      weekNumber:
        typeof s.weekNumber === 'number' && Number.isFinite(s.weekNumber)
          ? Math.max(1, Math.min(12, Math.round(s.weekNumber)))
          : 1,
      title: s.title.trim().slice(0, 80),
      durationMin:
        typeof s.durationMin === 'number' && Number.isFinite(s.durationMin)
          ? Math.max(0, Math.min(240, Math.round(s.durationMin)))
          : 0,
      distanceKm:
        typeof s.distanceKm === 'number' && Number.isFinite(s.distanceKm) && s.distanceKm >= 0
          ? Number(Math.min(100, s.distanceKm).toFixed(2))
          : null,
      effortGuidance: String(s.effortGuidance || '').slice(0, 140),
      warmup: String(s.warmup || '').slice(0, 220),
      mainSet: String(s.mainSet || '').slice(0, 320),
      cooldown: String(s.cooldown || '').slice(0, 220),
      status: VALID_SESSION_STATUS.has(s.status) ? s.status : ('upcoming' as const),
    }));

  const nowIso = new Date().toISOString();
  const createdAtIso =
    typeof p.createdAtIso === 'string' && Number.isFinite(new Date(p.createdAtIso).getTime())
      ? new Date(p.createdAtIso).toISOString()
      : nowIso;
  const updatedAtIso =
    typeof p.updatedAtIso === 'string' && Number.isFinite(new Date(p.updatedAtIso).getTime())
      ? new Date(p.updatedAtIso).toISOString()
      : createdAtIso;

  return {
    id: p.id,
    title: p.title.trim().slice(0, 100),
    summary: String(p.summary || '').slice(0, 400),
    period: VALID_PERIODS.has(String(p.period)) ? p.period! : 'weekly',
    experience: VALID_LEVELS.has(String(p.experience)) ? p.experience! : 'beginner',
    goalDistance: VALID_GOALS.has(String(p.goalDistance)) ? p.goalDistance! : 'general',
    progressionNote: String(p.progressionNote || '').slice(0, 360),
    safetyNote: String(p.safetyNote || '').slice(0, 360),
    basedOnRecordedData: Boolean(p.basedOnRecordedData),
    availableDays: Array.isArray(p.availableDays)
      ? Array.from(new Set(p.availableDays.filter((d) => VALID_DAYS.has(d))))
      : [],
    availableMinutesPerSession:
      typeof p.availableMinutesPerSession === 'number' &&
      Number.isFinite(p.availableMinutesPerSession)
        ? Math.min(180, Math.max(15, Math.round(p.availableMinutesPerSession)))
        : 35,
    status: p.status === 'draft' ? 'draft' : 'approved',
    createdAtIso,
    updatedAtIso,
    sessions,
  };
}

function sanitizeCoachMessageCandidate(raw: unknown): CoachMessage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Partial<CoachMessage>;
  if (!isSafeId(m.id)) return null;
  if (m.role !== 'user' && m.role !== 'assistant') return null;
  if (typeof m.text !== 'string' || !m.text.trim()) return null;
  const createdAtIso =
    typeof m.createdAtIso === 'string' && Number.isFinite(new Date(m.createdAtIso).getTime())
      ? new Date(m.createdAtIso).toISOString()
      : new Date().toISOString();
  return {
    id: m.id,
    role: m.role,
    text: m.text.slice(0, 4000),
    createdAtIso,
    category: m.category,
  };
}

function sanitizePrivacyCandidate(raw: unknown): AthletePrivacySettings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const p = raw as Partial<AthletePrivacySettings>;
  const username =
    typeof p.username === 'string' && USERNAME_REGEX.test(p.username) ? p.username : null;
  return {
    ...DEFAULT_ATHLETE_PRIVACY,
    username,
    displayName: sanitizeDisplayName(String(p.displayName || 'Runner'), 'Runner'),
    bio: sanitizeBio(String(p.bio || '')),
    // Preserve explicit private-by-default unless backup had both username + isPublic === true
    isPublic: Boolean(username && p.isPublic === true),
    showDistance: p.showDistance !== false,
    showRuns: p.showRuns !== false,
    showPBs: p.showPBs !== false,
    showSummaries: p.showSummaries !== false,
    showAchievements: p.showAchievements !== false,
    optInLeaderboard: p.optInLeaderboard === true,
    updatedAtIso:
      typeof p.updatedAtIso === 'string' && Number.isFinite(new Date(p.updatedAtIso).getTime())
        ? new Date(p.updatedAtIso).toISOString()
        : undefined,
  };
}

export function parseAndValidateExactRunBackup(
  rawText: string
): { backup: ParsedExactRunBackup; error?: undefined } | { backup?: undefined; error: string } {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { error: 'Backup file is empty.' };
  }
  if (rawText.length > MAX_BACKUP_FILE_BYTES) {
    return { error: 'Backup file exceeds the 5 MB safety limit.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { error: 'Could not read JSON file. Choose a valid ExactRun backup.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { error: 'Invalid backup format. Expected an ExactRun JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;

  // Support legacy runs-only exactrun-backup-v1 schema
  if (obj.schema === 'exactrun-backup-v1') {
    const legacy = parseAndValidateImportedRunsJson(rawText);
    if (legacy.error) {
      return { error: legacy.error };
    }
    return {
      backup: {
        format: 'exactrun-v1-runs',
        exportedAtIso:
          typeof obj.exportedAtIso === 'string' && Number.isFinite(new Date(obj.exportedAtIso).getTime())
            ? new Date(obj.exportedAtIso).toISOString()
            : null,
        backupUid: null,
        runs: legacy.validRuns.slice(0, MAX_RESTORE_RUNS),
        skippedRunCount: legacy.skippedCount,
        profile: null,
        weeklySchedule: null,
        coachPlans: [],
        skippedPlanCount: 0,
        coachChatHistory: [],
        customWorkouts: [],
        skippedWorkoutCount: 0,
        athletePrivacy: null,
      },
    };
  }

  // Validate full schemaVersion: 2 ExactRun backup
  if (obj.app !== 'ExactRun' || obj.schemaVersion !== 2) {
    return {
      error: 'Unsupported backup schema. Export a backup JSON file from ExactRun first.',
    };
  }

  const exportedAtIso =
    typeof obj.exportedAtIso === 'string' && Number.isFinite(new Date(obj.exportedAtIso).getTime())
      ? new Date(obj.exportedAtIso).toISOString()
      : null;
  const backupUid = isSafeUid(obj.uid) ? obj.uid : null;

  // Runs (sanitized via strict validator)
  const validRuns: RunRecord[] = [];
  let skippedRunCount = 0;
  if (Array.isArray(obj.runs)) {
    for (const candidate of obj.runs.slice(0, MAX_RESTORE_RUNS)) {
      const safe = sanitizeRunRecord(candidate);
      if (safe && isSafeId(safe.id)) {
        validRuns.push(safe);
      } else {
        skippedRunCount += 1;
      }
    }
  } else if (obj.runs !== undefined) {
    return { error: 'Backup contains an invalid "runs" field.' };
  }

  const profile = sanitizeProfileCandidate(obj.profile);

  let weeklySchedule: WeeklySchedule | null = null;
  if (obj.weeklySchedule && typeof obj.weeklySchedule === 'object') {
    if (!isPlaceholderWeeklySchedule(obj.weeklySchedule)) {
      weeklySchedule = sanitizeWeeklySchedule(obj.weeklySchedule);
    }
  }

  const coachPlans: CoachTrainingPlan[] = [];
  let skippedPlanCount = 0;
  if (Array.isArray(obj.coachPlans)) {
    for (const candidate of obj.coachPlans.slice(0, MAX_RESTORE_PLANS)) {
      const safe = sanitizeCoachPlanCandidate(candidate);
      if (safe) {
        coachPlans.push(safe);
      } else {
        skippedPlanCount += 1;
      }
    }
  }

  const coachChatHistory: CoachMessage[] = [];
  if (Array.isArray(obj.coachChatHistory)) {
    for (const candidate of obj.coachChatHistory.slice(-MAX_RESTORE_MESSAGES)) {
      const safe = sanitizeCoachMessageCandidate(candidate);
      if (safe) coachChatHistory.push(safe);
    }
  }

  const customWorkouts: CustomWorkout[] = [];
  let skippedWorkoutCount = 0;
  if (Array.isArray(obj.customWorkouts)) {
    for (const candidate of obj.customWorkouts.slice(0, MAX_RESTORE_WORKOUTS)) {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        skippedWorkoutCount += 1;
        continue;
      }
      const checked = validateCustomWorkout(candidate as Partial<CustomWorkout>);
      if (checked.valid) {
        customWorkouts.push(checked.workout);
      } else {
        skippedWorkoutCount += 1;
      }
    }
  }

  const athletePrivacy = sanitizePrivacyCandidate(obj.athletePrivacy);

  const hasAnyData =
    validRuns.length > 0 ||
    profile !== null ||
    weeklySchedule !== null ||
    coachPlans.length > 0 ||
    coachChatHistory.length > 0 ||
    customWorkouts.length > 0 ||
    athletePrivacy !== null;

  if (!hasAnyData) {
    return { error: 'This backup file contains no valid ExactRun records to restore.' };
  }

  return {
    backup: {
      format: 'exactrun-v2',
      exportedAtIso,
      backupUid,
      runs: validRuns,
      skippedRunCount,
      profile,
      weeklySchedule,
      coachPlans,
      skippedPlanCount,
      coachChatHistory,
      customWorkouts,
      skippedWorkoutCount,
      athletePrivacy,
    },
  };
}

function mergeByUpdatedAt<T extends { id: string; updatedAtIso: string }>(
  existing: T[],
  incoming: T[],
  maxItems: number
): { merged: T[]; added: number; updated: number } {
  const byId = new Map<string, T>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  let added = 0;
  let updated = 0;
  for (const item of incoming) {
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      added += 1;
      continue;
    }
    const prevMs = new Date(prev.updatedAtIso).getTime() || 0;
    const nextMs = new Date(item.updatedAtIso).getTime() || 0;
    if (nextMs > prevMs) {
      byId.set(item.id, item);
      updated += 1;
    }
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => (new Date(b.updatedAtIso).getTime() || 0) - (new Date(a.updatedAtIso).getTime() || 0))
    .slice(0, maxItems);
  return { merged, added, updated };
}

export function computeBackupRestorePreview(
  backup: ParsedExactRunBackup,
  current: BackupRestoreCurrentState,
  activeUid: string | null
): BackupRestorePreview {
  const runMerge = mergeImportedRuns(current.runs, backup.runs, activeUid ? 'pending' : 'local');
  const planMerge = mergeByUpdatedAt(
    current.coachPlans,
    backup.coachPlans.filter((p) => p.status === 'approved'),
    MAX_RESTORE_PLANS
  );
  const workoutMerge = mergeByUpdatedAt(
    current.customWorkouts,
    backup.customWorkouts,
    MAX_RESTORE_WORKOUTS
  );

  let hasAccountMismatch = false;
  let mismatchLabel: string | null = null;

  if (backup.backupUid && activeUid && backup.backupUid !== activeUid) {
    hasAccountMismatch = true;
    mismatchLabel =
      'This backup was exported from a different signed-in account. Restoring will merge selected items into your current account only and will not touch the other account.';
  } else if (backup.backupUid && !activeUid) {
    hasAccountMismatch = true;
    mismatchLabel =
      'This backup was exported from a signed-in account, and you are currently in Guest Mode. Restored items will be saved locally only.';
  } else if (!backup.backupUid && activeUid && backup.format === 'exactrun-v2') {
    hasAccountMismatch = true;
    mismatchLabel =
      'This backup was exported from Guest Mode. Restored items will be merged into your current signed-in account.';
  }

  return {
    runsToAdd: runMerge.addedCount,
    runsToUpdate: runMerge.updatedCount,
    runsSkippedDuplicates: runMerge.skippedDuplicates,
    plansToAdd: planMerge.added,
    plansToUpdate: planMerge.updated,
    workoutsToAdd: workoutMerge.added,
    workoutsToUpdate: workoutMerge.updated,
    hasAccountMismatch,
    mismatchLabel,
  };
}

export function buildDefaultRestoreSelection(
  backup: ParsedExactRunBackup
): BackupRestoreSelection {
  return {
    restoreRuns: backup.runs.length > 0,
    restoreProfile: false, // Opt-in to avoid overwriting current measurements unexpectedly
    restoreScheduleAndPlans: backup.coachPlans.length > 0 || backup.weeklySchedule !== null,
    restoreCustomWorkouts: backup.customWorkouts.length > 0,
    restoreCoachChat: false, // Opt-in to preserve active chat thread by default
    restorePrivacy: false, // Opt-in so privacy settings never widen accidentally
  };
}

export function applyBackupRestore(
  backup: ParsedExactRunBackup,
  selection: BackupRestoreSelection,
  current: BackupRestoreCurrentState,
  activeUid: string | null
): BackupRestoreResult {
  const defaultSyncStatus: RunSyncStatus = activeUid ? 'pending' : 'local';

  let nextRuns = current.runs;
  let addedRuns = 0;
  let updatedRuns = 0;
  if (selection.restoreRuns && backup.runs.length > 0) {
    const merged = mergeImportedRuns(current.runs, backup.runs, defaultSyncStatus);
    nextRuns = merged.mergedRuns;
    addedRuns = merged.addedCount;
    updatedRuns = merged.updatedCount;
  }

  let nextPlans = current.coachPlans;
  let nextSchedule = current.weeklySchedule;
  let addedPlans = 0;
  let updatedPlans = 0;
  let restoredSchedule = false;

  if (selection.restoreScheduleAndPlans) {
    if (backup.coachPlans.length > 0) {
      const merged = mergeByUpdatedAt(
        current.coachPlans,
        backup.coachPlans.filter((p) => p.status === 'approved'),
        MAX_RESTORE_PLANS
      );
      nextPlans = merged.merged;
      addedPlans = merged.added;
      updatedPlans = merged.updated;
      restoredSchedule = true;
    }
    if (backup.weeklySchedule && !current.weeklySchedule) {
      nextSchedule = backup.weeklySchedule;
      restoredSchedule = true;
    }
  }

  let nextWorkouts = current.customWorkouts;
  let addedWorkouts = 0;
  let updatedWorkouts = 0;
  if (selection.restoreCustomWorkouts && backup.customWorkouts.length > 0) {
    const merged = mergeByUpdatedAt(
      current.customWorkouts,
      backup.customWorkouts,
      MAX_RESTORE_WORKOUTS
    );
    nextWorkouts = merged.merged;
    addedWorkouts = merged.added;
    updatedWorkouts = merged.updated;
  }

  const restoredProfile = Boolean(selection.restoreProfile && backup.profile);
  const nextProfile = restoredProfile && backup.profile ? backup.profile : current.profile;

  const restoredChat = Boolean(selection.restoreCoachChat && backup.coachChatHistory.length > 0);
  const nextChat = restoredChat ? backup.coachChatHistory : current.coachChatHistory;

  const restoredPrivacy = Boolean(selection.restorePrivacy && backup.athletePrivacy);
  const nextPrivacy =
    restoredPrivacy && backup.athletePrivacy
      ? {
          ...backup.athletePrivacy,
          // Never auto-enable public visibility or leaderboard opt-in silently from an imported backup
          isPublic: current.athletePrivacy.isPublic ? backup.athletePrivacy.isPublic : false,
          optInLeaderboard: current.athletePrivacy.optInLeaderboard
            ? backup.athletePrivacy.optInLeaderboard
            : false,
        }
      : current.athletePrivacy;

  return {
    runs: nextRuns,
    profile: nextProfile,
    coachPlans: nextPlans,
    weeklySchedule: nextSchedule,
    customWorkouts: nextWorkouts,
    coachChatHistory: nextChat,
    athletePrivacy: nextPrivacy,
    addedRuns,
    updatedRuns,
    addedPlans,
    updatedPlans,
    addedWorkouts,
    updatedWorkouts,
    restoredProfile,
    restoredSchedule,
    restoredChat,
    restoredPrivacy,
  };
}
