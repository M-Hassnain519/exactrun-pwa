import { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  ChevronRight,
  FileText,
  Flame,
  Moon,
  PlayCircle,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import {
  GamificationState,
  RunnerGender,
  RunnerProfile,
} from '../types/run';
import { RewardedAdCompletionResult } from '../utils/adService';
import {
  CountdownDuration,
  SplitAlertCueMode,
  SplitAlertInterval,
} from '../utils/feedback';
import { PersonalBestSummary } from '../utils/personalBests';
import {
  calculateBMI,
  calculateRunCalories,
  cmToFeetInches,
  feetInchesToCm,
} from '../utils/profile';
import { AppTheme } from '../utils/theme';
import AdsterraBanner300x250 from './AdsterraBanner300x250';
import { CloudSyncStrip } from './CloudSyncStrip';
import { PersonalBestsSection } from './PersonalBestsSection';
import { PrivacyTermsModal } from './PrivacyTermsModal';
import { RewardedAdCard } from './RewardedAdCard';
import { RunSettingsModal } from './RunSettingsModal';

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
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
  countdownSec: CountdownDuration;
  onSelectCountdownSec: (sec: CountdownDuration) => void;
  autoPauseEnabled: boolean;
  onToggleAutoPause: () => void;
  voiceAlertsEnabled: boolean;
  onToggleVoiceAlerts: () => void;
  splitAlertInterval: SplitAlertInterval;
  onSelectSplitAlertInterval: (interval: SplitAlertInterval) => void;
  splitAlertCueMode: SplitAlertCueMode;
  onSelectSplitAlertCueMode: (mode: SplitAlertCueMode) => void;
  authReady: boolean;
  user: User | null;
  isSyncing: boolean;
  pendingSyncCount?: number;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow?: () => void;
  onOpenDemo: () => void;
  isActiveTab?: boolean;
}

