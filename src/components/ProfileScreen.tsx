import { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Award,
  Check,
  ChevronRight,
  Crown,
  FileText,
  Flame,
  Medal,
  PlayCircle,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import {
  GamificationState,
  RankTier,
  RunnerGender,
  RunnerProfile,
  RunRecord,
  WeeklySchedule,
} from '../types/run';
import type { CoachMessage, CoachPlanPeriod, CoachTrainingPlan } from '../types/coach';
import type { AthletePrivacySettings, CustomWorkout } from '../types/community';
import type { WeekDayKey } from '../types/run';
import type {
  BackupRestoreSelection,
  ParsedExactRunBackup,
} from '../utils/backupRestore';
import { RewardedAdCompletionResult } from '../utils/adService';
import { PersonalBestSummary } from '../utils/personalBests';
import {
  calculateBMI,
  calculateRunCalories,
  cmToFeetInches,
  feetInchesToCm,
} from '../utils/profile';
import AdsterraBanner300x250 from './AdsterraBanner300x250';
import { BackupRestoreCard } from './BackupRestoreCard';
import { CloudSyncStrip, SyncNotice } from './CloudSyncStrip';
import { PersonalBestsSection } from './PersonalBestsSection';
import { PrivacyTermsModal } from './PrivacyTermsModal';
import { PublicProfilePrivacyCard } from './PublicProfilePrivacyCard';
import { RewardedAdCard } from './RewardedAdCard';
import { WeeklyScheduleCard } from './WeeklyScheduleCard';
import { WorkoutBuilderCard } from './WorkoutBuilderCard';
import {
  BadgeTone,
  Button,
  Card,
  Divider,
  InfoChip,
  Input,
  SectionHeader,
  SegmentedControl,
  StatusBadge,
  ToggleButton,
} from './ui';

interface ProfileScreenProps {
  profile: RunnerProfile;
  onSaveProfile: (profile: RunnerProfile) => void;
  gamification: GamificationState;
  personalBests: PersonalBestSummary;
  streakFreezeEnabled: boolean;
  streakFreezeUsedThisWeek: boolean;
  streakFreezeRestDayKey: string | null;
  onToggleStreakFreeze: () => void;
  onRewardedAdClaimed: (result: RewardedAdCompletionResult) => void;
  authReady: boolean;
  user: User | null;
  isSyncing: boolean;
  pendingSyncCount?: number;
  quarantinedSyncCount?: number;
  authError: string | null;
  syncNotice?: SyncNotice | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow?: () => void;
  onExportBackup?: () => void;
  onDiscardFailedSyncItems?: () => void;
  onOpenDemo: () => void;
  isActiveTab?: boolean;
  weeklySchedule: WeeklySchedule | null;
  activePlanPeriod?: CoachPlanPeriod;
  todayDateKey?: string;
  onSaveWeeklySchedule: (schedule: WeeklySchedule) => void;
  athletePrivacy?: AthletePrivacySettings;
  isSavingPrivacy?: boolean;
  onSaveAthletePrivacy?: (next: AthletePrivacySettings) => Promise<void> | void;
  customWorkouts?: CustomWorkout[];
  onSaveCustomWorkout?: (workout: CustomWorkout) => void;
  onDeleteCustomWorkout?: (workoutId: string) => void;
  onStartCustomWorkout?: (workout: CustomWorkout) => void;
  onConfirmWorkoutScheduleDay?: (workout: CustomWorkout, day: WeekDayKey) => void;
  runs?: RunRecord[];
  coachPlans?: CoachTrainingPlan[];
  coachChatHistory?: CoachMessage[];
  onRestoreBackup?: (
    backup: ParsedExactRunBackup,
    selection: BackupRestoreSelection
  ) => void;
}

const GENDER_OPTIONS: Array<{ value: RunnerGender; label: string }> = [
  { value: 'unspecified', label: 'Prefer not to say' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
];

function getTierIcon(tier: RankTier) {
  if (tier.startsWith('Platinum')) {
    return <Crown className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />;
  }
  if (tier.startsWith('Gold')) {
    return <Award className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />;
  }
  return <Medal className="h-3.5 w-3.5 text-amber-700 dark:text-amber-500" />;
}

function getInitials(displayName: string | null, email: string | null): string {
  const source = (displayName || email || '').trim();
  if (!source) return '';
  if (source.includes('@')) {
    return source.charAt(0).toUpperCase();
  }
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase();
}

export function ProfileScreen({
  profile,
  onSaveProfile,
  gamification,
  personalBests,
  streakFreezeEnabled,
  streakFreezeUsedThisWeek,
  streakFreezeRestDayKey,
  onToggleStreakFreeze,
  onRewardedAdClaimed,
  authReady,
  user,
  isSyncing,
  pendingSyncCount = 0,
  quarantinedSyncCount = 0,
  authError,
  syncNotice = null,
  onSignIn,
  onSignOut,
  onSyncNow,
  onExportBackup,
  onDiscardFailedSyncItems,
  onOpenDemo,
  isActiveTab = true,
  weeklySchedule,
  activePlanPeriod,
  todayDateKey,
  onSaveWeeklySchedule,
  athletePrivacy,
  isSavingPrivacy = false,
  onSaveAthletePrivacy,
  customWorkouts = [],
  onSaveCustomWorkout,
  onDeleteCustomWorkout,
  onStartCustomWorkout,
  onConfirmWorkoutScheduleDay,
  runs = [],
  coachPlans = [],
  coachChatHistory = [],
  onRestoreBackup,
}: ProfileScreenProps) {
  const [heightUnit, setHeightUnit] = useState<'cm' | 'ft'>('cm');
  const [ageInput, setAgeInput] = useState<string>(
    profile.age !== null ? String(profile.age) : ''
  );
  const [weightInput, setWeightInput] = useState<string>(
    String(profile.weightKg)
  );
  const [heightCmInput, setHeightCmInput] = useState<string>(
    String(profile.heightCm)
  );
  const initialFtIn = cmToFeetInches(profile.heightCm);
  const [feetInput, setFeetInput] = useState<string>(String(initialFtIn.feet));
  const [inchesInput, setInchesInput] = useState<string>(
    String(initialFtIn.inches)
  );
  const [gender, setGender] = useState<RunnerGender>(profile.gender);
  const [savedNotice, setSavedNotice] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPrivacyTerms, setShowPrivacyTerms] = useState(false);
  const [isRewardModalOpen, setIsRewardModalOpen] = useState(false);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [user?.photoURL]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const parsedWeightRaw = parseFloat(weightInput);
  const weightInvalid =
    weightInput.trim() === '' ||
    Number.isNaN(parsedWeightRaw) ||
    parsedWeightRaw < 20 ||
    parsedWeightRaw > 350;

  const parsedAgeRaw = ageInput.trim() ? parseInt(ageInput, 10) : null;
  const ageInvalid =
    ageInput.trim() !== '' &&
    (parsedAgeRaw === null ||
      Number.isNaN(parsedAgeRaw) ||
      parsedAgeRaw < 10 ||
      parsedAgeRaw > 120);

  const parsedHeightCmRaw = parseFloat(heightCmInput);
  const parsedFeetRaw = parseInt(feetInput, 10);
  const parsedInchesRaw = parseInt(inchesInput, 10);

  const heightInvalid =
    heightUnit === 'cm'
      ? heightCmInput.trim() === '' ||
        Number.isNaN(parsedHeightCmRaw) ||
        parsedHeightCmRaw < 80 ||
        parsedHeightCmRaw > 260
      : Number.isNaN(parsedFeetRaw) ||
        parsedFeetRaw < 2 ||
        parsedFeetRaw > 8 ||
        Number.isNaN(parsedInchesRaw) ||
        parsedInchesRaw < 0 ||
        parsedInchesRaw > 11;

  const liveWeight = Math.min(
    350,
    Math.max(20, Number.isFinite(parsedWeightRaw) ? parsedWeightRaw : profile.weightKg)
  );
  const liveHeightCm =
    heightUnit === 'cm'
      ? Math.min(
          260,
          Math.max(80, Number.isFinite(parsedHeightCmRaw) ? parsedHeightCmRaw : profile.heightCm)
        )
      : feetInchesToCm(
          Number.isFinite(parsedFeetRaw) ? parsedFeetRaw : 5,
          Number.isFinite(parsedInchesRaw) ? parsedInchesRaw : 0
        );

  const trimmedAge = ageInput.trim();
  const parsedAgeNumber = trimmedAge !== '' ? Number(trimmedAge) : null;
  const hasValidNumericAge =
    !ageInvalid &&
    parsedAgeRaw !== null &&
    parsedAgeNumber !== null &&
    Number.isFinite(parsedAgeNumber) &&
    parsedAgeNumber >= 10 &&
    parsedAgeNumber <= 120;
  const isAdultAge = hasValidNumericAge && parsedAgeNumber >= 20;
  const isUnder20Age = hasValidNumericAge && parsedAgeNumber < 20;

  const bmi = calculateBMI(liveWeight, liveHeightCm);
  const bmiMarkerPct = Math.min(
    96,
    Math.max(4, ((bmi.value - 15) / 20) * 100)
  );

  const bmiBadgeTone: BadgeTone =
    bmi.category === 'Normal'
      ? 'success'
      : bmi.category === 'Underweight'
        ? 'info'
        : bmi.category === 'Overweight'
          ? 'warning'
          : 'error';

  const previewProfile: RunnerProfile = {
    age:
      parsedAgeRaw !== null && !Number.isNaN(parsedAgeRaw)
        ? Math.min(120, Math.max(10, parsedAgeRaw))
        : null,
    weightKg: liveWeight,
    heightCm: liveHeightCm,
    gender,
  };
  const sample5kCalories = calculateRunCalories(5, 1500, previewProfile);

  const handleUnitSwitch = (nextUnit: 'cm' | 'ft') => {
    if (nextUnit === heightUnit) return;
    if (nextUnit === 'ft') {
      const { feet, inches } = cmToFeetInches(liveHeightCm);
      setFeetInput(String(feet));
      setInchesInput(String(inches));
    } else {
      setHeightCmInput(String(liveHeightCm));
    }
    setHeightUnit(nextUnit);
    setFormError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (weightInvalid) {
      setFormError('Enter a weight between 20 and 350 kg.');
      return;
    }
    if (ageInvalid) {
      setFormError('Age must be between 10 and 120, or left blank.');
      return;
    }
    if (heightInvalid) {
      setFormError(
        heightUnit === 'cm'
          ? 'Enter a height between 80 and 260 cm.'
          : 'Enter a height between 2–8 ft and 0–11 in.'
      );
      return;
    }

    setFormError(null);
    onSaveProfile(previewProfile);
    setSavedNotice(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedNotice(false);
    }, 2400);
  };

  const displayName = user
    ? user.displayName || user.email || 'Signed-In Runner'
    : 'Guest Runner';
  const showEmailSub = Boolean(
    user?.email && user.displayName && user.displayName !== user.email
  );
  const initials = user ? getInitials(user.displayName, user.email) : '';
  const showAvatarImg = Boolean(user?.photoURL && !avatarLoadFailed);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Page Title */}
      <div>
        <h1 className="er-screen-title">Profile</h1>
        <p className="mt-1 text-sm text-er-muted">
          Account, body metrics, personal bests, and preferences.
        </p>
      </div>

      {/* 1. Profile Header Card */}
      <Card as="section" aria-label="Runner profile summary" padding="md" className="sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          {showAvatarImg ? (
            <img
              src={user?.photoURL || ''}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarLoadFailed(true)}
              className="h-16 w-16 shrink-0 rounded-full border border-er-brand-border object-cover sm:h-[72px] sm:w-[72px]"
            />
          ) : (
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-er-brand-border bg-er-brand-soft font-display text-2xl font-bold text-er-brand-soft-fg sm:h-[72px] sm:w-[72px]"
              aria-hidden="true"
            >
              {initials ? initials : <UserIcon className="h-7 w-7" />}
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-display text-2xl leading-tight font-bold text-er-primary sm:text-3xl">
                {displayName}
              </h2>
              <StatusBadge tone={user ? 'success' : 'neutral'}>
                {user ? 'Signed In' : 'Guest Mode'}
              </StatusBadge>
            </div>

            {showEmailSub && (
              <p className="truncate text-xs text-er-muted">{user?.email}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-er-secondary">
              <InfoChip tone="neutral" icon={getTierIcon(gamification.rankTier)}>
                {gamification.rankTier}
              </InfoChip>
              <span aria-hidden="true" className="text-er-border-strong">·</span>
              <span className="font-mono font-semibold tabular-nums">
                {gamification.totalPoints} pts
              </span>
              <span aria-hidden="true" className="text-er-border-strong">·</span>
              <span className="font-mono font-semibold tabular-nums">
                {gamification.currentStreak}d streak
              </span>
              <span aria-hidden="true" className="text-er-border-strong">·</span>
              <span className="font-mono tabular-nums text-er-muted">
                {liveWeight} kg · {liveHeightCm} cm
              </span>
            </div>
          </div>
        </div>
      </Card>

      {/* 2. Account & Cloud Sync */}
      <CloudSyncStrip
        authReady={authReady}
        user={user}
        isSyncing={isSyncing}
        pendingSyncCount={pendingSyncCount}
        quarantinedSyncCount={quarantinedSyncCount}
        authError={authError}
        syncNotice={syncNotice}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
        onSyncNow={onSyncNow}
        onExportBackup={onExportBackup}
        onDiscardFailedSyncItems={onDiscardFailedSyncItems}
      />

      {/* 3. Personal Information & Live BMI / Calorie Card */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <Card
          as="div"
          padding="md"
          className="min-w-0 sm:p-6 lg:col-span-7"
        >
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <SectionHeader
              title="Personal Information"
              description="Used for live BMI and calorie burn estimates."
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                id="profile-weight"
                label="Weight"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={20}
                max={350}
                suffix="kg"
                tabular
                value={weightInput}
                error={weightInvalid ? '20–350 kg' : null}
                onChange={(e) => {
                  setWeightInput(e.target.value);
                  setFormError(null);
                  setSavedNotice(false);
                }}
              />

              <Input
                id="profile-age"
                label="Age (optional)"
                type="number"
                inputMode="numeric"
                min={10}
                max={120}
                placeholder="e.g. 28"
                tabular
                value={ageInput}
                error={ageInvalid ? '10–120 years' : null}
                onChange={(e) => {
                  setAgeInput(e.target.value);
                  setFormError(null);
                  setSavedNotice(false);
                }}
              />
            </div>

            {/* Height with cm / ft-in toggle */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-er-secondary">
                  Height
                </span>
                <SegmentedControl<'cm' | 'ft'>
                  ariaLabel="Height unit"
                  size="sm"
                  value={heightUnit}
                  onChange={handleUnitSwitch}
                  options={[
                    { value: 'cm', label: 'cm' },
                    { value: 'ft', label: 'ft / in' },
                  ]}
                />
              </div>

              {heightUnit === 'cm' ? (
                <Input
                  id="profile-height-cm"
                  aria-label="Height in centimeters"
                  type="number"
                  inputMode="numeric"
                  min={80}
                  max={260}
                  suffix="cm"
                  tabular
                  value={heightCmInput}
                  error={heightInvalid ? '80–260 cm' : null}
                  onChange={(e) => {
                    setHeightCmInput(e.target.value);
                    setFormError(null);
                    setSavedNotice(false);
                  }}
                />
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    id="profile-height-ft"
                    aria-label="Height feet"
                    type="number"
                    inputMode="numeric"
                    min={2}
                    max={8}
                    suffix="ft"
                    tabular
                    value={feetInput}
                    onChange={(e) => {
                      setFeetInput(e.target.value);
                      setFormError(null);
                      setSavedNotice(false);
                    }}
                  />
                  <Input
                    id="profile-height-in"
                    aria-label="Height inches"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={11}
                    suffix="in"
                    tabular
                    value={inchesInput}
                    error={heightInvalid ? '2–8 ft, 0–11 in' : null}
                    onChange={(e) => {
                      setInchesInput(e.target.value);
                      setFormError(null);
                      setSavedNotice(false);
                    }}
                  />
                </div>
              )}
            </div>

            {/* Optional Gender */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-er-secondary">
                Gender (optional)
              </span>
              <div
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                role="radiogroup"
                aria-label="Gender"
              >
                {GENDER_OPTIONS.map((opt) => {
                  const selected = gender === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setGender(opt.value);
                        setSavedNotice(false);
                      }}
                      className={`min-h-[44px] rounded-er-md border px-2.5 py-2 text-center text-xs leading-tight font-semibold transition-colors ${
                        selected
                          ? 'border-er-brand bg-er-brand-soft text-er-brand-soft-fg'
                          : 'border-er-border bg-er-surface-alt text-er-secondary hover:border-er-border-strong hover:text-er-primary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {formError && (
              <p
                className="rounded-er-sm border border-er-error-border bg-er-error-bg px-3 py-2 text-xs font-medium text-er-error-fg"
                role="alert"
              >
                {formError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full sm:w-auto"
              >
                {savedNotice && <Check className="h-4 w-4" aria-hidden="true" />}
                <span>{savedNotice ? 'Profile Saved' : 'Save Profile'}</span>
              </Button>

              {savedNotice && (
                <span className="text-xs font-semibold text-er-success-fg" role="status">
                  Updated for calorie &amp; BMI estimates.
                </span>
              )}
            </div>
          </form>
        </Card>

        {/* Live BMI & Calorie Estimate Card */}
        <Card
          as="section"
          aria-label="Live body metrics"
          padding="md"
          className="space-y-4 sm:p-6 lg:col-span-5"
        >
          <SectionHeader
            title="Body Metrics"
            description="Live preview from your profile values."
          />

          <div>
            <div className="er-label text-er-muted">Body Mass Index (BMI)</div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-5xl leading-none font-bold tabular-nums text-er-primary">
                {bmi.value.toFixed(1)}
              </span>
              {isAdultAge ? (
                <StatusBadge tone={bmiBadgeTone}>{bmi.category}</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">Informational estimate</StatusBadge>
              )}
            </div>

            {isAdultAge ? (
              <div className="mt-4 space-y-2">
                <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-er-surface-muted">
                  <div className="flex h-full w-full">
                    <div className="h-full w-[17.5%] bg-sky-400" />
                    <div className="h-full w-[32.5%] bg-emerald-500" />
                    <div className="h-full w-[25%] bg-amber-400" />
                    <div className="h-full w-[25%] bg-rose-400" />
                  </div>
                  <span
                    className="absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-er-primary ring-2 ring-er-surface"
                    style={{ left: `${bmiMarkerPct}%` }}
                    aria-hidden="true"
                  />
                </div>
                <div className="er-caption flex justify-between tabular-nums">
                  <span>&lt;18.5</span>
                  <span>18.5–24.9</span>
                  <span>25–29.9</span>
                  <span>30+</span>
                </div>
              </div>
            ) : (
              <p className="mt-4 rounded-er-sm border border-er-border bg-er-surface-alt px-3 py-2 text-xs leading-relaxed text-er-secondary">
                {isUnder20Age
                  ? 'For ages under 20, BMI interpretation requires age-appropriate assessment rather than adult categories.'
                  : 'Enter a valid age (20+) to show adult BMI classification. Otherwise, BMI is displayed as a numerical estimate only.'}
              </p>
            )}

            <p className="er-caption mt-3">
              BMI is a screening estimate, not a medical diagnosis.
            </p>
          </div>

          <Divider />

          <div>
            <div className="er-label text-er-muted">5 km Burn Estimate</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-er-brand-soft-fg">
              ~{sample5kCalories} kcal
            </div>
            <p className="er-caption mt-1">
              Based on {liveWeight} kg and {liveHeightCm} cm.
            </p>
          </div>
        </Card>
      </div>

      {/* 4. Performance & Personal Bests (shared component reused unmodified) */}
      <PersonalBestsSection summary={personalBests} />

      {/* 4b. Weekly Schedule & Presets */}
      <div id="weekly-schedule-section" className="scroll-mt-20">
        <WeeklyScheduleCard
          schedule={weeklySchedule}
          activePlanPeriod={activePlanPeriod}
          todayDateKey={todayDateKey}
          onSaveSchedule={onSaveWeeklySchedule}
          isSignedIn={Boolean(user)}
        />
      </div>

      {/* 4c. Phase 3 — Custom Interval & Run/Walk Workout Builder */}
      {onSaveCustomWorkout &&
        onDeleteCustomWorkout &&
        onStartCustomWorkout &&
        onConfirmWorkoutScheduleDay && (
          <WorkoutBuilderCard
            workouts={customWorkouts}
            profileAge={profile.age}
            weeklySchedule={weeklySchedule}
            onSaveWorkout={onSaveCustomWorkout}
            onDeleteWorkout={onDeleteCustomWorkout}
            onStartWorkout={onStartCustomWorkout}
            onConfirmScheduleDay={onConfirmWorkoutScheduleDay}
          />
        )}

      {/* 4d. Phase 3 — Public Athlete Profile & Privacy Controls */}
      {athletePrivacy && onSaveAthletePrivacy && (
        <div id="athlete-privacy-section" className="scroll-mt-20">
          <PublicProfilePrivacyCard
            settings={athletePrivacy}
            currentUid={user?.uid ?? null}
            isSignedIn={Boolean(user)}
            isSaving={isSavingPrivacy}
            onSave={onSaveAthletePrivacy}
          />
        </div>
      )}

      {/* 4e. Backup & Restore (Schema-Validated, Non-Destructive) */}
      {onExportBackup && onRestoreBackup && athletePrivacy && (
        <BackupRestoreCard
          activeUid={user?.uid ?? null}
          currentState={{
            runs,
            profile,
            coachPlans,
            weeklySchedule,
            customWorkouts,
            coachChatHistory,
            athletePrivacy,
          }}
          onExportBackup={onExportBackup}
          onConfirmRestore={onRestoreBackup}
        />
      )}

      {/* 5. Streak Protection Settings */}
      <Card
        as="section"
        aria-label="Streak protection"
        padding="md"
        className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md border border-er-warning-border bg-er-warning-bg text-er-warning-fg">
            <Flame className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="er-section-title text-sm sm:text-base">
                Streak Protection
              </h2>
              <InfoChip tone="warning" tabular>
                {gamification.currentStreak}d active
              </InfoChip>
            </div>
            <p className="er-caption text-xs leading-relaxed">
              {streakFreezeEnabled
                ? streakFreezeUsedThisWeek
                  ? `Used this week${streakFreezeRestDayKey ? ` (${streakFreezeRestDayKey})` : ''} — resets Monday.`
                  : 'Armed: preserves your 2.0+ km daily streak across 1 missed rest day per week without adding bonus points.'
                : 'Protect your daily streak across 1 rest day per Monday–Sunday week.'}
            </p>
            {gamification.currentStreak > 0 && !gamification.todayQualifiedStreak && (
              <p className="text-xs font-medium text-er-warning-fg">
                Today&apos;s streak is still open — run 2.0+ km today to extend it.
              </p>
            )}
          </div>
        </div>

        <ToggleButton
          pressed={streakFreezeEnabled}
          onToggle={onToggleStreakFreeze}
          icon={<ShieldCheck className="h-4 w-4" />}
          className="min-h-[44px] w-full sm:w-auto"
        >
          {streakFreezeEnabled ? 'Freeze On' : 'Enable Freeze'}
        </ToggleButton>
      </Card>

      {/* Optional Non-Intrusive Rewarded Ads (renders only when enabled) */}
      <RewardedAdCard
        todayAdsWatched={gamification.todayAdsWatched}
        todayAdPoints={gamification.todayAdPoints}
        onRewardedAdClaimed={onRewardedAdClaimed}
        onModalOpenChange={setIsRewardModalOpen}
      />

      {/* 6. App Guide, Legal & Help */}
      <Card as="section" aria-label="App guide and legal information" padding="none" className="overflow-hidden">
        <div className="divide-y divide-er-divider">
          <button
            type="button"
            onClick={onOpenDemo}
            className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-er-surface-alt sm:px-5"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-er-md bg-er-brand-soft text-er-brand-soft-fg">
                <PlayCircle className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-er-primary">
                  Quick Guide
                </div>
                <div className="er-caption truncate">
                  Replay the ExactRun walkthrough
                </div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-er-muted" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setShowPrivacyTerms(true)}
            className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-er-surface-alt sm:px-5"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-er-md bg-er-surface-muted text-er-secondary">
                <FileText className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-er-primary">
                  Privacy Policy &amp; Terms
                </div>
                <div className="er-caption truncate">
                  Data ownership, GPS privacy, and terms of use
                </div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-er-muted" aria-hidden="true" />
          </button>
        </div>
      </Card>

      {/* Centered 300x250 Banner Ad */}
      <AdsterraBanner300x250 enabled={isActiveTab && !isRewardModalOpen} />

      <footer className="border-t border-er-divider pt-4 text-center text-xs text-er-muted sm:text-left">
        ExactRun · Precision GPS Run Tracker
      </footer>

      {showPrivacyTerms && (
        <PrivacyTermsModal onClose={() => setShowPrivacyTerms(false)} />
      )}
    </div>
  );
}