const GENDER_OPTIONS: Array<{ value: RunnerGender; label: string }> = [
  { value: 'unspecified', label: 'Prefer not to say' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
];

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
  theme,
  onChangeTheme,
  countdownSec,
  onSelectCountdownSec,
  autoPauseEnabled,
  onToggleAutoPause,
  voiceAlertsEnabled,
  onToggleVoiceAlerts,
  splitAlertInterval,
  onSelectSplitAlertInterval,
  splitAlertCueMode,
  onSelectSplitAlertCueMode,
  authReady,
  user,
  isSyncing,
  pendingSyncCount = 0,
  authError,
  onSignIn,
  onSignOut,
  onSyncNow,
  onOpenDemo,
  isActiveTab = true,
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
  const [showPrivacyTerms, setShowPrivacyTerms] = useState(false);
  const [showRunSettings, setShowRunSettings] = useState(false);
  const [isRewardModalOpen, setIsRewardModalOpen] = useState(false);

  const cueLabel =
    splitAlertCueMode === 'voice'
      ? 'Voice'
      : splitAlertCueMode === 'beep_vibrate'
      ? 'Beep + Vibrate'
      : 'Vibrate';
  const runSettingsSummary = [
    countdownSec === 0 ? 'No countdown' : `${countdownSec}s countdown`,
    autoPauseEnabled ? 'Auto-Pause On' : 'Auto-Pause Off',
    voiceAlertsEnabled
      ? `${splitAlertInterval === '500m' ? '500m' : '1 km'} ${cueLabel}`
      : 'Alerts Off',
  ].join(' · ');

  const liveWeight = Math.min(
    350,
    Math.max(20, parseFloat(weightInput) || profile.weightKg)
  );
  const liveHeightCm =
    heightUnit === 'cm'
      ? Math.min(260, Math.max(80, parseFloat(heightCmInput) || profile.heightCm))
      : feetInchesToCm(
          parseInt(feetInput, 10) || 5,
          parseInt(inchesInput, 10) || 0
        );

  const bmi = calculateBMI(liveWeight, liveHeightCm);

  const bmiMarkerPct = Math.min(
    96,
    Math.max(4, ((bmi.value - 15) / 20) * 100)
  );

  const bmiStatusColor =
    bmi.category === 'Normal'
      ? 'text-emerald-700 dark:text-emerald-400'
      : bmi.category === 'Underweight'
      ? 'text-sky-600 dark:text-sky-400'
      : bmi.category === 'Overweight'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-rose-600 dark:text-rose-400';

  const parsedAge = ageInput.trim() ? parseInt(ageInput, 10) : null;
  const previewProfile: RunnerProfile = {
    age:
      parsedAge !== null && !Number.isNaN(parsedAge)
        ? Math.min(120, Math.max(10, parsedAge))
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
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProfile(previewProfile);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2400);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
          Runner Profile
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Used for live BMI, calorie estimates, and app appearance.
        </p>
      </div>

      {/* Compact Cloud Sync status */}
      <CloudSyncStrip
        authReady={authReady}
        user={user}
        isSyncing={isSyncing}
        pendingSyncCount={pendingSyncCount}
        authError={authError}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
        onSyncNow={onSyncNow}
      />

      {/* App Theme Switch (Light default / Dark) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-2xs sm:px-5 dark:border-slate-800/90 dark:bg-[#11192B]">
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            App Theme
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Applies across the app and Share Run Cards.
          </p>
        </div>
        <div
          className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
          role="group"
          aria-label="App Theme"
        >
          <button
            type="button"
            onClick={() => onChangeTheme('light')}
            aria-pressed={theme === 'light'}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              theme === 'light'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
            <span>Light</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTheme('dark')}
            aria-pressed={theme === 'dark'}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              theme === 'dark'
                ? 'bg-emerald-500 text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
            <span>Dark</span>
          </button>
        </div>
      </div>

      {/* Run Settings Launcher */}
      <button
        type="button"
        onClick={() => setShowRunSettings(true)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 text-left shadow-2xs transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-600 sm:px-5 dark:border-slate-800/90 dark:bg-[#11192B] dark:hover:bg-slate-800/60"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
            <SlidersHorizontal className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              Run Settings
            </div>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {runSettingsSummary}
            </p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
          <span>Edit</span>
          <ChevronRight className="h-4 w-4" />
        </span>
      </button>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6 lg:col-span-7 dark:border-slate-800/90 dark:bg-[#11192B]"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-weight"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Weight (kg)
              </label>
              <input
                id="profile-weight"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={20}
                max={350}
                value={weightInput}
                onChange={(e) => setWeightInput(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-base font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:bg-slate-950"
              />
            </div>

            <div>
              <label
                htmlFor="profile-age"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Age (optional)
              </label>
              <input
                id="profile-age"
                type="number"
                inputMode="numeric"
                min={10}
                max={120}
                placeholder="e.g. 28"
                value={ageInput}
                onChange={(e) => setAgeInput(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-base font-semibold tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-emerald-500 dark:focus:bg-slate-950"
              />
            </div>
          </div>

          {/* Height with cm / ft-in toggle */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Height</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => handleUnitSwitch('cm')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    heightUnit === 'cm'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  cm
                </button>
                <button
                  type="button"
                  onClick={() => handleUnitSwitch('ft')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    heightUnit === 'ft'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  ft / in
                </button>
              </div>
            </div>

            {heightUnit === 'cm' ? (
              <input
                type="number"
                inputMode="numeric"
                min={80}
                max={260}
                value={heightCmInput}
                onChange={(e) => setHeightCmInput(e.target.value)}
                aria-label="Height in centimeters"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-base font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:bg-slate-950"
              />
            ) : (
              <div className="mt-1.5 grid grid-cols-2 gap-3">
                <div className="relative">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={2}
                    max={8}
                    value={feetInput}
                    onChange={(e) => setFeetInput(e.target.value)}
                    aria-label="Height feet"
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pr-10 font-mono text-base font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:bg-slate-950"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-xs text-slate-500 dark:text-slate-400">
                    ft
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={11}
                    value={inchesInput}
                    onChange={(e) => setInchesInput(e.target.value)}
                    aria-label="Height inches"
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pr-10 font-mono text-base font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:bg-slate-950"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-xs text-slate-500 dark:text-slate-400">
                    in
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Optional Gender */}
          <div>
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Gender (optional)
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {GENDER_OPTIONS.map((opt) => {
                const selected = gender === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setGender(opt.value)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-700 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
            >
              {savedNotice && <Check className="h-4 w-4" />}
              <span>{savedNotice ? 'Profile Saved' : 'Save Profile'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenDemo}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <PlayCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Quick Guide</span>
            </button>
          </div>
        </form>

        {/* Live BMI & Calorie Estimate Card */}
        <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6 lg:col-span-5 dark:border-slate-800/90 dark:bg-[#11192B]">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Body Mass Index (BMI)
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-3">
              <span className="font-display text-5xl font-bold tabular-nums text-slate-900 dark:text-white">
                {bmi.value.toFixed(1)}
              </span>
              <span className={`text-sm font-semibold ${bmiStatusColor}`}>
                {bmi.category}
              </span>
            </div>

            <div className="mt-4 space-y-2">
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="flex h-full w-full">
                  <div className="h-full w-[17.5%] bg-sky-400" />
                  <div className="h-full w-[32.5%] bg-emerald-500" />
                  <div className="h-full w-[25%] bg-amber-400" />
                  <div className="h-full w-[25%] bg-rose-400" />
                </div>
                <span
                  className="absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-900 ring-2 ring-white dark:bg-white dark:ring-slate-900"
                  style={{ left: `${bmiMarkerPct}%` }}
                  aria-hidden="true"
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                <span>&lt;18.5</span>
                <span>18.5–24.9</span>
                <span>25–29.9</span>
                <span>30+</span>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              5 km Burn Estimate
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              ~{sample5kCalories} kcal
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Based on {liveWeight} kg and {liveHeightCm} cm.
            </p>
          </div>
        </div>
      </div>

      {/* Personal Bests */}
      <PersonalBestsSection summary={personalBests} />

      {/* Streak Protection Card */}
      <section
        aria-label="Streak protection"
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800/90 dark:bg-[#11192B]"
      >
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <Flame className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 sm:text-base dark:text-white">
                Streak Protection · 1 Rest Day / Week
              </h2>
              <span className="font-mono text-xs font-semibold text-amber-600 dark:text-amber-400">
                {gamification.currentStreak}d active
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {streakFreezeEnabled
                ? streakFreezeUsedThisWeek
                  ? `Used this week${streakFreezeRestDayKey ? ` (${streakFreezeRestDayKey})` : ''} — next reset Monday.`
                  : 'Armed: preserves your 2.0+ km daily streak across 1 missed rest day per week without adding bonus points.'
                : 'Enable to automatically protect your streak across 1 rest day per Monday–Sunday week.'}
            </p>
            {gamification.currentStreak > 0 && !gamification.todayQualifiedStreak && (
              <p className="pt-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                Today&apos;s streak is still open — run 2.0+ km today to extend it.
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleStreakFreeze}
          aria-pressed={streakFreezeEnabled}
          className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-emerald-600 ${
            streakFreezeEnabled
              ? 'border-emerald-600/30 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          <span>{streakFreezeEnabled ? 'Freeze On' : 'Enable Freeze'}</span>
        </button>
      </section>

      {/* Optional Non-Intrusive Rewarded Ads (Renders only when enabled) */}
      <RewardedAdCard
        todayAdsWatched={gamification.todayAdsWatched}
        todayAdPoints={gamification.todayAdPoints}
        onRewardedAdClaimed={onRewardedAdClaimed}
        onModalOpenChange={setIsRewardModalOpen}
      />

      {/* Centered 300x250 Banner Ad */}
      <AdsterraBanner300x250 enabled={isActiveTab && !isRewardModalOpen} />

      {/* Profile Footer: Legal & Store Compliance Links */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span>ExactRun · Precision GPS Run Tracker</span>
        <button
          type="button"
          onClick={() => setShowPrivacyTerms(true)}
          className="inline-flex min-h-[40px] items-center gap-1.5 font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 transition-colors hover:text-emerald-700 hover:decoration-emerald-600 dark:text-slate-300 dark:decoration-slate-700 dark:hover:text-emerald-400 dark:hover:decoration-emerald-400"
        >
          <FileText className="h-3.5 w-3.5" />
          <span>Privacy Policy &amp; Terms</span>
        </button>
      </footer>

      {showRunSettings && (
        <RunSettingsModal
          countdownSec={countdownSec}
          onSelectCountdownSec={onSelectCountdownSec}
          autoPauseEnabled={autoPauseEnabled}
          onToggleAutoPause={onToggleAutoPause}
          voiceAlertsEnabled={voiceAlertsEnabled}
          onToggleVoiceAlerts={onToggleVoiceAlerts}
          splitAlertInterval={splitAlertInterval}
          onSelectSplitAlertInterval={onSelectSplitAlertInterval}
          splitAlertCueMode={splitAlertCueMode}
          onSelectSplitAlertCueMode={onSelectSplitAlertCueMode}
          onClose={() => setShowRunSettings(false)}
        />
      )}

      {showPrivacyTerms && (
        <PrivacyTermsModal onClose={() => setShowPrivacyTerms(false)} />
      )}
    </div>
  );
}
