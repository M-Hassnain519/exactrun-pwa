import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Moon, Sun } from 'lucide-react';
import { auth } from './firebase';
import {
  AppScreen,
  GamificationState,
  GpsReading,
  RunGoalConfig,
  RunnerProfile,
  RunRecord,
  SignalQuality,
  SplitRecord,
  WeekDayKey,
  WeeklySchedule,
} from './types/run';
import {
  AntiDriftProcessor,
  classifySignalQuality,
  haversineMeters,
  isValidGpsCoordinate,
} from './utils/gpsAccuracyEngine';
import {
  announcePaceCoaching,
  cancelSpeech,
  CountdownDuration,
  createWakeLockController,
  isSpeechActive,
  loadAutoPauseEnabled,
  loadCountdownSec,
  loadSplitAlertCueMode,
  loadSplitAlertInterval,
  loadVoiceAlertsEnabled,
  playCountdownTick,
  primeSpeechVoices,
  saveAutoPauseEnabled,
  saveCountdownSec,
  saveSplitAlertCueMode,
  saveSplitAlertInterval,
  saveVoiceAlertsEnabled,
  SplitAlertCueMode,
  SplitAlertInterval,
  triggerGoalOrPhaseCue,
  triggerSplitCue,
  unlockAudio,
  unlockSpeech,
} from './utils/feedback';
import { PaceCoachController } from './utils/paceCoaching';
import {
  backupMissingAdClaimsToCloud,
  backupRunsToCloud,
  ClassifiedSyncError,
  classifySyncError,
  clearAuthSessionHint,
  clearCloudWeeklySchedule,
  deleteCloudCoachPlan,
  deleteCloudRun,
  fetchCloudCoachPlans,
  fetchCloudProfile,
  GoogleSignInError,
  mergeCoachPlans,
  normalizeSyncErrorSummary,
  resolveStartupAuthState,
  restoreAdClaimsFromCloud,
  restoreRunsFromCloud,
  retryTransient,
  runWithFreshTokenRetry,
  saveAuthSessionHint,
  signInWithGoogle,
  signOutAccount,
  fetchCloudWeeklyScheduleState,
  syncCoachPlanToCloud,
  syncDeletedCoachPlansToCloud,
  syncGamificationToCloud,
  syncProfileToCloud,
  syncSingleAdClaimToCloud,
  syncSingleRunToCloud,
  syncWeeklyScheduleToCloud,
  updateCloudRunMetrics,
  updateCloudRunTitle,
} from './utils/cloudSync';
import type { CoachSessionStatus, CoachTrainingPlan } from './types/coach';
import {
  computeCoachPlanProgress,
  loadCoachChatHistory,
  saveCoachChatHistory,
} from './utils/coachStorage';
import { isPlaceholderWeeklySchedule } from './utils/weeklySchedule';
import {
  activatePlanWeek,
  applyProfileScheduleEdit,
  approveAndActivateCoachPlan,
  bumpTimestampAfterTombstone,
  deletePlanFromUnifiedState,
  isPlanDeletedByTombstone,
  isScheduleDeletedByTombstone,
  loadPlanTombstones,
  loadUnifiedScheduleState,
  mergePlanTombstones,
  persistUnifiedScheduleState,
  type PlanTombstoneMap,
  PROFILE_CUSTOM_PLAN_ID,
  reconcileUnifiedSchedule,
  recordPlanDeletionTombstone,
  savePlanTombstones,
  setWorkoutCompletionInUnifiedState,
  shouldSyncTombstonesToCloud,
  type UnifiedScheduleState,
  updatePlanInUnifiedState,
  WEEK_4_PRESET_PLAN_ID,
} from './utils/unifiedSchedule';
import { useLocalDateKey } from './hooks/useLocalDateKey';
import type { AthletePrivacySettings, CustomWorkout } from './types/community';
import {
  loadLocalAthletePrivacy,
  saveLocalAthletePrivacy,
} from './utils/community';
import {
  deleteCloudCustomWorkout,
  fetchCloudCustomWorkouts,
  fetchMyAthletePrivacy,
  refreshPublicProfileStatsIfPublic,
  saveAthletePrivacyAndPublicProfile,
  saveCloudCustomWorkout,
} from './utils/communityCloud';
import {
  customWorkoutToGoalConfig,
  customWorkoutToScheduleDay,
  loadLocalCustomWorkouts,
  saveLocalCustomWorkouts,
} from './utils/workoutBuilder';
import { createDefaultScheduleDays } from './utils/weeklySchedule';
import {
  applyBackupRestore,
  type BackupRestoreSelection,
  type ParsedExactRunBackup,
} from './utils/backupRestore';
import type { SyncNotice } from './components/CloudSyncStrip';
import {
  computeRunIntegritySeal,
  getLocalDateKey,
  getMondayWeekKey,
  getStreakFreezeSummary,
  loadRewardedAdClaims,
  loadVerifiedGamificationState,
  previewRunPointsAward,
  reconcileGamificationFromRuns,
  recordVerifiedAdClaim,
} from './utils/gamification';
import {
  computeLiveGoalProgress,
  IntervalLiveState,
  loadGoalConfig,
  saveGoalConfig,
} from './utils/goalMode';
import {
  computePersonalBests,
  loadStreakProtectionPrefs,
  saveStreakProtectionPrefs,
  StreakProtectionPrefs,
} from './utils/personalBests';
import { RewardedAdCompletionResult } from './utils/adService';
import {
  calculateRunCalories,
  loadRunnerProfile,
  saveRunnerProfile,
} from './utils/profile';
import {
  clearActiveRunSession,
  computeRestoredTiming,
  loadActiveRunSession,
  saveActiveRunSession,
} from './utils/activeSession';
import { computeInterpolatedSplitMark } from './utils/splits';
import {
  getNextSecondTickDelayMs,
  isValidAutoPauseResume,
  sanitizeAltitude,
  sanitizeDopplerSpeed,
  sanitizeHeading,
  shouldPersistRoutineSnapshot,
  shouldRestartWatchdog,
  shouldRunGpsWatch,
  shouldStopWatchOnBackground,
  SNAPSHOT_ROUTINE_THROTTLE_MS,
  STARTUP_FALLBACK_DELAY_MS,
  WATCHDOG_BACKOFF_STEPS_MS,
  WATCHDOG_STALE_MS,
} from './utils/gpsLifecycle';
import {
  computeAggregateStats,
  deleteRunRecord,
  discardQuarantinedSyncOps,
  enqueueSyncOp,
  getQuarantinedSyncOps,
  loadPendingSyncOps,
  loadRunHistory,
  recordSyncOpFailure,
  recoverRunsFromIndexedDBIfNeeded,
  removeSyncOp,
  removeSyncOpsForRun,
  replaceRunHistory,
  saveRunRecord,
  setActiveRunStorageScope,
  updateRunMetrics,
  updateRunsSyncStatus,
  updateRunTitle,
} from './utils/storage';
import {
  applyTheme,
  AppTheme,
  loadTheme,
  saveTheme,
} from './utils/theme';
import {
  APP_VERSION,
  AppUpdateInfo,
  checkForAppUpdate,
  clearCachesAndReloadApp,
} from './utils/versionCheck';
import AdsterraBanner300x250 from './components/AdsterraBanner300x250';
import { BottomNav, PrimaryTab } from './components/BottomNav';
import { BrandLogo } from './components/BrandLogo';
import { CalibrationScreen } from './components/CalibrationScreen';
import { CoachScreen } from './components/CoachScreen';
import { CountdownOverlay } from './components/CountdownOverlay';
import { HistoryScreen } from './components/HistoryScreen';
import { IntroWalkthrough } from './components/IntroWalkthrough';
import { LiveRunScreen } from './components/LiveRunScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import { RanksScreen } from './components/RanksScreen';
import { RunSettingsModal } from './components/RunSettingsModal';
import { RunSummaryScreen } from './components/RunSummaryScreen';
import { ScreenAwakeNoticeModal } from './components/ScreenAwakeNoticeModal';
import { SplitBanner } from './components/SplitBanner';
import { SwipeTabView } from './components/SwipeTabView';
import { UpdateBanner } from './components/UpdateBanner';

const INTRO_SEEN_KEY = 'exactrun_intro_seen_v1';

function buildDefaultRunTitle(goal: RunGoalConfig, targetKm: number | null): string {
  const hour = new Date().getHours();
  const timeOfDay =
    hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  if (goal.mode !== 'free') {
    return `${timeOfDay} ${goal.label}`;
  }
  return targetKm ? `${timeOfDay} ${targetKm} km Run` : `${timeOfDay} Free Run`;
}

export default function App() {
  const [restoredSession] = useState(() => loadActiveRunSession());
  const [restoredTiming] = useState(() =>
    restoredSession ? computeRestoredTiming(restoredSession) : null
  );

  const [screen, setScreen] = useState<AppScreen>(() =>
    restoredSession ? 'live' : 'calibration'
  );
  const [runs, setRuns] = useState<RunRecord[]>(() => loadRunHistory());
  const [gamification, setGamification] = useState<GamificationState>(() =>
    loadVerifiedGamificationState(loadRunHistory())
  );
  const [selectedRun, setSelectedRun] = useState<RunRecord | null>(null);
  const [profile, setProfile] = useState<RunnerProfile>(() => loadRunnerProfile());
  const todayDateKey = useLocalDateKey();
  const [scheduleState, setScheduleState] = useState<UnifiedScheduleState>(
    () => loadUnifiedScheduleState(null).state
  );
  const weeklySchedule = scheduleState.activeSchedule;
  const coachPlans = scheduleState.plans;
  const activePlan = useMemo(
    () =>
      scheduleState.activePlanId
        ? scheduleState.plans.find((p) => p.id === scheduleState.activePlanId) ?? null
        : null,
    [scheduleState.activePlanId, scheduleState.plans]
  );
  const [theme, setTheme] = useState<AppTheme>(() => loadTheme());
  const [athletePrivacy, setAthletePrivacy] = useState<AthletePrivacySettings>(() =>
    loadLocalAthletePrivacy(null, 'Runner')
  );
  const [isSavingPrivacy, setIsSavingPrivacy] = useState(false);
  const [customWorkouts, setCustomWorkouts] = useState<CustomWorkout[]>(() =>
    loadLocalCustomWorkouts(null)
  );

  // Pre-run & live GPS telemetry state
  const [goalConfig, setGoalConfig] = useState<RunGoalConfig>(() =>
    restoredSession?.goalConfig ?? loadGoalConfig()
  );
  const [streakProtection, setStreakProtection] = useState<StreakProtectionPrefs>(() =>
    loadStreakProtectionPrefs()
  );
  const [intervalState, setIntervalState] = useState<IntervalLiveState | null>(() => {
    const restoredGoal = restoredSession?.goalConfig;
    if (restoredGoal?.mode === 'intervals') {
      return {
        phase: restoredSession?.intervalPhase ?? 'work',
        round: restoredSession?.intervalRound ?? 1,
        totalRounds: restoredGoal.intervalRounds ?? 5,
        phaseStartDistM: restoredSession?.intervalPhaseStartDistM ?? 0,
        phaseStartElapsedSec: restoredSession?.intervalPhaseStartElapsedSec ?? 0,
      };
    }
    return null;
  });
  const targetKm = goalConfig.targetDistanceKm ?? null;
  const [signalQuality, setSignalQuality] = useState<SignalQuality>('acquiring');
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(() =>
    restoredSession?.lastKnownPosition ? restoredSession.lastKnownPosition.accuracy : null
  );
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isGpsStale, setIsGpsStale] = useState<boolean>(() =>
    Boolean(restoredSession && !restoredSession.isPaused)
  );
  const [currentPosition, setCurrentPosition] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    timestamp: number;
  } | null>(() => restoredSession?.lastKnownPosition ?? null);

  const [showIntro, setShowIntro] = useState<boolean>(() => {
    try {
      return !localStorage.getItem(INTRO_SEEN_KEY);
    } catch {
      return false;
    }
  });
  const [showScreenNotice, setShowScreenNotice] = useState<boolean>(
    () => !restoredSession
  );
  const [showRunSettingsModal, setShowRunSettingsModal] = useState(false);

  // Optional Firebase Auth & Cloud Sync state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() =>
    loadPendingSyncOps().length
  );
  const [quarantinedSyncCount, setQuarantinedSyncCount] = useState<number>(() =>
    getQuarantinedSyncOps().length
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<SyncNotice | null>(null);
  const syncNoticeTimerRef = useRef<number | null>(null);

  // In-app version check state
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);

  // Active run, Auto-Pause, Split Alerts & countdown state
  const [countdownSec, setCountdownSec] = useState<CountdownDuration>(() =>
    loadCountdownSec()
  );
  const [countdownSession, setCountdownSession] = useState<{
    startTimestamp: number;
    durationMs: number;
  } | null>(null);
  const [voiceAlertsEnabled, setVoiceAlertsEnabled] = useState<boolean>(() =>
    loadVoiceAlertsEnabled()
  );
  const [splitAlertInterval, setSplitAlertInterval] = useState<SplitAlertInterval>(() =>
    loadSplitAlertInterval()
  );
  const [splitAlertCueMode, setSplitAlertCueMode] = useState<SplitAlertCueMode>(() =>
    loadSplitAlertCueMode()
  );
  const [autoPauseEnabled, setAutoPauseEnabled] = useState<boolean>(() =>
    restoredSession?.autoPauseEnabled !== undefined
      ? restoredSession.autoPauseEnabled
      : loadAutoPauseEnabled()
  );
  const [isPaused, setIsPaused] = useState(() =>
    restoredSession ? restoredSession.isPaused : false
  );
  const [isAutoPaused, setIsAutoPaused] = useState(() =>
    restoredSession ? Boolean(restoredSession.isAutoPaused) : false
  );
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [distanceMeters, setDistanceMeters] = useState(() =>
    restoredSession ? restoredSession.processor.totalDistanceMeters : 0
  );
  const [elapsedSec, setElapsedSec] = useState(() =>
    restoredTiming ? restoredTiming.elapsedSec : 0
  );
  const [totalElapsedSec, setTotalElapsedSec] = useState(() => {
    if (!restoredSession) return 0;
    const startMs =
      restoredSession.runStartMs ?? new Date(restoredSession.runStartIso).getTime();
    return Number.isFinite(startMs) ? Math.max(0, (Date.now() - startMs) / 1000) : 0;
  });
  const [route, setRoute] = useState<Array<[number, number]>>(() =>
    restoredSession
      ? restoredSession.processor.acceptedRoute.map((pt) => [pt.lat, pt.lng])
      : []
  );
  const [splits, setSplits] = useState<SplitRecord[]>(() =>
    restoredSession ? restoredSession.splits : []
  );
  const [splits500m, setSplits500m] = useState<SplitRecord[]>(() =>
    restoredSession ? restoredSession.splits500m : []
  );
  const [liveAvgPaceSecPerKm, setLiveAvgPaceSecPerKm] = useState<number | null>(() => {
    if (!restoredSession) return null;
    const savedSmooth = restoredSession.processor.smoothedAvgPaceSecPerKm;
    if (typeof savedSmooth === 'number' && Number.isFinite(savedSmooth) && savedSmooth > 0) {
      return savedSmooth;
    }
    const dist = restoredSession.processor.totalDistanceMeters;
    const movingSec = (restoredSession.processor.movingTimeMs ?? 0) / 1000;
    if (dist >= 50 && movingSec >= 10) {
      return movingSec / (dist / 1000);
    }
    return null;
  });
  const [liveCurrentPaceSecPerKm, setLiveCurrentPaceSecPerKm] = useState<number | null>(null);
  const [activeSplitBanner, setActiveSplitBanner] = useState<SplitRecord | null>(null);

  // Refs for real-time GPS event handlers without stale closures
  const screenRef = useRef<AppScreen>(screen);
  const isPausedRef = useRef(isPaused);
  const isAutoPausedRef = useRef(isAutoPaused);
  const autoPauseEnabledRef = useRef(autoPauseEnabled);
  const goalConfigRef = useRef<RunGoalConfig>(goalConfig);
  const goalTargetCompletedRef = useRef<boolean>(
    Boolean(restoredSession?.goalTargetCompleted)
  );
  const intervalStateRef = useRef<IntervalLiveState | null>(intervalState);
  const targetKmRef = useRef<number | null>(targetKm);
  const voiceAlertsEnabledRef = useRef(voiceAlertsEnabled);
  const splitAlertIntervalRef = useRef<SplitAlertInterval>(splitAlertInterval);
  const splitAlertCueModeRef = useRef<SplitAlertCueMode>(splitAlertCueMode);
  const signalQualityRef = useRef<SignalQuality>(signalQuality);
  const isGpsStaleRef = useRef<boolean>(isGpsStale);
  const processorRef = useRef(new AntiDriftProcessor());
  const paceCoachRef = useRef(new PaceCoachController());
  const wakeLockRef = useRef(createWakeLockController());
  const watchIdRef = useRef<number | null>(null);
  const startupFallbackTimerRef = useRef<number | null>(null);
  const lastGpsEventMsRef = useRef(0);
  const lastWatchRestartMsRef = useRef(0);
  const watchdogBackoffStepRef = useRef(0);
  const lastForegroundSyncMsRef = useRef(0);
  const lastDraftSaveMsRef = useRef(0);
  const hasDirtySnapshotRef = useRef(false);
  const countdownActiveRef = useRef(false);
  const isFinishingRunRef = useRef(false);
  const sessionIdRef = useRef<string>(
    restoredSession?.sessionId ??
      `run_${restoredSession?.runStartMs ?? Date.now()}`
  );
  const currentPositionRef = useRef<{
    lat: number;
    lng: number;
    accuracy: number;
    timestamp: number;
    altitude?: number | null;
  } | null>(restoredSession?.lastKnownPosition ?? null);

  const runStartIsoRef = useRef<string>(
    restoredSession ? restoredSession.runStartIso : new Date().toISOString()
  );
  const runStartMsRef = useRef<number>(
    restoredSession
      ? restoredSession.runStartMs ?? new Date(restoredSession.runStartIso).getTime()
      : Date.now()
  );
  const lastMovementAtMsRef = useRef<number>(
    restoredSession ? restoredSession.lastMovementAtMs ?? Date.now() : Date.now()
  );
  const autoPauseAnchorRef = useRef<{
    lat: number;
    lng: number;
    timestamp: number;
  } | null>(null);
  const autoPauseCandidateRef = useRef<{
    lat: number;
    lng: number;
    timestamp: number;
  } | null>(null);
  const routeElevationsRef = useRef<Array<number | null>>(
    restoredSession?.routeElevations ?? []
  );
  const firedSplitCuesRef = useRef<Set<string>>(new Set());
  const accumulatedActiveMsRef = useRef(
    restoredTiming ? restoredTiming.accumulatedActiveMs : 0
  );
  const activeSegmentStartMsRef = useRef<number | null>(
    restoredTiming ? restoredTiming.activeSegmentStartMs : null
  );
  const lastRecordedKmRef = useRef(
    restoredSession ? restoredSession.lastRecordedKm : 0
  );
  const lastSplitElapsedSecRef = useRef(
    restoredSession ? restoredSession.lastSplitElapsedSec : 0
  );
  const splitsRef = useRef<SplitRecord[]>(
    restoredSession ? restoredSession.splits : []
  );
  const lastRecordedHalfKmRef = useRef(
    restoredSession ? restoredSession.lastRecordedHalfKm : 0
  );
  const lastHalfKmSplitElapsedSecRef = useRef(
    restoredSession ? restoredSession.lastHalfKmSplitElapsedSec : 0
  );
  const splits500mRef = useRef<SplitRecord[]>(
    restoredSession ? restoredSession.splits500m : []
  );
  const lastReadingDistanceMetersRef = useRef(
    restoredSession ? restoredSession.processor.totalDistanceMeters : 0
  );
  const lastReadingElapsedSecRef = useRef(elapsedSec);
  const splitBannerTimerRef = useRef<number | null>(null);
  const userRef = useRef<User | null>(null);
  const profileRef = useRef<RunnerProfile>(profile);
  const scheduleStateRef = useRef<UnifiedScheduleState>(scheduleState);
  const lastAutoRestoredUidRef = useRef<string | null>(null);
  const startupAuthResolvedRef = useRef(false);
  const pendingCloudSyncRef = useRef(false);
  const syncInFlightRef = useRef(false);

  useEffect(() => {
    if (!restoredSession) return;
    processorRef.current.restoreSnapshot(restoredSession.processor);
    setLiveAvgPaceSecPerKm(processorRef.current.getDynamicAvgPaceSecPerKm());

    // Mark already-completed splits so restored runs never double-fire audio cues
    const fired = new Set<string>();
    for (const s of restoredSession.splits500m) {
      if (!s.isPartial) fired.add(`500m-${s.kmIndex}`);
    }
    for (const s of restoredSession.splits) {
      if (!s.isPartial) fired.add(`1km-${s.kmIndex}`);
    }
    firedSplitCuesRef.current = fired;

    if (restoredSession.isAutoPaused) {
      const lastPt = restoredSession.processor.acceptedRoute.slice(-1)[0];
      if (lastPt) {
        autoPauseAnchorRef.current = {
          lat: lastPt.lat,
          lng: lastPt.lng,
          timestamp: lastPt.timestamp,
        };
      } else if (restoredSession.lastKnownPosition) {
        autoPauseAnchorRef.current = {
          lat: restoredSession.lastKnownPosition.lat,
          lng: restoredSession.lastKnownPosition.lng,
          timestamp: restoredSession.lastKnownPosition.timestamp,
        };
      }
    }

    if (!restoredSession.isPaused && document.visibilityState === 'visible') {
      void wakeLockRef.current.acquire().then((locked) => setWakeLockActive(locked));
    }
  }, [restoredSession]);

  useEffect(() => {
    goalConfigRef.current = goalConfig;
    targetKmRef.current = goalConfig.targetDistanceKm ?? null;
  }, [goalConfig]);

  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    countdownActiveRef.current = countdownSession !== null;
  }, [countdownSession]);

  useEffect(() => {
    isAutoPausedRef.current = isAutoPaused;
  }, [isAutoPaused]);

  useEffect(() => {
    autoPauseEnabledRef.current = autoPauseEnabled;
  }, [autoPauseEnabled]);

  useEffect(() => {
    voiceAlertsEnabledRef.current = voiceAlertsEnabled;
  }, [voiceAlertsEnabled]);

  useEffect(() => {
    splitAlertIntervalRef.current = splitAlertInterval;
  }, [splitAlertInterval]);

  useEffect(() => {
    splitAlertCueModeRef.current = splitAlertCueMode;
  }, [splitAlertCueMode]);

  useEffect(() => {
    signalQualityRef.current = signalQuality;
  }, [signalQuality]);

  useEffect(() => {
    isGpsStaleRef.current = isGpsStale;
  }, [isGpsStale]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    scheduleStateRef.current = scheduleState;
  }, [scheduleState]);

  // Keep unified schedule & training plans strictly isolated per account (or guest scope)
  useEffect(() => {
    const uid = user?.uid ?? null;
    const { state: scopedState } = loadUnifiedScheduleState(uid);
    setScheduleState(scopedState);
    scheduleStateRef.current = scopedState;
  }, [user?.uid]);

  // Recover mirrored run history from IndexedDB if localStorage cache was cleared
  useEffect(() => {
    let mounted = true;
    const scopeUid = user?.uid ?? null;
    setActiveRunStorageScope(scopeUid);
    void recoverRunsFromIndexedDBIfNeeded(scopeUid).then((recovered) => {
      if (!mounted || !recovered || recovered.length === 0) return;
      setRuns(recovered);
      const { state: recoveredGamification } = reconcileGamificationFromRuns(recovered);
      setGamification(recoveredGamification);
    });
    return () => {
      mounted = false;
    };
  }, [user?.uid]);

  const showSyncNotice = useCallback((notice: SyncNotice | null, autoClearMs = 5500) => {
    if (syncNoticeTimerRef.current !== null) {
      window.clearTimeout(syncNoticeTimerRef.current);
      syncNoticeTimerRef.current = null;
    }
    setSyncNotice(notice);
    if (notice && notice.tone === 'success' && autoClearMs > 0) {
      syncNoticeTimerRef.current = window.setTimeout(() => {
        setSyncNotice(null);
        syncNoticeTimerRef.current = null;
      }, autoClearMs);
    }
  }, []);

  const refreshSyncQueueCounts = useCallback((runsList?: typeof runs) => {
    const queueOps = loadPendingSyncOps();
    const quarantined = queueOps.filter((op) => Boolean(op.quarantined)).length;
    setQuarantinedSyncCount(quarantined);
    if (runsList) {
      const queuedRunIds = new Set(queueOps.map((op) => op.runId));
      const unqueuedPendingRuns = runsList.filter(
        (r) => r.syncStatus === 'pending' && !queuedRunIds.has(r.id)
      );
      setPendingSyncCount(queueOps.length + unqueuedPendingRuns.length);
      return queueOps.length + unqueuedPendingRuns.length;
    }
    setPendingSyncCount(queueOps.length);
    return queueOps.length;
  }, []);

  const handleExportSyncBackup = useCallback(() => {
    try {
      const activeUid = userRef.current?.uid ?? null;
      const payload = {
        exportedAtIso: new Date().toISOString(),
        app: 'ExactRun',
        schemaVersion: 2,
        uid: activeUid,
        pendingQueue: loadPendingSyncOps(),
        runs: loadRunHistory(),
        profile: profileRef.current,
        weeklySchedule: scheduleStateRef.current.activeSchedule,
        coachPlans: scheduleStateRef.current.plans,
        coachChatHistory: loadCoachChatHistory(activeUid),
        customWorkouts: loadLocalCustomWorkouts(activeUid),
        athletePrivacy: loadLocalAthletePrivacy(activeUid, 'Runner'),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `exactrun-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showSyncNotice({ tone: 'success', message: 'Backup JSON exported' });
    } catch (err) {
      console.error('[ExactRun Sync] Failed to export backup:', err);
      showSyncNotice({ tone: 'error', message: 'Could not export backup file.' });
    }
  }, [showSyncNotice]);

  const handleRestoreBackup = useCallback(
    (backup: ParsedExactRunBackup, selection: BackupRestoreSelection) => {
      try {
        const activeUid = userRef.current?.uid ?? null;
        const currentRuns = loadRunHistory();
        const currentPrivacy = loadLocalAthletePrivacy(
          activeUid,
          userRef.current?.displayName || 'Runner'
        );
        const currentWorkouts = loadLocalCustomWorkouts(activeUid);
        const currentChat = loadCoachChatHistory(activeUid);

        const result = applyBackupRestore(
          backup,
          selection,
          {
            runs: currentRuns,
            profile: profileRef.current,
            coachPlans: scheduleStateRef.current.plans,
            weeklySchedule: scheduleStateRef.current.activeSchedule,
            customWorkouts: currentWorkouts,
            coachChatHistory: currentChat,
            athletePrivacy: currentPrivacy,
          },
          activeUid
        );

        if (selection.restoreRuns && (result.addedRuns > 0 || result.updatedRuns > 0)) {
          const persistedRuns = replaceRunHistory(result.runs);
          setRuns(persistedRuns);
          const { state: nextGamification } = reconcileGamificationFromRuns(persistedRuns);
          setGamification(nextGamification);
          refreshSyncQueueCounts(persistedRuns);
        }

        if (result.restoredProfile) {
          const savedProfile = saveRunnerProfile(result.profile);
          setProfile(savedProfile);
          profileRef.current = savedProfile;
        }

        if (result.restoredSchedule) {
          const reconciled = reconcileUnifiedSchedule(result.coachPlans, result.weeklySchedule);
          const persistedSchedule = persistUnifiedScheduleState(activeUid, reconciled);
          setScheduleState(persistedSchedule);
          scheduleStateRef.current = persistedSchedule;
        }

        if (
          selection.restoreCustomWorkouts &&
          (result.addedWorkouts > 0 || result.updatedWorkouts > 0)
        ) {
          setCustomWorkouts(saveLocalCustomWorkouts(activeUid, result.customWorkouts));
        }

        if (result.restoredChat) {
          saveCoachChatHistory(activeUid, result.coachChatHistory);
        }

        if (result.restoredPrivacy) {
          setAthletePrivacy(saveLocalAthletePrivacy(activeUid, result.athletePrivacy));
        }

        showSyncNotice({
          tone: 'success',
          message: `Backup merged: +${result.addedRuns} runs, +${result.addedPlans} plans, +${result.addedWorkouts} workouts`,
        });
      } catch (err) {
        console.error('[ExactRun Sync] Failed to restore backup:', err);
        showSyncNotice({
          tone: 'error',
          message: 'Could not restore backup file. Existing local data was kept safe.',
        });
      }
    },
    [refreshSyncQueueCounts, showSyncNotice]
  );

  const handleDiscardFailedSyncItems = useCallback(() => {
    const { discardedOps, remainingOps } = discardQuarantinedSyncOps();
    if (discardedOps.length === 0) {
      refreshSyncQueueCounts(loadRunHistory());
      return;
    }
    const stillQueuedRunIds = new Set(remainingOps.map((op) => op.runId));
    const localOnlyRunIds = Array.from(
      new Set(
        discardedOps
          .filter((op) => op.type !== 'deleteRun' && !stillQueuedRunIds.has(op.runId))
          .map((op) => op.runId)
      )
    );
    const updatedRuns =
      localOnlyRunIds.length > 0
        ? updateRunsSyncStatus(localOnlyRunIds, 'local')
        : loadRunHistory();
    setRuns(updatedRuns);
    const remainingCount = refreshSyncQueueCounts(updatedRuns);
    pendingCloudSyncRef.current = remainingOps.length > 0;
    if (remainingCount === 0) {
      setAuthError(null);
    }
    showSyncNotice({
      tone: 'success',
      message: `Cleared ${discardedOps.length} failed ${
        discardedOps.length === 1 ? 'item' : 'items'
      }. Local runs kept safely on device.`,
    });
  }, [refreshSyncQueueCounts, showSyncNotice]);

  const performCloudSyncForUser = useCallback(
    async (activeUser: User, options?: { isManualRetry?: boolean }) => {
      const isManualRetry = Boolean(options?.isManualRetry);
      // Never interrupt or stall an active GPS live run; defer sync until run completes/exits
      if (screenRef.current === 'live') {
        pendingCloudSyncRef.current = true;
        return;
      }
      if (syncInFlightRef.current) {
        pendingCloudSyncRef.current = true;
        return;
      }
      if (!auth.currentUser || auth.currentUser.uid !== activeUser.uid) {
        pendingCloudSyncRef.current = false;
        setAuthError('Please sign in again to sync your runs to the cloud.');
        if (isManualRetry) {
          showSyncNotice({
            tone: 'error',
            message: 'Sign-in session is not ready. Please sign in again.',
          });
        }
        return;
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setAuthError(null);
      if (isManualRetry) {
        showSyncNotice(null);
      }

      const failedDetails: Array<{ label: string; error: ClassifiedSyncError }> = [];
      const failedRunIds = new Set<string>();
      const syncedRunIds = new Set<string>();
      let syncedOpsCount = 0;

      const clearTransientPausedBanner = () => {
        setAuthError((prev) =>
          prev &&
          (prev.startsWith('Cloud sync paused temporarily') ||
            prev.startsWith('Offline right now') ||
            prev.includes('Cloud backup will retry automatically'))
            ? null
            : prev
        );
      };

      const countPendingTotal = (runsList: typeof runs): number => {
        const queueOps = loadPendingSyncOps();
        const queuedRunIds = new Set(queueOps.map((op) => op.runId));
        const unqueuedPendingRuns = runsList.filter(
          (r) => r.syncStatus === 'pending' && !queuedRunIds.has(r.id)
        );
        return queueOps.length + unqueuedPendingRuns.length;
      };

      try {
        try {
          await activeUser.getIdToken(isManualRetry);
        } catch (tokenErr) {
          const classifiedTokenErr = classifySyncError(tokenErr);
          console.warn('[ExactRun Sync] Auth token refresh failed:', classifiedTokenErr.detail);
          if (!classifiedTokenErr.isRetryable) {
            throw tokenErr;
          }
        }

        // 1. Replay queued offline ops with per-op isolation (one bad record never traps the queue)
        const queuedOps = loadPendingSyncOps();
        const runsSnapshotBeforeQueue = loadRunHistory();

        for (const op of queuedOps) {
          if (auth.currentUser?.uid !== activeUser.uid || userRef.current?.uid !== activeUser.uid) {
            break;
          }
          // Skip quarantined records on background auto-sync; manual Retry Sync retries them explicitly.
          if (!isManualRetry && op.quarantined) {
            failedRunIds.add(op.runId);
            continue;
          }

          try {
            if (op.type === 'deleteRun') {
              await runWithFreshTokenRetry(
                activeUser,
                () => deleteCloudRun(activeUser.uid, op.runId),
                { alreadyRefreshed: isManualRetry }
              );
              removeSyncOp(op.id);
              syncedOpsCount += 1;
            } else if (op.type === 'updateTitle') {
              await runWithFreshTokenRetry(
                activeUser,
                () => updateCloudRunTitle(activeUser.uid, op.runId, op.title),
                { alreadyRefreshed: isManualRetry }
              );
              removeSyncOp(op.id);
              syncedRunIds.add(op.runId);
              syncedOpsCount += 1;
            } else if (op.type === 'updateMetrics') {
              await runWithFreshTokenRetry(
                activeUser,
                () =>
                  updateCloudRunMetrics(activeUser.uid, op.runId, {
                    distanceKm: op.distanceKm,
                    avgPaceSecPerKm: op.avgPaceSecPerKm,
                    calories: op.calories,
                  }),
                { alreadyRefreshed: isManualRetry }
              );
              removeSyncOp(op.id);
              syncedRunIds.add(op.runId);
              syncedOpsCount += 1;
            } else if (op.type === 'upsertRun') {
              const target = runsSnapshotBeforeQueue.find((r) => r.id === op.runId);
              if (target) {
                console.info('[ExactRun Sync] Replaying queued upsertRun', {
                  opId: op.id,
                  runId: op.runId,
                  attempts: op.attempts ?? 0,
                  quarantined: Boolean(op.quarantined),
                  isManualRetry,
                  uidMatch: auth.currentUser?.uid === activeUser.uid,
                });
                await runWithFreshTokenRetry(
                  activeUser,
                  () => syncSingleRunToCloud(activeUser.uid, target),
                  { alreadyRefreshed: isManualRetry }
                );
                syncedRunIds.add(op.runId);
              } else {
                console.warn('[ExactRun Sync] Orphan upsertRun queue op removed (run missing locally):', op.runId);
              }
              removeSyncOp(op.id);
              syncedOpsCount += 1;
            }
          } catch (opErr) {
            const classified = classifySyncError(opErr);
            console.error(
              `[ExactRun Sync] Queue op failed | op=${op.type} | fsOp=${classified.operationType ?? 'n/a'} | runId=${op.runId} | path=${classified.path ?? 'n/a'} | code=${classified.code} | uidMatch=${auth.currentUser?.uid === activeUser.uid} | attempts=${(op.attempts ?? 0) + 1}`,
              classified.detail
            );
            recordSyncOpFailure(op.id, {
              message: classified.detail,
              code: classified.code,
              kind: classified.kind,
              isRetryable: classified.isRetryable,
            });
            failedRunIds.add(op.runId);
            failedDetails.push({ label: `${op.type}:${op.runId}`, error: classified });

            // Stop early if offline/auth is completely unavailable so we don't spam remaining ops
            if (classified.kind === 'auth_missing' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
              break;
            }
          }
        }

        if (auth.currentUser?.uid !== activeUser.uid || userRef.current?.uid !== activeUser.uid) {
          return;
        }

        const localCurrent = loadRunHistory();
        const localAds = loadRewardedAdClaims();

        // 2. Restore remote runs & ad claims, purge any tombstoned cloud runs, then back up
        //    missing local runs (excluding failed or tombstoned runs to prevent resurrection).
        const {
          mergedRuns,
          tombstonedCloudRunIds,
          removedRemoteDeletedCount,
        } = await runWithFreshTokenRetry(
          activeUser,
          () => restoreRunsFromCloud(activeUser.uid, localCurrent),
          { alreadyRefreshed: isManualRetry }
        );
        for (const deletedId of tombstonedCloudRunIds) {
          try {
            await runWithFreshTokenRetry(
              activeUser,
              () => deleteCloudRun(activeUser.uid, deletedId),
              { alreadyRefreshed: isManualRetry }
            );
            removeSyncOpsForRun(deletedId, 'deleteRun');
          } catch (delErr) {
            const classified = classifySyncError(delErr);
            console.warn(
              `[ExactRun Sync] Deferred delete of tombstoned cloud run ${deletedId}:`,
              classified.detail
            );
          }
        }
        const mergedAdClaims = await runWithFreshTokenRetry(
          activeUser,
          () => restoreAdClaimsFromCloud(activeUser.uid, localAds),
          { alreadyRefreshed: isManualRetry }
        );

        const eligibleForBackup = mergedRuns.filter((r) => !failedRunIds.has(r.id));
        const backupResult = await runWithFreshTokenRetry(
          activeUser,
          () => backupRunsToCloud(activeUser.uid, eligibleForBackup),
          { alreadyRefreshed: isManualRetry }
        );
        for (const item of backupResult.failed) {
          console.error(
            `[ExactRun Sync] Backup failed for run ${item.runId}:`,
            item.error.detail
          );
          failedRunIds.add(item.runId);
          failedDetails.push({ label: item.runId, error: item.error });
        }
        syncedOpsCount += backupResult.uploadedCount + backupResult.updatedCount;

        // Reconcile per-run syncStatus accurately: never mark a failed run as synced.
        const runsToMarkSynced = mergedRuns
          .map((r) => r.id)
          .filter((id) => !failedRunIds.has(id));
        if (runsToMarkSynced.length > 0) {
          updateRunsSyncStatus(runsToMarkSynced, 'synced', activeUser.uid);
          for (const id of runsToMarkSynced) {
            removeSyncOpsForRun(id, 'upsertRun');
            syncedRunIds.add(id);
          }
        }
        if (failedRunIds.size > 0) {
          updateRunsSyncStatus(Array.from(failedRunIds), 'pending', activeUser.uid);
        }

        const latestRuns = loadRunHistory(activeUser.uid);
        setRuns(latestRuns);
        const pendingTotal = countPendingTotal(latestRuns);
        setPendingSyncCount(pendingTotal);

        try {
          await retryTransient(() =>
            backupMissingAdClaimsToCloud(activeUser.uid, mergedAdClaims)
          );
        } catch (adErr) {
          const classified = classifySyncError(adErr);
          console.warn('[ExactRun Sync] Ad claims backup failed:', classified.detail);
        }

        const { state: nextGamification } = reconcileGamificationFromRuns(
          latestRuns,
          new Date(),
          mergedAdClaims
        );
        setGamification(nextGamification);

        if (removedRemoteDeletedCount > 0 || tombstonedCloudRunIds.length > 0) {
          const privacyNow = loadLocalAthletePrivacy(
            activeUser.uid,
            activeUser.displayName || 'Runner'
          );
          if (privacyNow.isPublic && privacyNow.username) {
            const nextPBs = computePersonalBests(latestRuns, nextGamification.maxStreak).summary;
            void refreshPublicProfileStatsIfPublic({
              uid: activeUser.uid,
              privacy: privacyNow,
              runs: latestRuns,
              personalBests: nextPBs,
              gamification: nextGamification,
              referenceDateKey: nextGamification.todayDateKey,
            });
          }
        }

        try {
          await retryTransient(() =>
            syncGamificationToCloud(
              activeUser.uid,
              activeUser.displayName,
              nextGamification
            )
          );
        } catch (gamErr) {
          const classified = classifySyncError(gamErr);
          console.warn('[ExactRun Sync] Gamification sync failed:', classified.detail);
          failedDetails.push({ label: 'gamification', error: classified });
        }

        try {
          const cloudProfile = await retryTransient(() =>
            fetchCloudProfile(activeUser.uid)
          );
          if (cloudProfile) {
            const savedProfile = saveRunnerProfile(cloudProfile);
            setProfile(savedProfile);
          } else {
            await retryTransient(() =>
              syncProfileToCloud(activeUser.uid, profileRef.current)
            );
          }
        } catch (profErr) {
          const classified = classifySyncError(profErr);
          console.warn('[ExactRun Sync] Profile sync failed:', classified.detail);
        }

        try {
          const [cloudScheduleState, cloudPlans] = await Promise.all([
            retryTransient(() => fetchCloudWeeklyScheduleState(activeUser.uid)),
            retryTransient(() => fetchCloudCoachPlans(activeUser.uid)),
          ]);
          const cloudScheduleRaw = cloudScheduleState.schedule;
          const cloudTombstones = cloudScheduleState.deletedCoachPlans;
          const localTombstones = loadPlanTombstones(activeUser.uid);
          const mergedTombstones = mergePlanTombstones(localTombstones, cloudTombstones);
          savePlanTombstones(activeUser.uid, mergedTombstones);

          const cloudScheduleUnfiltered =
            cloudScheduleRaw && !isPlaceholderWeeklySchedule(cloudScheduleRaw)
              ? cloudScheduleRaw
              : null;
          const cloudSchedule =
            cloudScheduleUnfiltered &&
            !isScheduleDeletedByTombstone(cloudScheduleUnfiltered, mergedTombstones)
              ? cloudScheduleUnfiltered
              : null;

          const { state: localScopedState } = loadUnifiedScheduleState(activeUser.uid);
          const localActiveSchedule =
            localScopedState.activeSchedule &&
            !isScheduleDeletedByTombstone(localScopedState.activeSchedule, mergedTombstones)
              ? localScopedState.activeSchedule
              : null;

          const mergedPlans = mergeCoachPlans(
            localScopedState.plans,
            cloudPlans,
            mergedTombstones
          );

          const localSchedMs = localActiveSchedule
            ? new Date(localActiveSchedule.updatedAtIso).getTime() || 0
            : 0;
          const cloudSchedMs = cloudSchedule
            ? new Date(cloudSchedule.updatedAtIso).getTime() || 0
            : 0;
          const winningSchedule =
            cloudSchedule && cloudSchedMs >= localSchedMs
              ? cloudSchedule
              : localActiveSchedule ?? cloudSchedule;

          const reconciled = reconcileUnifiedSchedule(mergedPlans, winningSchedule, {
            tombstones: mergedTombstones,
          });
          const persisted = persistUnifiedScheduleState(activeUser.uid, reconciled);
          setScheduleState(persisted);
          scheduleStateRef.current = persisted;

          if (shouldSyncTombstonesToCloud(mergedTombstones, cloudTombstones)) {
            await retryTransient(() =>
              syncDeletedCoachPlansToCloud(activeUser.uid, mergedTombstones)
            );
          }

          for (const cp of cloudPlans) {
            if (isPlanDeletedByTombstone(cp, mergedTombstones)) {
              await retryTransient(() =>
                deleteCloudCoachPlan(activeUser.uid, cp.id)
              );
            }
          }

          const cloudPlanMap = new Map(cloudPlans.map((p) => [p.id, p]));
          for (const plan of persisted.plans) {
            if (plan.status !== 'approved') continue;
            if (isPlanDeletedByTombstone(plan, mergedTombstones)) continue;
            const cloudMatch = cloudPlanMap.get(plan.id);
            const cloudMs = cloudMatch
              ? new Date(cloudMatch.updatedAtIso).getTime() || 0
              : 0;
            const localMs = new Date(plan.updatedAtIso).getTime() || 0;
            if (!cloudMatch || localMs > cloudMs) {
              await retryTransient(() =>
                syncCoachPlanToCloud(activeUser.uid, plan)
              );
            }
          }

          if (persisted.activeSchedule) {
            const persistedMs =
              new Date(persisted.activeSchedule.updatedAtIso).getTime() || 0;
            const cloudNeedsScheduleUpdate =
              !cloudSchedule ||
              persistedMs > cloudSchedMs ||
              cloudSchedule.sourcePlanId !== persisted.activeSchedule.sourcePlanId ||
              cloudSchedule.sourceWeekNumber !== persisted.activeSchedule.sourceWeekNumber;
            if (cloudNeedsScheduleUpdate) {
              await retryTransient(() =>
                syncWeeklyScheduleToCloud(activeUser.uid, persisted.activeSchedule!)
              );
            }
          } else if (cloudScheduleUnfiltered) {
            await retryTransient(() => clearCloudWeeklySchedule(activeUser.uid));
          }
        } catch (scheduleSyncErr) {
          const classified = classifySyncError(scheduleSyncErr);
          console.warn('[ExactRun Sync] Unified schedule sync failed:', classified.detail);
        }

        lastAutoRestoredUidRef.current = activeUser.uid;
        const remainingQueue = loadPendingSyncOps();
        const finalPending = countPendingTotal(loadRunHistory());
        setPendingSyncCount(finalPending);
        setQuarantinedSyncCount(remainingQueue.filter((op) => Boolean(op.quarantined)).length);

        if (finalPending === 0 && failedDetails.length === 0) {
          pendingCloudSyncRef.current = false;
          setAuthError(null);
          if (isManualRetry) {
            const syncedCount = Math.max(syncedOpsCount, syncedRunIds.size);
            showSyncNotice({
              tone: 'success',
              message:
                syncedCount > 0
                  ? `Synced ${syncedCount} ${syncedCount === 1 ? 'run' : 'runs'}`
                  : 'All runs are up to date',
            });
          }
        } else if (finalPending === 0) {
          pendingCloudSyncRef.current = false;
          clearTransientPausedBanner();
          if (isManualRetry && failedDetails.length > 0) {
            const first = failedDetails[0].error;
            showSyncNotice({
              tone: 'error',
              message: `Partial sync issue (${first.code}): ${first.summary}`,
            });
          }
        } else {
          pendingCloudSyncRef.current = remainingQueue.some((op) => !op.quarantined);
          const firstError =
            failedDetails[0]?.error ??
            (remainingQueue[0]?.lastError
              ? {
                  code: remainingQueue[0].lastErrorCode || 'unknown',
                  summary: remainingQueue[0].lastError,
                  detail: remainingQueue[0].lastError,
                  isRetryable: !remainingQueue[0].quarantined,
                }
              : null);
          const failCount = Math.max(failedDetails.length, finalPending);
          if (firstError) {
            const summary = normalizeSyncErrorSummary(
              firstError.code,
              firstError.summary || firstError.detail
            );
            const msg = `${failCount} failed (${firstError.code}): ${summary}`;
            setAuthError(msg);
            if (isManualRetry) {
              showSyncNotice({ tone: 'error', message: msg });
            }
          } else {
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            setAuthError(
              offline
                ? 'Offline right now. Local data is safe and will sync automatically when reconnected.'
                : 'Cloud sync paused temporarily. Local data remains safe and will retry automatically.'
            );
          }
        }
      } catch (err) {
        const classified = classifySyncError(err);
        console.error(
          `[ExactRun Sync] Foreground sync failed | path=${classified.path ?? 'n/a'} | code=${classified.code}`,
          classified.detail
        );
        pendingCloudSyncRef.current = classified.isRetryable;

        const latestRuns = loadRunHistory();
        const remainingQueue = loadPendingSyncOps();
        const pendingTotal = countPendingTotal(latestRuns);
        setPendingSyncCount(pendingTotal);
        setQuarantinedSyncCount(remainingQueue.filter((op) => Boolean(op.quarantined)).length);

        if (pendingTotal > 0 || isManualRetry) {
          const msg = classified.isRetryable
            ? `${classified.summary} (${classified.code}). Local data remains safe and will retry automatically.`
            : `Sync failed (${classified.code}): ${classified.summary}`;
          setAuthError(msg);
          if (isManualRetry) {
            showSyncNotice({ tone: 'error', message: msg });
          }
        } else {
          clearTransientPausedBanner();
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [showSyncNotice]
  );

  // Persist and restore Firebase Auth state reliably across refreshes, tabs, and PWAs
  useEffect(() => {
    let active = true;

    const applySignedInUser = (nextUser: User) => {
      setUser(nextUser);
      userRef.current = nextUser;
      setAuthReady(true);
      setAuthError(null);
      saveAuthSessionHint(nextUser.uid);
      setActiveRunStorageScope(nextUser.uid);
      const scopedRuns = loadRunHistory(nextUser.uid);
      setRuns(scopedRuns);
      setGamification(reconcileGamificationFromRuns(scopedRuns).state);
      const fallbackName = nextUser.displayName || 'Runner';
      setAthletePrivacy(loadLocalAthletePrivacy(nextUser.uid, fallbackName));
      setCustomWorkouts(loadLocalCustomWorkouts(nextUser.uid));
      if (
        lastAutoRestoredUidRef.current !== nextUser.uid ||
        pendingCloudSyncRef.current
      ) {
        void performCloudSyncForUser(nextUser);
      }
    };
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (!active) return;

      if (nextUser) {
        applySignedInUser(nextUser);
        const fallbackName = nextUser.displayName || 'Runner';
        setAthletePrivacy(loadLocalAthletePrivacy(nextUser.uid, fallbackName));
        setCustomWorkouts(loadLocalCustomWorkouts(nextUser.uid));
        void fetchMyAthletePrivacy(nextUser.uid).then((cloudPrivacy) => {
          if (active && cloudPrivacy) {
            setAthletePrivacy(saveLocalAthletePrivacy(nextUser.uid, cloudPrivacy));
          }
        });
        void fetchCloudCustomWorkouts(nextUser.uid).then((cloudWorkouts) => {
          if (active && cloudWorkouts.length > 0) {
            setCustomWorkouts((prev) => {
              const map = new Map<string, CustomWorkout>();
              for (const w of prev) map.set(w.id, w);
              for (const w of cloudWorkouts) {
                const existing = map.get(w.id);
                if (!existing || new Date(w.updatedAtIso).getTime() >= new Date(existing.updatedAtIso).getTime()) {
                  map.set(w.id, w);
                }
              }
              return saveLocalCustomWorkouts(nextUser.uid, Array.from(map.values()));
            });
          }
        });
        return;
      }

      // Wait for authStateReady + redirect result before concluding user is in Guest Mode
      if (!startupAuthResolvedRef.current) {
        return;
      }

      setUser(null);
      userRef.current = null;
      setAuthReady(true);
      setActiveRunStorageScope(null);
      const guestRuns = loadRunHistory(null);
      setRuns(guestRuns);
      setGamification(reconcileGamificationFromRuns(guestRuns).state);
      setAthletePrivacy(loadLocalAthletePrivacy(null, 'Runner'));
      setCustomWorkouts(loadLocalCustomWorkouts(null));
      lastAutoRestoredUidRef.current = null;
      pendingCloudSyncRef.current = false;
      clearAuthSessionHint();
    });

    void resolveStartupAuthState().then(({ user: resolvedUser, redirectErrorCode }) => {
      startupAuthResolvedRef.current = true;
      if (!active) return;

      if (resolvedUser) {
        applySignedInUser(resolvedUser);
        return;
      }

      setUser(null);
      userRef.current = null;
      setAuthReady(true);
      setAthletePrivacy(loadLocalAthletePrivacy(null, 'Runner'));
      setCustomWorkouts(loadLocalCustomWorkouts(null));
      lastAutoRestoredUidRef.current = null;
      pendingCloudSyncRef.current = false;
      clearAuthSessionHint();

      if (redirectErrorCode) {
        setAuthError(
          redirectErrorCode === 'auth/network-request-failed'
            ? 'Connection interrupted during Google Sign-In. Local runs are saved — please try again.'
            : 'Could not finish Google Sign-In redirect. Local runs remain safe.'
        );
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [performCloudSyncForUser]);

  // Recover pending cloud syncs and gently refresh auth token on tab return or reconnect
  useEffect(() => {
    const handleSessionAndSyncRecovery = () => {
      const activeUser = userRef.current;
      if (!activeUser) return;

      void activeUser.getIdToken(false).catch(() => {});

      if (
        screenRef.current !== 'live' &&
        (pendingCloudSyncRef.current || lastAutoRestoredUidRef.current !== activeUser.uid)
      ) {
        void performCloudSyncForUser(activeUser);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleSessionAndSyncRecovery();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleSessionAndSyncRecovery);
    window.addEventListener('online', handleSessionAndSyncRecovery);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleSessionAndSyncRecovery);
      window.removeEventListener('online', handleSessionAndSyncRecovery);
    };
  }, [performCloudSyncForUser]);

  // Flush any deferred cloud sync once an active live run finishes or returns to other tabs
  useEffect(() => {
    if (screen !== 'live' && pendingCloudSyncRef.current && userRef.current) {
      void performCloudSyncForUser(userRef.current);
    }
  }, [screen, performCloudSyncForUser]);

  // Clear any stale sync-paused banner whenever the pending sync queue reaches 0
  useEffect(() => {
    if (pendingSyncCount === 0 && !isSyncing) {
      setAuthError((prev) =>
        prev &&
        (prev.startsWith('Cloud sync paused temporarily') ||
          prev.startsWith('Offline right now') ||
          prev.includes('Cloud backup will retry automatically'))
          ? null
          : prev
      );
    }
  }, [pendingSyncCount, isSyncing]);

  const persistCurrentRunSnapshot = useCallback((forceImmediate = false) => {
    if (screenRef.current !== 'live') return;
    const nowMs = Date.now();
    if (
      !forceImmediate &&
      !shouldPersistRoutineSnapshot(
        nowMs,
        lastDraftSaveMsRef.current,
        hasDirtySnapshotRef.current,
        SNAPSHOT_ROUTINE_THROTTLE_MS
      )
    ) {
      return;
    }
    const pos = currentPositionRef.current;
    const saved = saveActiveRunSession({
      version: 1,
      sessionId: sessionIdRef.current,
      savedAtMs: nowMs,
      runStartIso: runStartIsoRef.current,
      runStartMs: runStartMsRef.current,
      targetKm: targetKmRef.current,
      goalConfig: goalConfigRef.current,
      goalTargetCompleted: goalTargetCompletedRef.current,
      intervalPhase: intervalStateRef.current?.phase,
      intervalRound: intervalStateRef.current?.round,
      intervalPhaseStartDistM: intervalStateRef.current?.phaseStartDistM,
      intervalPhaseStartElapsedSec: intervalStateRef.current?.phaseStartElapsedSec,
      isPaused: isPausedRef.current,
      autoPauseEnabled: autoPauseEnabledRef.current,
      isAutoPaused: isAutoPausedRef.current,
      lastMovementAtMs: lastMovementAtMsRef.current,
      accumulatedActiveMs: accumulatedActiveMsRef.current,
      activeSegmentStartMs: activeSegmentStartMsRef.current,
      lastRecordedKm: lastRecordedKmRef.current,
      lastSplitElapsedSec: lastSplitElapsedSecRef.current,
      splits: splitsRef.current,
      lastRecordedHalfKm: lastRecordedHalfKmRef.current,
      lastHalfKmSplitElapsedSec: lastHalfKmSplitElapsedSecRef.current,
      splits500m: splits500mRef.current,
      routeElevations: routeElevationsRef.current,
      lastKnownPosition: pos
        ? {
            lat: pos.lat,
            lng: pos.lng,
            accuracy: pos.accuracy,
            timestamp: pos.timestamp,
          }
        : null,
      processor: processorRef.current.exportSnapshot(),
    });
    if (saved) {
      lastDraftSaveMsRef.current = nowMs;
      hasDirtySnapshotRef.current = false;
    }
  }, []);

  const evaluateGoalAndIntervals = useCallback(
    (currentDistMeters: number, currentElapsedSec: number): boolean => {
      if (screenRef.current !== 'live') return false;
      const goal = goalConfigRef.current;
      if (goal.mode === 'free') return false;

      if (
        (goal.mode === 'distance' || goal.mode === 'target_pace') &&
        typeof goal.targetDistanceKm === 'number' &&
        goal.targetDistanceKm > 0 &&
        !goalTargetCompletedRef.current &&
        currentDistMeters >= goal.targetDistanceKm * 1000
      ) {
        goalTargetCompletedRef.current = true;
        paceCoachRef.current.markPriorityCue(Date.now());
        triggerGoalOrPhaseCue({
          enabled: voiceAlertsEnabledRef.current,
          cueMode: splitAlertCueModeRef.current,
          kind: 'goal',
          spokenText: `Target distance ${goal.targetDistanceKm.toFixed(1)} kilometers reached.`,
        });
        persistCurrentRunSnapshot(true);
        return true;
      }

      if (
        goal.mode === 'time' &&
        typeof goal.targetDurationSec === 'number' &&
        goal.targetDurationSec > 0 &&
        !goalTargetCompletedRef.current &&
        currentElapsedSec >= goal.targetDurationSec
      ) {
        goalTargetCompletedRef.current = true;
        paceCoachRef.current.markPriorityCue(Date.now());
        triggerGoalOrPhaseCue({
          enabled: voiceAlertsEnabledRef.current,
          cueMode: splitAlertCueModeRef.current,
          kind: 'goal',
          spokenText: 'Time goal complete. Great run!',
        });
        persistCurrentRunSnapshot(true);
        return true;
      }

      if (goal.mode === 'intervals' && intervalStateRef.current) {
        const st = intervalStateRef.current;
        const workMeters = goal.workDistanceMeters ?? 500;
        const restSec = goal.restDurationSec ?? 60;

        if (st.phase === 'work' && currentDistMeters - st.phaseStartDistM >= workMeters) {
          if (st.round >= st.totalRounds) {
            const nextState: IntervalLiveState = {
              ...st,
              phase: 'done',
              phaseStartDistM: currentDistMeters,
              phaseStartElapsedSec: currentElapsedSec,
            };
            intervalStateRef.current = nextState;
            setIntervalState(nextState);
            goalTargetCompletedRef.current = true;
            paceCoachRef.current.markPriorityCue(Date.now());
            triggerGoalOrPhaseCue({
              enabled: voiceAlertsEnabledRef.current,
              cueMode: splitAlertCueModeRef.current,
              kind: 'goal',
              spokenText: 'Intervals complete. Great workout!',
            });
            persistCurrentRunSnapshot(true);
            return true;
          } else {
            const nextState: IntervalLiveState = {
              ...st,
              phase: 'rest',
              phaseStartDistM: currentDistMeters,
              phaseStartElapsedSec: currentElapsedSec,
            };
            intervalStateRef.current = nextState;
            setIntervalState(nextState);
            paceCoachRef.current.markPriorityCue(Date.now());
            triggerGoalOrPhaseCue({
              enabled: voiceAlertsEnabledRef.current,
              cueMode: splitAlertCueModeRef.current,
              kind: 'work_done',
              spokenText: `Interval ${st.round} complete. Rest ${restSec} seconds.`,
            });
            persistCurrentRunSnapshot(true);
            return true;
          }
        } else if (
          st.phase === 'rest' &&
          currentElapsedSec - st.phaseStartElapsedSec >= restSec
        ) {
          const nextRound = st.round + 1;
          const nextState: IntervalLiveState = {
            ...st,
            phase: 'work',
            round: nextRound,
            phaseStartDistM: currentDistMeters,
            phaseStartElapsedSec: currentElapsedSec,
          };
          intervalStateRef.current = nextState;
          setIntervalState(nextState);
          paceCoachRef.current.markPriorityCue(Date.now());
          triggerGoalOrPhaseCue({
            enabled: voiceAlertsEnabledRef.current,
            cueMode: splitAlertCueModeRef.current,
            kind: 'rest_done',
            spokenText: `Rest complete. Start interval ${nextRound} of ${st.totalRounds}.`,
          });
          persistCurrentRunSnapshot(true);
          return true;
        }
      }
      return false;
    },
    [persistCurrentRunSnapshot]
  );

  const getCurrentElapsedSec = useCallback((): number => {
    let totalMs = accumulatedActiveMsRef.current;
    if (
      activeSegmentStartMsRef.current !== null &&
      !isPausedRef.current &&
      !isAutoPausedRef.current
    ) {
      totalMs += Math.max(0, Date.now() - activeSegmentStartMsRef.current);
    }
    return Math.max(0, totalMs / 1000);
  }, []);

  const evaluatePaceCoaching = useCallback(
    (currentPaceSecPerKm: number | null, movingElapsedSec: number, nowMs: number) => {
      if (screenRef.current !== 'live') return;
      const isGpsReliable =
        (signalQualityRef.current === 'strong' || signalQualityRef.current === 'good') &&
        !isGpsStaleRef.current;
      const decision = paceCoachRef.current.evaluate({
        nowMs,
        goal: goalConfigRef.current,
        currentPaceSecPerKm,
        movingElapsedSec,
        isPaused: isPausedRef.current,
        isAutoPaused: isAutoPausedRef.current,
        isGpsReliable,
        isSpeechBusy: isSpeechActive(),
        isGoalCompleted: goalTargetCompletedRef.current,
        voiceEnabled:
          voiceAlertsEnabledRef.current && splitAlertCueModeRef.current === 'voice',
      });
      if (decision.shouldAnnounce && decision.zone && decision.message) {
        const spoken = announcePaceCoaching({
          enabled: voiceAlertsEnabledRef.current,
          cueMode: splitAlertCueModeRef.current,
          message: decision.message,
        });
        if (spoken) {
          paceCoachRef.current.markAnnounced(decision.zone, nowMs);
        }
      }
    },
    []
  );

  const showSplitNotification = useCallback((split: SplitRecord) => {
    setActiveSplitBanner(split);
    if (splitBannerTimerRef.current !== null) {
      window.clearTimeout(splitBannerTimerRef.current);
    }
    splitBannerTimerRef.current = window.setTimeout(() => {
      setActiveSplitBanner(null);
    }, 5200);
  }, []);

  const handleIncomingReading = useCallback(
    (reading: GpsReading) => {
      // Ignore late/in-flight callbacks while GPS tracking should be stopped
      if (!shouldRunGpsWatch(screenRef.current, isPausedRef.current)) {
        return;
      }

      const nowMs = Date.now();
      // Reject clearly invalid coordinates/accuracy before mutating signal indicators or map marker
      if (
        !Number.isFinite(reading.timestamp) ||
        !isValidGpsCoordinate(reading.lat, reading.lng, reading.accuracy)
      ) {
        return;
      }
      // Reject stale OS-cached fixes replayed immediately after screen unlock or tab wake
      if (
        reading.timestamp > 1_000_000_000_000 &&
        nowMs - reading.timestamp > 20_000
      ) {
        if (screenRef.current === 'live' && !isPausedRef.current) {
          isGpsStaleRef.current = true;
          setIsGpsStale(true);
          paceCoachRef.current.clearPendingCandidate();
        }
        return;
      }

      // Fresh valid GPS fix received: cancel startup fallback and reset watchdog backoff
      if (startupFallbackTimerRef.current !== null) {
        window.clearTimeout(startupFallbackTimerRef.current);
        startupFallbackTimerRef.current = null;
      }
      watchdogBackoffStepRef.current = 0;

      lastGpsEventMsRef.current = nowMs;
      isGpsStaleRef.current = false;
      setIsGpsStale(false);
      const quality = classifySignalQuality(reading.accuracy);
      signalQualityRef.current = quality;
      setSignalQuality(quality);
      setAccuracyMeters(reading.accuracy);
      setGpsError(null);
      const safeAlt = sanitizeAltitude(reading.altitude);
      const nextPosition = {
        lat: reading.lat,
        lng: reading.lng,
        accuracy: reading.accuracy,
        timestamp: reading.timestamp,
      };
      currentPositionRef.current = {
        ...nextPosition,
        altitude: safeAlt,
      };
      setCurrentPosition(nextPosition);

      if (screenRef.current !== 'live' || isPausedRef.current) {
        return;
      }

      // If Smart Auto-Pause is active, watch for genuine movement before resuming timer
      if (isAutoPausedRef.current) {
        if (reading.accuracy <= 15) {
          const anchor = autoPauseAnchorRef.current;
          if (!anchor) {
            autoPauseAnchorRef.current = {
              lat: reading.lat,
              lng: reading.lng,
              timestamp: reading.timestamp,
            };
            return;
          }
          const distFromAnchor = haversineMeters(
            anchor.lat,
            anchor.lng,
            reading.lat,
            reading.lng
          );
          if (distFromAnchor >= 6.5) {
            const candidate = autoPauseCandidateRef.current;
            const dtAnchorSec =
              reading.timestamp > anchor.timestamp
                ? (reading.timestamp - anchor.timestamp) / 1000
                : null;
            let confirmedResume = isValidAutoPauseResume({
              distFromAnchorM: distFromAnchor,
              accuracyM: reading.accuracy,
              dtAnchorSec,
              dopplerSpeedMps: reading.speed ?? null,
            });
            if (!confirmedResume && candidate) {
              const dtCand = (reading.timestamp - candidate.timestamp) / 1000;
              if (dtCand >= 0.8 && dtCand <= 12) {
                const candDist = haversineMeters(
                  candidate.lat,
                  candidate.lng,
                  reading.lat,
                  reading.lng
                );
                const candSpeed = candDist / dtCand;
                if (candSpeed >= 0.7 && candSpeed <= 13.0) {
                  confirmedResume = true;
                }
              }
            }
            if (!confirmedResume) {
              autoPauseCandidateRef.current = {
                lat: reading.lat,
                lng: reading.lng,
                timestamp: reading.timestamp,
              };
              return;
            }

            // Confirmed movement resumed -> exit Auto-Pause cleanly without losing route points
            isAutoPausedRef.current = false;
            setIsAutoPaused(false);
            autoPauseAnchorRef.current = null;
            autoPauseCandidateRef.current = null;
            paceCoachRef.current.clearPendingCandidate();
            activeSegmentStartMsRef.current = nowMs;
            lastMovementAtMsRef.current = nowMs;
            processorRef.current.resetAnchorOnResume();
            lastReadingDistanceMetersRef.current = processorRef.current.getDistanceMeters();
            lastReadingElapsedSecRef.current = getCurrentElapsedSec();
            void wakeLockRef.current.acquire().then((locked) => setWakeLockActive(locked));
            hasDirtySnapshotRef.current = true;
            persistCurrentRunSnapshot(true);
          } else {
            autoPauseCandidateRef.current = null;
            return;
          }
        } else {
          return;
        }
      }

      const prevDistMeters = lastReadingDistanceMetersRef.current;
      const prevElapsedSec = lastReadingElapsedSecRef.current;

      const result = processorRef.current.processReading(
        reading.lat,
        reading.lng,
        reading.accuracy,
        reading.timestamp,
        {
          speed: reading.speed,
          heading: reading.heading,
        }
      );

      setDistanceMeters(result.totalDistanceMeters);
      setLiveCurrentPaceSecPerKm(result.currentPaceSecPerKm);
      if (result.accepted) {
        setLiveAvgPaceSecPerKm(result.avgPaceSecPerKm);
        if (result.deltaMeters >= 2.0 || processorRef.current.getRoute().length <= 1) {
          lastMovementAtMsRef.current = nowMs;
        }
        routeElevationsRef.current.push(sanitizeAltitude(reading.altitude));
      }

      if (result.accepted) {
        hasDirtySnapshotRef.current = true;
        let crossedSplitMilestone = false;
        const updatedRoute = processorRef.current
          .getRoute()
          .map((pt) => [pt.lat, pt.lng] as [number, number]);
        setRoute(updatedRoute);

        const newDistMeters = result.totalDistanceMeters;
        const nowElapsedSec = getCurrentElapsedSec();
        setElapsedSec(nowElapsedSec);
        const avgPaceNow =
          result.avgPaceSecPerKm ??
          (newDistMeters >= 50 && nowElapsedSec >= 10
            ? nowElapsedSec / (newDistMeters / 1000)
            : null);

        const goalOrIntervalCueFired = evaluateGoalAndIntervals(
          newDistMeters,
          nowElapsedSec
        );

        // Check for completed 500m (0.50 km) splits (supports multi-split batch catch-up)
        const completedHalfKm = Math.floor(newDistMeters / 500);
        if (completedHalfKm > lastRecordedHalfKmRef.current) {
          crossedSplitMilestone = true;
          let latestHalfSplit: SplitRecord | null = null;
          while (lastRecordedHalfKmRef.current < completedHalfKm) {
            const nextHalfIdx = lastRecordedHalfKmRef.current + 1;
            const markMeters = nextHalfIdx * 500;
            const { markElapsedSec, splitDurationSec: halfSplitDur } =
              computeInterpolatedSplitMark({
                markMeters,
                prevDistMeters,
                newDistMeters,
                prevElapsedSec,
                nowElapsedSec,
                lastSplitElapsedSec: lastHalfKmSplitElapsedSecRef.current,
              });
            const newHalfSplit: SplitRecord = {
              kmIndex: nextHalfIdx,
              splitDurationSec: halfSplitDur,
              cumulativeDurationSec: markElapsedSec,
              paceSecPerKm: halfSplitDur / 0.5,
            };
            lastRecordedHalfKmRef.current = nextHalfIdx;
            lastHalfKmSplitElapsedSecRef.current = markElapsedSec;
            splits500mRef.current = [...splits500mRef.current, newHalfSplit];
            latestHalfSplit = newHalfSplit;
          }
          setSplits500m(splits500mRef.current);

          if (latestHalfSplit && splitAlertIntervalRef.current === '500m') {
            const cueKey = `500m-${latestHalfSplit.kmIndex}`;
            if (!firedSplitCuesRef.current.has(cueKey)) {
              firedSplitCuesRef.current.add(cueKey);
              paceCoachRef.current.markPriorityCue(nowMs);
              showSplitNotification(latestHalfSplit);
              if (!goalOrIntervalCueFired) {
                triggerSplitCue({
                  enabled: voiceAlertsEnabledRef.current,
                  interval: '500m',
                  cueMode: splitAlertCueModeRef.current,
                  splitIndex: latestHalfSplit.kmIndex,
                  cumulativeDurationSec: latestHalfSplit.cumulativeDurationSec,
                  splitPaceSecPerKm: latestHalfSplit.paceSecPerKm,
                  avgPaceSecPerKm: avgPaceNow,
                  cumulativeDistanceKm: newDistMeters / 1000,
                });
              }
            }
          }
        }

        // Check for completed 1.00 km splits
        const completedKm = Math.floor(newDistMeters / 1000);
        if (completedKm > lastRecordedKmRef.current) {
          crossedSplitMilestone = true;
          let latestCompletedSplit: SplitRecord | null = null;

          while (lastRecordedKmRef.current < completedKm) {
            const nextKm = lastRecordedKmRef.current + 1;
            const markMeters = nextKm * 1000;
            const { markElapsedSec, splitDurationSec: splitDur } =
              computeInterpolatedSplitMark({
                markMeters,
                prevDistMeters,
                newDistMeters,
                prevElapsedSec,
                nowElapsedSec,
                lastSplitElapsedSec: lastSplitElapsedSecRef.current,
              });
            const newSplit: SplitRecord = {
              kmIndex: nextKm,
              splitDurationSec: splitDur,
              cumulativeDurationSec: markElapsedSec,
              paceSecPerKm: splitDur,
            };
            lastRecordedKmRef.current = nextKm;
            lastSplitElapsedSecRef.current = markElapsedSec;
            splitsRef.current = [...splitsRef.current, newSplit];
            latestCompletedSplit = newSplit;
          }

          setSplits(splitsRef.current);
          if (latestCompletedSplit && splitAlertIntervalRef.current === '1km') {
            const cueKey = `1km-${latestCompletedSplit.kmIndex}`;
            if (!firedSplitCuesRef.current.has(cueKey)) {
              firedSplitCuesRef.current.add(cueKey);
              paceCoachRef.current.markPriorityCue(nowMs);
              showSplitNotification(latestCompletedSplit);
              if (!goalOrIntervalCueFired) {
                triggerSplitCue({
                  enabled: voiceAlertsEnabledRef.current,
                  interval: '1km',
                  cueMode: splitAlertCueModeRef.current,
                  splitIndex: latestCompletedSplit.kmIndex,
                  cumulativeDurationSec: latestCompletedSplit.cumulativeDurationSec,
                  splitPaceSecPerKm: latestCompletedSplit.splitDurationSec,
                  avgPaceSecPerKm: avgPaceNow,
                  cumulativeDistanceKm: newDistMeters / 1000,
                });
              }
            }
          }
        }

        lastReadingDistanceMetersRef.current = newDistMeters;
        lastReadingElapsedSecRef.current = nowElapsedSec;
        evaluatePaceCoaching(result.currentPaceSecPerKm, nowElapsedSec, nowMs);
        // Immediate save on first anchor point and 500m/1km split milestones; throttle routine points
        persistCurrentRunSnapshot(crossedSplitMilestone || updatedRoute.length === 1);
      } else {
        evaluatePaceCoaching(result.currentPaceSecPerKm, getCurrentElapsedSec(), nowMs);
      }
    },
    [
      evaluateGoalAndIntervals,
      evaluatePaceCoaching,
      getCurrentElapsedSec,
      persistCurrentRunSnapshot,
      showSplitNotification,
    ]
  );

  const stopGpsWatch = useCallback(() => {
    if (startupFallbackTimerRef.current !== null) {
      window.clearTimeout(startupFallbackTimerRef.current);
      startupFallbackTimerRef.current = null;
    }
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const startGpsWatch = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setSignalQuality('unavailable');
      setGpsError('Geolocation is not supported by this browser.');
      return;
    }

    stopGpsWatch();

    lastWatchRestartMsRef.current = Date.now();
    setSignalQuality((prev) => (prev === 'denied' ? 'acquiring' : prev));
    setGpsError(null);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        handleIncomingReading({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
          altitude: sanitizeAltitude(pos.coords.altitude),
          speed: sanitizeDopplerSpeed(pos.coords.speed),
          heading: sanitizeHeading(pos.coords.heading),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          stopGpsWatch();
          setSignalQuality('denied');
          setGpsError(
            'Location permission denied. Enable location access to track GPS distance.'
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setSignalQuality('acquiring');
          setGpsError('Position unavailable indoors or weak satellite view.');
        } else if (err.code === err.TIMEOUT) {
          // Keep watchPosition alive; indicate acquiring if no lock yet
          setSignalQuality((prev) =>
            prev === 'strong' || prev === 'good' ? prev : 'acquiring'
          );
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 8000,
      }
    );

    // Fallback single getCurrentPosition only if watchPosition stays silent during initial lock
    const watchStartedAtMs = lastWatchRestartMsRef.current;
    startupFallbackTimerRef.current = window.setTimeout(() => {
      startupFallbackTimerRef.current = null;
      if (!shouldRunGpsWatch(screenRef.current, isPausedRef.current)) return;
      if (lastGpsEventMsRef.current >= watchStartedAtMs) return;
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          handleIncomingReading({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestamp: pos.timestamp || Date.now(),
            altitude: sanitizeAltitude(pos.coords.altitude),
            speed: sanitizeDopplerSpeed(pos.coords.speed),
            heading: sanitizeHeading(pos.coords.heading),
          });
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            stopGpsWatch();
            setSignalQuality('denied');
            setGpsError(
              'Location permission blocked. Allow location access for ExactRun and tap Enable GPS.'
            );
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 10000,
        }
      );
    }, STARTUP_FALLBACK_DELAY_MS);
  }, [handleIncomingReading, stopGpsWatch]);

  const requestInitialOrRetryGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setSignalQuality('unavailable');
      setGpsError('Geolocation is not supported by this browser.');
      return;
    }
    if (!shouldRunGpsWatch(screenRef.current, isPausedRef.current)) {
      return;
    }
    watchdogBackoffStepRef.current = 0;
    startGpsWatch();
  }, [startGpsWatch]);

  const refreshGpsOnForeground = useCallback(
    (reason: 'foreground' | 'watchdog' = 'foreground') => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
      if (!shouldRunGpsWatch(screenRef.current, isPausedRef.current)) return;
      if (
        signalQualityRef.current === 'denied' ||
        signalQualityRef.current === 'unavailable'
      ) {
        return;
      }

      const now = Date.now();
      if (now - lastForegroundSyncMsRef.current < 1000) return;
      lastForegroundSyncMsRef.current = now;

      // If watcher was unexpectedly stopped while it should be active, start it cleanly
      if (watchIdRef.current === null) {
        watchdogBackoffStepRef.current = 0;
        startGpsWatch();
        return;
      }

      const isSilent =
        lastGpsEventMsRef.current === 0 ||
        now - lastGpsEventMsRef.current > (reason === 'watchdog' ? WATCHDOG_STALE_MS : 4_000);

      // Keep healthy active watchPosition instances untouched
      if (!isSilent) {
        return;
      }

      const shouldRestart = shouldRestartWatchdog(
        lastGpsEventMsRef.current,
        lastWatchRestartMsRef.current,
        now,
        watchdogBackoffStepRef.current,
        reason === 'watchdog' ? WATCHDOG_STALE_MS : 4_000
      );

      if (reason === 'watchdog' && !shouldRestart) {
        return;
      }

      // Request an immediate fresh high-accuracy fix after wake-up or backoff-gated stall recovery
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          handleIncomingReading({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestamp: pos.timestamp || Date.now(),
            altitude: sanitizeAltitude(pos.coords.altitude),
            speed: sanitizeDopplerSpeed(pos.coords.speed),
            heading: sanitizeHeading(pos.coords.heading),
          });
        },
        () => {
          // Non-fatal: active watchPosition handles ongoing retries
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 8000,
        }
      );

      // Restart stalled watchPosition with progressive backoff (15s -> 30s -> 60s).
      // Only escalate backoff on watchdog stall cycles, not routine foreground unlock wakeups.
      if (shouldRestart) {
        if (reason === 'watchdog') {
          watchdogBackoffStepRef.current = Math.min(
            WATCHDOG_BACKOFF_STEPS_MS.length - 1,
            watchdogBackoffStepRef.current + 1
          );
        }
        if (
          screenRef.current === 'live' &&
          !isPausedRef.current &&
          lastGpsEventMsRef.current > 0
        ) {
          setIsGpsStale(true);
        }
        startGpsWatch();
      }
    },
    [handleIncomingReading, startGpsWatch]
  );

  // Lifecycle-gated GPS watcher: active on Calibration and live unpaused runs (including auto-pause);
  // stopped on History, Rank, Profile, Summary, and manual pause.
  useEffect(() => {
    if (shouldRunGpsWatch(screen, isPaused)) {
      if (
        watchIdRef.current === null &&
        signalQualityRef.current !== 'denied' &&
        signalQualityRef.current !== 'unavailable'
      ) {
        watchdogBackoffStepRef.current = 0;
        startGpsWatch();
      }
    } else {
      watchdogBackoffStepRef.current = 0;
      stopGpsWatch();
    }
  }, [screen, isPaused, startGpsWatch, stopGpsWatch]);

  // Upfront permissions & audio/speech readiness on app launch
  useEffect(() => {
    primeSpeechVoices();

    let permissionStatus: PermissionStatus | null = null;
    let cancelled = false;

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      void navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (cancelled) return;
          permissionStatus = status;
          if (status.state === 'denied') {
            stopGpsWatch();
            setSignalQuality('denied');
            setGpsError(
              'Location permission blocked. Allow location access for ExactRun and tap Enable GPS.'
            );
          }
          status.onchange = () => {
            if (status.state === 'granted') {
              if (shouldRunGpsWatch(screenRef.current, isPausedRef.current)) {
                requestInitialOrRetryGps();
              }
            } else if (status.state === 'denied') {
              stopGpsWatch();
              setSignalQuality('denied');
              setGpsError(
                'Location permission blocked. Allow location access for ExactRun and tap Enable GPS.'
              );
            }
          };
        })
        .catch(() => {
          // Ignore browsers without Permissions API support for geolocation
        });
    }

    const handleFirstInteraction = () => {
      unlockAudio();
      unlockSpeech();
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('touchstart', handleFirstInteraction);
    };

    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { passive: true });
    window.addEventListener('touchstart', handleFirstInteraction, { passive: true });

    return () => {
      cancelled = true;
      if (permissionStatus) {
        permissionStatus.onchange = null;
      }
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('touchstart', handleFirstInteraction);
      stopGpsWatch();
      void wakeLockRef.current.release();
      if (splitBannerTimerRef.current !== null) {
        window.clearTimeout(splitBannerTimerRef.current);
      }
    };
  }, [requestInitialOrRetryGps, stopGpsWatch]);

  // Second-aligned wall-clock elapsed timer (~1 Hz, zero drift), Auto-Pause 10s idle detector,
  // backoff-gated GPS stall watchdog & throttled dirty-only snapshot flush
  useEffect(() => {
    if (screen !== 'live') {
      setIsGpsStale(false);
      return;
    }

    let disposed = false;
    let uiTickTimeoutId: number | null = null;

    const runUiTick = () => {
      if (disposed) return;
      const nowMs = Date.now();
      const activeMovingSec = getCurrentElapsedSec();
      const totalElapsedMs = Math.max(0, nowMs - runStartMsRef.current);
      setElapsedSec(activeMovingSec);
      setTotalElapsedSec(totalElapsedMs / 1000);

      if (!isPausedRef.current && !isAutoPausedRef.current) {
        evaluateGoalAndIntervals(
          processorRef.current.getDistanceMeters(),
          activeMovingSec
        );
      }

      if (
        autoPauseEnabledRef.current &&
        !isPausedRef.current &&
        !isAutoPausedRef.current &&
        activeMovingSec >= 5 &&
        nowMs - lastMovementAtMsRef.current >= 10_000
      ) {
        if (activeSegmentStartMsRef.current !== null) {
          accumulatedActiveMsRef.current += Math.max(
            0,
            nowMs - activeSegmentStartMsRef.current
          );
          activeSegmentStartMsRef.current = null;
        }
        const lastPt = processorRef.current.getRoute().slice(-1)[0];
        if (lastPt) {
          autoPauseAnchorRef.current = {
            lat: lastPt.lat,
            lng: lastPt.lng,
            timestamp: lastPt.timestamp,
          };
        } else if (currentPositionRef.current) {
          autoPauseAnchorRef.current = {
            lat: currentPositionRef.current.lat,
            lng: currentPositionRef.current.lng,
            timestamp: currentPositionRef.current.timestamp,
          };
        }
        autoPauseCandidateRef.current = null;
        isAutoPausedRef.current = true;
        setIsAutoPaused(true);
        paceCoachRef.current.clearPendingCandidate();
        cancelSpeech();
        setElapsedSec(getCurrentElapsedSec());
        hasDirtySnapshotRef.current = true;
        persistCurrentRunSnapshot(true);
      }

      const alignRefMs =
        !isPausedRef.current && !isAutoPausedRef.current
          ? activeMovingSec * 1000
          : totalElapsedMs;
      const nextDelayMs = getNextSecondTickDelayMs(alignRefMs);
      uiTickTimeoutId = window.setTimeout(runUiTick, nextDelayMs);
    };

    const initialAlignMs =
      !isPausedRef.current && !isAutoPausedRef.current
        ? getCurrentElapsedSec() * 1000
        : Math.max(0, Date.now() - runStartMsRef.current);
    uiTickTimeoutId = window.setTimeout(
      runUiTick,
      getNextSecondTickDelayMs(initialAlignMs)
    );

    const snapshotTimer = window.setInterval(() => {
      persistCurrentRunSnapshot(false);
    }, SNAPSHOT_ROUTINE_THROTTLE_MS);

    const gpsWatchdogTimer = window.setInterval(() => {
      if (isPausedRef.current) {
        isGpsStaleRef.current = false;
        setIsGpsStale(false);
        return;
      }
      const nowMs = Date.now();
      const referenceMs =
        lastGpsEventMsRef.current > 0 ? lastGpsEventMsRef.current : runStartMsRef.current;
      const sinceLastGpsMs = nowMs - referenceMs;
      if (sinceLastGpsMs > WATCHDOG_STALE_MS) {
        isGpsStaleRef.current = true;
        setIsGpsStale(true);
        setLiveCurrentPaceSecPerKm(null);
        paceCoachRef.current.clearPendingCandidate();
        refreshGpsOnForeground('watchdog');
      } else {
        const currentPace = processorRef.current.getCurrentPaceSecPerKm(nowMs);
        setLiveCurrentPaceSecPerKm(currentPace);
        evaluatePaceCoaching(currentPace, getCurrentElapsedSec(), nowMs);
      }
    }, 4000);

    return () => {
      disposed = true;
      if (uiTickTimeoutId !== null) {
        window.clearTimeout(uiTickTimeoutId);
      }
      window.clearInterval(snapshotTimer);
      window.clearInterval(gpsWatchdogTimer);
    };
  }, [
    screen,
    evaluateGoalAndIntervals,
    evaluatePaceCoaching,
    getCurrentElapsedSec,
    persistCurrentRunSnapshot,
    refreshGpsOnForeground,
  ]);

  // Background & screen-off lifecycle: snapshot, graceful Wake Lock release, and foreground GPS/time resync
  useEffect(() => {
    const handleForegroundRestore = () => {
      if (screenRef.current === 'live') {
        setElapsedSec(getCurrentElapsedSec());
        setTotalElapsedSec(Math.max(0, (Date.now() - runStartMsRef.current) / 1000));
        if (!isPausedRef.current) {
          void wakeLockRef.current.acquire().then((active) => {
            setWakeLockActive(active);
          });
        }
      }
      if (shouldRunGpsWatch(screenRef.current, isPausedRef.current)) {
        refreshGpsOnForeground('foreground');
      }
    };

    const handleDraftSaveOnly = () => {
      if (screenRef.current === 'live') {
        persistCurrentRunSnapshot(true);
      }
    };

    const handleBackgroundPause = () => {
      if (screenRef.current === 'live') {
        persistCurrentRunSnapshot(true);
      }
      if (shouldStopWatchOnBackground(screenRef.current, countdownActiveRef.current)) {
        stopGpsWatch();
      }
      void wakeLockRef.current.release();
      setWakeLockActive(false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleBackgroundPause();
      } else if (document.visibilityState === 'visible') {
        handleForegroundRestore();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('freeze', handleBackgroundPause);
    document.addEventListener('resume', handleForegroundRestore);
    window.addEventListener('pagehide', handleBackgroundPause);
    window.addEventListener('beforeunload', handleDraftSaveOnly);
    window.addEventListener('blur', handleDraftSaveOnly);
    window.addEventListener('pageshow', handleForegroundRestore);
    window.addEventListener('focus', handleForegroundRestore);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('freeze', handleBackgroundPause);
      document.removeEventListener('resume', handleForegroundRestore);
      window.removeEventListener('pagehide', handleBackgroundPause);
      window.removeEventListener('beforeunload', handleDraftSaveOnly);
      window.removeEventListener('blur', handleDraftSaveOnly);
      window.removeEventListener('pageshow', handleForegroundRestore);
      window.removeEventListener('focus', handleForegroundRestore);
    };
  }, [getCurrentElapsedSec, persistCurrentRunSnapshot, refreshGpsOnForeground, stopGpsWatch]);

  const startRunActive = useCallback(async () => {
    unlockAudio();
    unlockSpeech();
    processorRef.current.reset();
    const startNowMs = Date.now();
    isFinishingRunRef.current = false;
    sessionIdRef.current = `run_${startNowMs}_${Math.random().toString(36).slice(2, 7)}`;
    runStartIsoRef.current = new Date(startNowMs).toISOString();
    runStartMsRef.current = startNowMs;
    lastMovementAtMsRef.current = startNowMs;
    autoPauseAnchorRef.current = null;
    autoPauseCandidateRef.current = null;
    routeElevationsRef.current = [];
    firedSplitCuesRef.current = new Set();

    accumulatedActiveMsRef.current = 0;
    activeSegmentStartMsRef.current = startNowMs;
    lastRecordedKmRef.current = 0;
    lastSplitElapsedSecRef.current = 0;
    splitsRef.current = [];
    lastRecordedHalfKmRef.current = 0;
    lastHalfKmSplitElapsedSecRef.current = 0;
    splits500mRef.current = [];
    lastReadingDistanceMetersRef.current = 0;
    lastReadingElapsedSecRef.current = 0;

    setIsPaused(false);
    isPausedRef.current = false;
    setIsAutoPaused(false);
    isAutoPausedRef.current = false;
    isGpsStaleRef.current = false;
    setIsGpsStale(false);
    watchdogBackoffStepRef.current = 0;
    hasDirtySnapshotRef.current = false;
    goalTargetCompletedRef.current = false;
    paceCoachRef.current.reset();

    const currentGoal = goalConfigRef.current;
    if (currentGoal.mode === 'intervals') {
      const initInterval: IntervalLiveState = {
        phase: 'work',
        round: 1,
        totalRounds: currentGoal.intervalRounds ?? 5,
        phaseStartDistM: 0,
        phaseStartElapsedSec: 0,
      };
      intervalStateRef.current = initInterval;
      setIntervalState(initInterval);
    } else {
      intervalStateRef.current = null;
      setIntervalState(null);
    }

    setDistanceMeters(0);
    setElapsedSec(0);
    setTotalElapsedSec(0);
    setLiveAvgPaceSecPerKm(null);
    setLiveCurrentPaceSecPerKm(null);
    setRoute([]);
    setSplits([]);
    setSplits500m([]);
    setActiveSplitBanner(null);

    // Seed origin only if live GPS already holds a valid, fresh (<= 6s) reading
    if (
      currentPosition &&
      isValidGpsCoordinate(
        currentPosition.lat,
        currentPosition.lng,
        currentPosition.accuracy
      ) &&
      currentPosition.accuracy <= 15 &&
      Date.now() - currentPosition.timestamp <= 6_000
    ) {
      const seedRes = processorRef.current.processReading(
        currentPosition.lat,
        currentPosition.lng,
        currentPosition.accuracy,
        currentPosition.timestamp
      );
      if (seedRes.accepted) {
        routeElevationsRef.current.push(
          sanitizeAltitude(currentPositionRef.current?.altitude)
        );
        setRoute(
          processorRef.current
            .getRoute()
            .map((pt) => [pt.lat, pt.lng] as [number, number])
        );
      }
    }

    setScreen('live');
    screenRef.current = 'live';
    persistCurrentRunSnapshot(true);

    const locked = await wakeLockRef.current.acquire();
    setWakeLockActive(locked);
  }, [currentPosition, persistCurrentRunSnapshot]);

  const handleRequestStartRun = useCallback(() => {
    // Avoid launching a GPS-dependent run when location permission is denied or unavailable
    if (signalQuality === 'denied' || signalQuality === 'unavailable') {
      requestInitialOrRetryGps();
      return;
    }
    unlockAudio();
    unlockSpeech();
    if (countdownSec === 0) {
      void startRunActive();
      return;
    }
    void wakeLockRef.current.acquire().then((locked) => {
      if (locked) setWakeLockActive(true);
    });
    playCountdownTick(false);
    setCountdownSession({
      startTimestamp: performance.now(),
      durationMs: countdownSec * 1000,
    });
  }, [countdownSec, requestInitialOrRetryGps, signalQuality, startRunActive]);

  const handleCountdownCompleteOrSkip = useCallback(() => {
    setCountdownSession(null);
    if (screenRef.current === 'live') return;
    playCountdownTick(true);
    void startRunActive();
  }, [startRunActive]);

  const handleCountdownCancel = useCallback(() => {
    setCountdownSession(null);
    void wakeLockRef.current.release();
    setWakeLockActive(false);
  }, []);

  const handleSelectCountdownSec = useCallback((sec: CountdownDuration) => {
    setCountdownSec(sec);
    saveCountdownSec(sec);
  }, []);

  const handleTogglePause = useCallback(() => {
    if (isPausedRef.current) {
      // Manual resume
      const nowMs = Date.now();
      activeSegmentStartMsRef.current = nowMs;
      lastMovementAtMsRef.current = nowMs;
      autoPauseAnchorRef.current = null;
      autoPauseCandidateRef.current = null;
      processorRef.current.resetAnchorOnResume();
      lastReadingDistanceMetersRef.current = processorRef.current.getDistanceMeters();
      lastReadingElapsedSecRef.current = getCurrentElapsedSec();
      setIsPaused(false);
      isPausedRef.current = false;
      setIsAutoPaused(false);
      isAutoPausedRef.current = false;
      watchdogBackoffStepRef.current = 0;
      paceCoachRef.current.clearPendingCandidate();
      setLiveCurrentPaceSecPerKm(null);
      hasDirtySnapshotRef.current = true;
      persistCurrentRunSnapshot(true);
      startGpsWatch();
      void wakeLockRef.current.acquire().then((locked) => {
        setWakeLockActive(locked);
      });
    } else {
      // Manual pause
      if (activeSegmentStartMsRef.current !== null && !isAutoPausedRef.current) {
        accumulatedActiveMsRef.current +=
          Date.now() - activeSegmentStartMsRef.current;
        activeSegmentStartMsRef.current = null;
      }
      autoPauseAnchorRef.current = null;
      autoPauseCandidateRef.current = null;
      setIsAutoPaused(false);
      isAutoPausedRef.current = false;
      watchdogBackoffStepRef.current = 0;
      paceCoachRef.current.clearPendingCandidate();
      cancelSpeech();
      setLiveCurrentPaceSecPerKm(null);
      setElapsedSec(getCurrentElapsedSec());
      setIsPaused(true);
      isPausedRef.current = true;
      hasDirtySnapshotRef.current = true;
      persistCurrentRunSnapshot(true);
      stopGpsWatch();
      void wakeLockRef.current.release();
      setWakeLockActive(false);
    }
  }, [getCurrentElapsedSec, persistCurrentRunSnapshot, startGpsWatch, stopGpsWatch]);

  const handleFinishRun = useCallback(async () => {
    // Guard against double-tap Finish creating duplicate runs
    if (isFinishingRunRef.current || screenRef.current !== 'live') return;
    isFinishingRunRef.current = true;

    if (
      activeSegmentStartMsRef.current !== null &&
      !isPausedRef.current &&
      !isAutoPausedRef.current
    ) {
      accumulatedActiveMsRef.current +=
        Date.now() - activeSegmentStartMsRef.current;
      activeSegmentStartMsRef.current = null;
    }
    setIsAutoPaused(false);
    isAutoPausedRef.current = false;
    paceCoachRef.current.reset();

    await wakeLockRef.current.release();
    cancelSpeech();
    setWakeLockActive(false);

    const exactActiveSec = Math.max(0, accumulatedActiveMsRef.current / 1000);
    const finalDurationSec = Math.max(1, Math.round(exactActiveSec));
    const finalTotalElapsedSec = Math.max(
      finalDurationSec,
      Math.round((Date.now() - runStartMsRef.current) / 1000)
    );
    const finalDistanceKm = processorRef.current.getDistanceMeters() / 1000;
    const finalRoute = processorRef.current
      .getRoute()
      .map((pt) => [pt.lat, pt.lng] as [number, number]);
    const finalElevations =
      routeElevationsRef.current.length === finalRoute.length
        ? routeElevationsRef.current
        : undefined;
    const finalStats = processorRef.current.getStats();

    // Append final partial 1 km split using unrounded elapsed seconds to prevent rounding spikes
    const finalSplits = [...splitsRef.current];
    const remainingKm = finalDistanceKm - lastRecordedKmRef.current;
    const partialDurRaw = exactActiveSec - lastSplitElapsedSecRef.current;
    if (remainingKm >= 0.05 && partialDurRaw >= 1) {
      const partialDur = Math.max(1, partialDurRaw);
      finalSplits.push({
        kmIndex: lastRecordedKmRef.current + 1,
        splitDurationSec: partialDur,
        cumulativeDurationSec: Math.max(partialDur, exactActiveSec),
        paceSecPerKm: partialDur / remainingKm,
        isPartial: true,
        partialDistanceKm: remainingKm,
      });
    }

    // Append final partial 500m split using unrounded elapsed seconds
    const finalSplits500m = [...splits500mRef.current];
    const remainingHalfKm = finalDistanceKm - lastRecordedHalfKmRef.current * 0.5;
    const partialHalfDurRaw = exactActiveSec - lastHalfKmSplitElapsedSecRef.current;
    if (remainingHalfKm >= 0.05 && partialHalfDurRaw >= 1) {
      const partialHalfDur = Math.max(1, partialHalfDurRaw);
      finalSplits500m.push({
        kmIndex: lastRecordedHalfKmRef.current + 1,
        splitDurationSec: partialHalfDur,
        cumulativeDurationSec: Math.max(partialHalfDur, exactActiveSec),
        paceSecPerKm: partialHalfDur / remainingHalfKm,
        isPartial: true,
        partialDistanceKm: remainingHalfKm,
      });
    }

    const fullSplits = finalSplits.filter((s) => !s.isPartial);
    const bestSplitPaceSecPerKm =
      fullSplits.length > 0
        ? Math.min(...fullSplits.map((s) => s.paceSecPerKm))
        : finalSplits.length > 0
        ? Math.min(...finalSplits.map((s) => s.paceSecPerKm))
        : null;

    const finalMovingSec = processorRef.current.getMovingTimeSec();
    const effectivePaceSec =
      finalMovingSec >= 10 ? finalMovingSec : exactActiveSec;
    const avgPaceSecPerKm =
      finalDistanceKm >= 0.05 && effectivePaceSec >= 10
        ? effectivePaceSec / finalDistanceKm
        : null;
    const roundedDistanceKm = Number(finalDistanceKm.toFixed(3));
    const calories = calculateRunCalories(
      roundedDistanceKm,
      finalDurationSec,
      profileRef.current
    );

    // Deterministic ID tied to sessionId guarantees idempotent save (zero duplicates on retry/race)
    const runId = sessionIdRef.current || `run_${runStartMsRef.current}`;
    const dateIso = new Date().toISOString();
    const integritySeal = computeRunIntegritySeal({
      id: runId,
      dateIso,
      verifiedDistanceKm: roundedDistanceKm,
      durationSec: finalDurationSec,
      acceptedPoints: finalStats.acceptedPoints,
    });

    const activeUser = userRef.current;
    const activeGoal = goalConfigRef.current;
    const baseRecord: RunRecord = {
      id: runId,
      title: buildDefaultRunTitle(activeGoal, targetKm),
      dateIso,
      updatedAtIso: dateIso,
      targetKm,
      goal: activeGoal,
      goalCompleted: goalTargetCompletedRef.current,
      distanceKm: roundedDistanceKm,
      verifiedDistanceKm: roundedDistanceKm,
      integritySeal,
      durationSec: finalDurationSec,
      movingDurationSec: finalDurationSec,
      totalElapsedSec: finalTotalElapsedSec,
      avgPaceSecPerKm,
      bestSplitPaceSecPerKm,
      calories,
      splits: finalSplits,
      splits500m: finalSplits500m,
      route: finalRoute,
      routeElevations: finalElevations,
      filterStats: finalStats,
      syncStatus: activeUser ? 'pending' : 'local',
    };

    const currentLedger = reconcileGamificationFromRuns(loadRunHistory()).state;
    const award = previewRunPointsAward(baseRecord, currentLedger);
    const record: RunRecord = {
      ...baseRecord,
      pointsAwarded: award.totalPointsAwarded,
      runPointsAwarded: award.runPointsAwarded,
      streakBonusAwarded: award.streakBonusAwarded,
    };

    // Save completed run BEFORE clearing active session draft so a crash never loses the run
    const updatedRuns = saveRunRecord(record);
    hasDirtySnapshotRef.current = false;
    clearActiveRunSession();
    setRuns(updatedRuns);
    const { state: nextGamification } = reconcileGamificationFromRuns(updatedRuns);
    setGamification(nextGamification);
    setSelectedRun(record);
    setActiveSplitBanner(null);
    setLiveCurrentPaceSecPerKm(null);
    setScreen('summary');

    // Auto-backup newly completed run & verified points/rank when signed in (with offline retry queue)
    if (activeUser && auth.currentUser?.uid === activeUser.uid) {
      const uid = activeUser.uid;
      const opId = `upsert_${runId}_${Date.now()}`;
      enqueueSyncOp({
        id: opId,
        type: 'upsertRun',
        runId,
        createdAtMs: Date.now(),
      });
      refreshSyncQueueCounts(updatedRuns);

      void runWithFreshTokenRetry(activeUser, () => syncSingleRunToCloud(uid, record))
        .then(() => {
          removeSyncOp(opId);
          const syncedList = updateRunsSyncStatus([runId], 'synced');
          setRuns(syncedList);
          const refreshed = syncedList.find((r) => r.id === runId);
          if (refreshed) setSelectedRun(refreshed);
          const remaining = refreshSyncQueueCounts(syncedList);
          if (remaining === 0) {
            setAuthError((prev) =>
              prev &&
              (prev.startsWith('Cloud sync paused temporarily') ||
                prev.startsWith('Offline right now') ||
                prev.includes('Cloud backup will retry automatically'))
                ? null
                : prev
            );
          }
          // Sync gamification independently so a leaderboard/meta issue never marks a confirmed run as pending
          void runWithFreshTokenRetry(activeUser, () =>
            syncGamificationToCloud(uid, activeUser.displayName, nextGamification)
          ).catch((gamErr) => {
            console.warn(
              '[ExactRun Sync] Post-run gamification sync failed:',
              classifySyncError(gamErr).detail
            );
          });
        })
        .catch((err) => {
          const classified = classifySyncError(err);
          console.error(
            `[ExactRun Sync] Post-run backup failed | runId=${runId} | path=${classified.path ?? 'n/a'} | code=${classified.code}`,
            classified.detail
          );
          recordSyncOpFailure(opId, {
            message: classified.detail,
            code: classified.code,
            kind: classified.kind,
            isRetryable: classified.isRetryable,
          });
          pendingCloudSyncRef.current = classified.isRetryable;
          refreshSyncQueueCounts(loadRunHistory());
          setAuthError(
            classified.isRetryable
              ? 'Run saved locally. Cloud backup will retry automatically when online.'
              : `Run saved locally. Cloud sync failed (${classified.code}): ${classified.summary}`
          );
        });
    }
  }, [refreshSyncQueueCounts, targetKm]);

  const handleDismissIntro = useCallback(() => {
    try {
      localStorage.setItem(INTRO_SEEN_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setShowIntro(false);
  }, []);

  const handleUpdateTitle = (id: string, title: string) => {
    const activeUser = userRef.current;
    const updated = updateRunTitle(
      id,
      title,
      activeUser ? 'pending' : 'local'
    );
    setRuns(updated);
    if (selectedRun && selectedRun.id === id) {
      setSelectedRun({
        ...selectedRun,
        title,
        syncStatus: activeUser ? 'pending' : 'local',
      });
    }
    if (activeUser && auth.currentUser?.uid === activeUser.uid) {
      const uid = activeUser.uid;
      const opId = `title_${id}_${Date.now()}`;
      enqueueSyncOp({
        id: opId,
        type: 'updateTitle',
        runId: id,
        title,
        createdAtMs: Date.now(),
      });
      refreshSyncQueueCounts(updated);

      void runWithFreshTokenRetry(activeUser, () => updateCloudRunTitle(uid, id, title))
        .then(() => {
          removeSyncOp(opId);
          const syncedList = updateRunsSyncStatus([id], 'synced');
          setRuns(syncedList);
          setSelectedRun((prev) =>
            prev && prev.id === id ? { ...prev, syncStatus: 'synced' } : prev
          );
          refreshSyncQueueCounts(syncedList);
        })
        .catch((err) => {
          const classified = classifySyncError(err);
          console.warn('[ExactRun Sync] Title update failed:', classified.detail);
          recordSyncOpFailure(opId, {
            message: classified.detail,
            code: classified.code,
            kind: classified.kind,
            isRetryable: classified.isRetryable,
          });
          pendingCloudSyncRef.current = classified.isRetryable;
          refreshSyncQueueCounts(loadRunHistory());
        });
    }
  };

  const handleUpdateDistance = (id: string, nextDistanceKm: number) => {
    const targetRun =
      (selectedRun && selectedRun.id === id ? selectedRun : null) ??
      runs.find((r) => r.id === id);
    if (!targetRun) return;

    const cleanDistanceKm = Number(Math.max(0.01, nextDistanceKm).toFixed(3));
    const nextAvgPace =
      cleanDistanceKm >= 0.02
        ? targetRun.durationSec / cleanDistanceKm
        : null;
    const nextCalories = calculateRunCalories(
      cleanDistanceKm,
      targetRun.durationSec,
      profileRef.current
    );

    const activeUser = userRef.current;
    const updated = updateRunMetrics(id, {
      distanceKm: cleanDistanceKm,
      avgPaceSecPerKm: nextAvgPace,
      calories: nextCalories,
      syncStatus: activeUser ? 'pending' : 'local',
    });
    setRuns(updated);
    // Re-evaluate canonically to confirm post-run edits never grant extra points
    const { state: verifiedState } = reconcileGamificationFromRuns(updated);
    setGamification(verifiedState);

    if (selectedRun && selectedRun.id === id) {
      setSelectedRun({
        ...selectedRun,
        verifiedDistanceKm:
          typeof selectedRun.verifiedDistanceKm === 'number'
            ? selectedRun.verifiedDistanceKm
            : selectedRun.distanceKm,
        distanceKm: cleanDistanceKm,
        avgPaceSecPerKm: nextAvgPace,
        calories: nextCalories,
        syncStatus: activeUser ? 'pending' : 'local',
      });
    }

    if (activeUser && auth.currentUser?.uid === activeUser.uid) {
      const uid = activeUser.uid;
      const opId = `metrics_${id}_${Date.now()}`;
      enqueueSyncOp({
        id: opId,
        type: 'updateMetrics',
        runId: id,
        distanceKm: cleanDistanceKm,
        avgPaceSecPerKm: nextAvgPace,
        calories: nextCalories,
        createdAtMs: Date.now(),
      });
      refreshSyncQueueCounts(updated);

      void runWithFreshTokenRetry(activeUser, () =>
        updateCloudRunMetrics(uid, id, {
          distanceKm: cleanDistanceKm,
          avgPaceSecPerKm: nextAvgPace,
          calories: nextCalories,
        })
      )
        .then(() => {
          removeSyncOp(opId);
          const syncedList = updateRunsSyncStatus([id], 'synced');
          setRuns(syncedList);
          setSelectedRun((prev) =>
            prev && prev.id === id ? { ...prev, syncStatus: 'synced' } : prev
          );
          refreshSyncQueueCounts(syncedList);
        })
        .catch((err) => {
          const classified = classifySyncError(err);
          console.warn('[ExactRun Sync] Distance update failed:', classified.detail);
          recordSyncOpFailure(opId, {
            message: classified.detail,
            code: classified.code,
            kind: classified.kind,
            isRetryable: classified.isRetryable,
          });
          pendingCloudSyncRef.current = classified.isRetryable;
          refreshSyncQueueCounts(loadRunHistory());
        });
    }
  };

  const handleDeleteRun = (id: string) => {
    const activeUid = userRef.current?.uid ?? null;
    const updated = deleteRunRecord(id, activeUid);
    setRuns(updated);
    const { state: nextGamification } = reconcileGamificationFromRuns(updated);
    setGamification(nextGamification);
    const nextPersonalBests = computePersonalBests(updated, nextGamification.maxStreak).summary;
    if (selectedRun?.id === id) {
      setSelectedRun(null);
      setScreen('history');
    }
    if (userRef.current && auth.currentUser?.uid === userRef.current.uid) {
      const activeUser = userRef.current;
      const opId = `delete_${id}_${Date.now()}`;
      removeSyncOpsForRun(id, 'upsertRun');
      enqueueSyncOp({
        id: opId,
        type: 'deleteRun',
        runId: id,
        createdAtMs: Date.now(),
      });
      refreshSyncQueueCounts(updated);

      const privacySnapshot = loadLocalAthletePrivacy(
        activeUser.uid,
        activeUser.displayName || 'Runner'
      );
      if (privacySnapshot.isPublic && privacySnapshot.username) {
        void refreshPublicProfileStatsIfPublic({
          uid: activeUser.uid,
          privacy: privacySnapshot,
          runs: updated,
          personalBests: nextPersonalBests,
          gamification: nextGamification,
          referenceDateKey: nextGamification.todayDateKey,
        });
      }

      void runWithFreshTokenRetry(activeUser, () => deleteCloudRun(activeUser.uid, id))
        .then(() => {
          removeSyncOp(opId);
          refreshSyncQueueCounts(loadRunHistory(activeUser.uid));
          void runWithFreshTokenRetry(activeUser, () =>
            syncGamificationToCloud(
              activeUser.uid,
              activeUser.displayName,
              nextGamification
            )
          ).catch((gamErr) => {
            console.warn(
              '[ExactRun Sync] Post-delete gamification sync failed:',
              classifySyncError(gamErr).detail
            );
          });
        })
        .catch((err) => {
          const classified = classifySyncError(err);
          console.warn('[ExactRun Sync] Delete run failed:', classified.detail);
          recordSyncOpFailure(opId, {
            message: classified.detail,
            code: classified.code,
            kind: classified.kind,
            isRetryable: classified.isRetryable,
          });
          pendingCloudSyncRef.current = classified.isRetryable;
          refreshSyncQueueCounts(loadRunHistory(activeUser.uid));
        });
    }
  };

  const handleToggleVoiceAlerts = useCallback(() => {
    setVoiceAlertsEnabled((prev) => {
      const next = !prev;
      voiceAlertsEnabledRef.current = next;
      saveVoiceAlertsEnabled(next);
      if (!next) {
        cancelSpeech();
      }
      return next;
    });
  }, []);

  const handleSelectSplitAlertInterval = useCallback((next: SplitAlertInterval) => {
    setSplitAlertInterval(next);
    splitAlertIntervalRef.current = next;
    saveSplitAlertInterval(next);
  }, []);

  const handleSelectSplitAlertCueMode = useCallback((next: SplitAlertCueMode) => {
    setSplitAlertCueMode(next);
    splitAlertCueModeRef.current = next;
    saveSplitAlertCueMode(next);
  }, []);

  const handleToggleAutoPauseEnabled = useCallback(() => {
    setAutoPauseEnabled((prev) => {
      const next = !prev;
      autoPauseEnabledRef.current = next;
      saveAutoPauseEnabled(next);
      return next;
    });
  }, []);

  const handleSaveProfile = (nextProfile: RunnerProfile) => {
    const saved = saveRunnerProfile(nextProfile);
    setProfile(saved);
    if (userRef.current) {
      const uid = userRef.current.uid;
      void retryTransient(() => syncProfileToCloud(uid, saved)).catch((err) => {
        const classified = classifySyncError(err);
        console.warn('[ExactRun Sync] Profile save sync failed:', classified.detail);
        pendingCloudSyncRef.current = classified.isRetryable;
      });
    }
  };

  const commitUnifiedSchedule = useCallback(
    (
      nextState: UnifiedScheduleState,
      options?: {
        syncPlan?: CoachTrainingPlan | null;
        deletePlanId?: string | null;
        tombstonesToSync?: PlanTombstoneMap | null;
        clearCloudSchedule?: boolean;
      }
    ) => {
      const uid = userRef.current?.uid ?? null;
      const persisted = persistUnifiedScheduleState(uid, nextState);
      setScheduleState(persisted);
      scheduleStateRef.current = persisted;

      if (!uid) return;

      if (options?.tombstonesToSync) {
        const tombstonesSnapshot = options.tombstonesToSync;
        void retryTransient(() =>
          syncDeletedCoachPlansToCloud(uid, tombstonesSnapshot)
        ).catch((err) => {
          console.warn(
            '[ExactRun Sync] Coach plan tombstones sync failed:',
            classifySyncError(err).detail
          );
        });
      }

      if (options?.deletePlanId) {
        void retryTransient(() => deleteCloudCoachPlan(uid, options.deletePlanId!)).catch((err) => {
          console.warn('[ExactRun Sync] Coach plan delete sync failed:', classifySyncError(err).detail);
        });
      }

      if (options?.syncPlan && options.syncPlan.status === 'approved') {
        void retryTransient(() => syncCoachPlanToCloud(uid, options.syncPlan!)).catch((err) => {
          console.warn('[ExactRun Sync] Coach plan sync failed:', classifySyncError(err).detail);
        });
      }

      if (persisted.activeSchedule) {
        const scheduleToSync = persisted.activeSchedule;
        void retryTransient(() => syncWeeklyScheduleToCloud(uid, scheduleToSync)).catch((err) => {
          console.warn('[ExactRun Sync] Weekly schedule sync failed:', classifySyncError(err).detail);
        });
      } else if (options?.clearCloudSchedule) {
        void retryTransient(() => clearCloudWeeklySchedule(uid)).catch((err) => {
          console.warn('[ExactRun Sync] Weekly schedule clear sync failed:', classifySyncError(err).detail);
        });
      }
    },
    []
  );

  const handleSaveWeeklySchedule = useCallback(
    (nextSchedule: WeeklySchedule) => {
      const uid = userRef.current?.uid ?? null;
      const targetPlanId =
        nextSchedule.presetName === 'Week 4 Preset'
          ? WEEK_4_PRESET_PLAN_ID
          : nextSchedule.sourcePlanId ||
            scheduleStateRef.current.activePlanId ||
            PROFILE_CUSTOM_PLAN_ID;
      const safeNowIso = bumpTimestampAfterTombstone(
        new Date().toISOString(),
        loadPlanTombstones(uid),
        targetPlanId
      );
      const { nextState, changedPlan } = applyProfileScheduleEdit(
        scheduleStateRef.current,
        nextSchedule,
        safeNowIso
      );
      commitUnifiedSchedule(nextState, { syncPlan: changedPlan });
    },
    [commitUnifiedSchedule]
  );

  const handleOpenWeeklySchedule = useCallback(() => {
    setScreen('profile');
    window.setTimeout(() => {
      document
        .getElementById('weekly-schedule-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  }, []);

  const handleOpenPrivacySettings = useCallback(() => {
    setScreen('profile');
    window.setTimeout(() => {
      document
        .getElementById('athlete-privacy-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  }, []);

  const handleSaveAthletePrivacy = useCallback(
    async (next: AthletePrivacySettings) => {
      const uid = userRef.current?.uid ?? null;
      setIsSavingPrivacy(true);
      try {
        if (uid) {
          const saved = await saveAthletePrivacyAndPublicProfile({
            uid,
            settings: next,
            previousUsername: athletePrivacy.username,
            runs,
            personalBests: computePersonalBests(runs, gamification.maxStreak).summary,
            gamification,
            referenceDateKey: todayDateKey,
          });
          setAthletePrivacy(saveLocalAthletePrivacy(uid, saved));
        } else {
          setAthletePrivacy(saveLocalAthletePrivacy(null, next));
        }
      } finally {
        setIsSavingPrivacy(false);
      }
    },
    [athletePrivacy.username, runs, gamification, todayDateKey]
  );

  const handleSaveCustomWorkout = useCallback((workout: CustomWorkout) => {
    const uid = userRef.current?.uid ?? null;
    setCustomWorkouts((prev) => {
      const next = [workout, ...prev.filter((w) => w.id !== workout.id)];
      return saveLocalCustomWorkouts(uid, next);
    });
    if (uid) {
      void saveCloudCustomWorkout(uid, workout).catch((err) => {
        console.warn('Could not sync custom workout to cloud:', err);
      });
    }
  }, []);

  const handleDeleteCustomWorkout = useCallback((workoutId: string) => {
    const uid = userRef.current?.uid ?? null;
    setCustomWorkouts((prev) =>
      saveLocalCustomWorkouts(
        uid,
        prev.filter((w) => w.id !== workoutId)
      )
    );
    if (uid) {
      void deleteCloudCustomWorkout(uid, workoutId).catch((err) => {
        console.warn('Could not delete custom workout from cloud:', err);
      });
    }
  }, []);

  const handleStartCustomWorkout = useCallback((workout: CustomWorkout) => {
    const nextGoal = customWorkoutToGoalConfig(workout);
    setGoalConfig(nextGoal);
    saveGoalConfig(nextGoal);
    setScreen('calibration');
  }, []);

  const handleConfirmWorkoutScheduleDay = useCallback(
    (workout: CustomWorkout, day: WeekDayKey) => {
      const currentSchedule: WeeklySchedule = scheduleStateRef.current.activeSchedule ?? {
        days: createDefaultScheduleDays(),
        updatedAtIso: new Date().toISOString(),
      };
      const updatedDay = customWorkoutToScheduleDay(workout, day, profile.age);
      const nextSchedule: WeeklySchedule = {
        ...currentSchedule,
        days: currentSchedule.days.map((d) => (d.day === day ? updatedDay : d)),
        updatedAtIso: new Date().toISOString(),
      };
      handleSaveWeeklySchedule(nextSchedule);
    },
    [profile.age, handleSaveWeeklySchedule]
  );

  const handleSaveCoachPlan = useCallback(
    (plan: CoachTrainingPlan, options?: { activate?: boolean }) => {
      const uid = userRef.current?.uid ?? null;
      const safeNowIso = bumpTimestampAfterTombstone(
        plan.updatedAtIso || new Date().toISOString(),
        loadPlanTombstones(uid),
        plan.id
      );
      const current = scheduleStateRef.current;
      const shouldActivate =
        options?.activate !== undefined
          ? options.activate
          : !current.activePlanId || current.activePlanId === plan.id;

      if (shouldActivate) {
        const { nextState, approvedPlan } = approveAndActivateCoachPlan(
          current,
          plan,
          1,
          safeNowIso
        );
        commitUnifiedSchedule(nextState, { syncPlan: approvedPlan });
      } else {
        const approvedPlan: CoachTrainingPlan = {
          ...plan,
          status: 'approved',
          updatedAtIso: safeNowIso,
        };
        const { nextState, savedPlan } = updatePlanInUnifiedState(
          current,
          approvedPlan,
          safeNowIso
        );
        commitUnifiedSchedule(nextState, { syncPlan: savedPlan });
      }
    },
    [commitUnifiedSchedule]
  );

  const handleUpdateCoachPlan = useCallback(
    (plan: CoachTrainingPlan) => {
      const { nextState, savedPlan } = updatePlanInUnifiedState(
        scheduleStateRef.current,
        plan
      );
      commitUnifiedSchedule(nextState, { syncPlan: savedPlan });
    },
    [commitUnifiedSchedule]
  );

  const handleDeleteCoachPlan = useCallback(
    (planId: string) => {
      const uid = userRef.current?.uid ?? null;
      const nowIso = new Date().toISOString();
      const nextTombstones = savePlanTombstones(
        uid,
        recordPlanDeletionTombstone(loadPlanTombstones(uid), planId, nowIso)
      );
      const { nextState, deletedActivePlan, promotedPlan } =
        deletePlanFromUnifiedState(scheduleStateRef.current, planId, nowIso);
      commitUnifiedSchedule(nextState, {
        deletePlanId: planId,
        tombstonesToSync: nextTombstones,
        syncPlan: promotedPlan,
        clearCloudSchedule: deletedActivePlan && !promotedPlan,
      });
    },
    [commitUnifiedSchedule]
  );

  const handleActivatePlanWeek = useCallback(
    (planId: string, weekNumber: number) => {
      const nextState = activatePlanWeek(
        scheduleStateRef.current,
        planId,
        weekNumber
      );
      const targetPlan = nextState.plans.find((p) => p.id === planId) ?? null;
      commitUnifiedSchedule(nextState, { syncPlan: targetPlan });
    },
    [commitUnifiedSchedule]
  );

  const handleToggleWorkoutCompletion = useCallback(
    (params: {
      day: WeekDayKey;
      sessionId?: string | null;
      dateKey: string;
      nextStatus: CoachSessionStatus;
    }) => {
      const { nextState, changedPlan } = setWorkoutCompletionInUnifiedState(
        scheduleStateRef.current,
        {
          day: params.day,
          sessionId: params.sessionId,
          dateKey: params.dateKey,
          status: params.nextStatus,
        }
      );
      if (changedPlan) {
        commitUnifiedSchedule(nextState, { syncPlan: changedPlan });
      }
    },
    [commitUnifiedSchedule]
  );

  const activeCoachPlanSummary = useMemo(() => {
    const target = activePlan ?? coachPlans.find((p) => p.status === 'approved') ?? null;
    if (!target) return null;
    const prog = computeCoachPlanProgress(target);
    return {
      title: target.title,
      completedCount: prog.completedCount,
      activeSessions: prog.activeSessions,
    };
  }, [activePlan, coachPlans]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleRewardedAdClaimed = useCallback(
    (result: RewardedAdCompletionResult) => {
      if (!result.completed) return;
      const claim = recordVerifiedAdClaim({
        completionToken: result.completionToken,
        mode: result.mode,
      });
      if (!claim) return;

      const { state: nextGamification } = reconcileGamificationFromRuns(
        loadRunHistory()
      );
      setGamification(nextGamification);

      const activeUser = userRef.current;
      if (activeUser) {
        void Promise.all([
          retryTransient(() => syncSingleAdClaimToCloud(activeUser.uid, claim)),
          retryTransient(() =>
            syncGamificationToCloud(
              activeUser.uid,
              activeUser.displayName,
              nextGamification
            )
          ),
        ]).catch((err) => {
          const classified = classifySyncError(err);
          console.warn('[ExactRun Sync] Ad claim sync failed:', classified.detail);
          pendingCloudSyncRef.current = classified.isRetryable;
        });
      }
    },
    []
  );

  // Re-evaluate daily cap / streak expiry / Monday-Sunday rank transitions on day or week rollover
  useEffect(() => {
    const checkRollover = () => {
      const todayKey = getLocalDateKey();
      const weekKey = getMondayWeekKey();
      if (
        todayKey !== gamification.todayDateKey ||
        weekKey !== gamification.currentWeekKey
      ) {
        const { state: nextGamification } = reconcileGamificationFromRuns(runs);
        setGamification(nextGamification);
        if (userRef.current) {
          void syncGamificationToCloud(
            userRef.current.uid,
            userRef.current.displayName,
            nextGamification
          ).catch(() => {
            // Non-blocking background sync
          });
        }
      }
    };

    checkRollover();
    const timer = window.setInterval(checkRollover, 30_000);
    window.addEventListener('focus', checkRollover);
    document.addEventListener('visibilitychange', checkRollover);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', checkRollover);
      document.removeEventListener('visibilitychange', checkRollover);
    };
  }, [runs, gamification.todayDateKey, gamification.currentWeekKey]);

  // Check /version.json on initial app load and whenever returning to the tab/app
  useEffect(() => {
    let active = true;
    let lastCheckMs = 0;
    let checking = false;

    const runVersionCheck = (force = false) => {
      if (checking) return;
      const now = Date.now();
      if (!force && now - lastCheckMs < 3000) return;
      lastCheckMs = now;
      checking = true;

      void checkForAppUpdate()
        .then((nextUpdate) => {
          if (!active) return;
          if (nextUpdate && nextUpdate.version !== APP_VERSION) {
            setAvailableUpdate(nextUpdate);
          } else {
            setAvailableUpdate(null);
          }
        })
        .finally(() => {
          checking = false;
        });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runVersionCheck();
      }
    };

    const handleFocus = () => runVersionCheck();
    const handlePageShow = () => runVersionCheck();
    const handleOnline = () => runVersionCheck(true);

    runVersionCheck(true);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleOnline);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const handleUpdateNow = useCallback(() => {
    setIsApplyingUpdate(true);
    void clearCachesAndReloadApp();
  }, []);

  const handleChangeTheme = useCallback((nextTheme: AppTheme) => {
    setTheme(nextTheme);
    saveTheme(nextTheme);
    applyTheme(nextTheme);
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    setIsSyncing(true);
    try {
      const outcome = await signInWithGoogle();
      if (outcome.status === 'redirecting') {
        // Browser will navigate to Google and restore on return via resolveStartupAuthState
        return;
      }
      if (outcome.status === 'cancelled') {
        setAuthError('Sign-in was cancelled before completing.');
        setIsSyncing(false);
        return;
      }

      // Signed in cleanly: ensure UI and cloud sync proceed even if listener raced
      setUser(outcome.user);
      userRef.current = outcome.user;
      setAuthReady(true);
      saveAuthSessionHint(outcome.user.uid);
      if (
        lastAutoRestoredUidRef.current !== outcome.user.uid &&
        !syncInFlightRef.current
      ) {
        await performCloudSyncForUser(outcome.user);
      } else if (!syncInFlightRef.current) {
        setIsSyncing(false);
      }
    } catch (err) {
      if (err instanceof GoogleSignInError) {
        setAuthError(err.message);
      } else {
        setAuthError(
          'Unable to complete Google Sign-In right now. Local data remains safe in Guest mode.'
        );
      }
      setIsSyncing(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    userRef.current = null;
    pendingCloudSyncRef.current = false;
    lastAutoRestoredUidRef.current = null;
    setActiveRunStorageScope(null);
    const guestRuns = loadRunHistory(null);
    setRuns(guestRuns);
    setGamification(reconcileGamificationFromRuns(guestRuns).state);
    try {
      await signOutAccount();
    } catch {
      setAuthError('Could not sign out cleanly. Please try again.');
    }
  };

  const handleSelectGoalConfig = useCallback((nextGoal: RunGoalConfig) => {
    setGoalConfig(nextGoal);
    goalConfigRef.current = nextGoal;
    targetKmRef.current = nextGoal.targetDistanceKm ?? null;
    saveGoalConfig(nextGoal);
  }, []);

  const handleToggleStreakFreeze = useCallback(() => {
    setStreakProtection((prev) => {
      const next = saveStreakProtectionPrefs({
        ...prev,
        freezeEnabled: !prev.freezeEnabled,
      });
      const { state: nextGamification } = reconcileGamificationFromRuns(runs);
      setGamification(nextGamification);
      return next;
    });
  }, [runs]);

  const handleDismissStreakWarning = useCallback(() => {
    setStreakProtection((prev) =>
      saveStreakProtectionPrefs({
        ...prev,
        dismissedWarningDateKey: gamification.todayDateKey,
      })
    );
  }, [gamification.todayDateKey]);

  const aggregateStats = useMemo(() => computeAggregateStats(runs), [runs]);
  const personalBestData = useMemo(
    () => computePersonalBests(runs, gamification.maxStreak),
    [runs, gamification.maxStreak]
  );
  const streakFreezeSummary = useMemo(
    () => getStreakFreezeSummary(runs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runs, streakProtection.freezeEnabled, gamification.todayDateKey]
  );
  const weeklyDistanceKm = useMemo(
    () =>
      Number(
        runs
          .filter(
            (r) => getMondayWeekKey(r.dateIso) === gamification.currentWeekKey
          )
          .reduce((acc, r) => acc + (Number(r.distanceKm) || 0), 0)
          .toFixed(1)
      ),
    [runs, gamification.currentWeekKey]
  );
  const todayDistanceKm = useMemo(
    () =>
      runs
        .filter((r) => getLocalDateKey(r.dateIso) === gamification.todayDateKey)
        .reduce((acc, r) => acc + (Number(r.distanceKm) || 0), 0),
    [runs, gamification.todayDateKey]
  );
  const avgPaceLive = liveAvgPaceSecPerKm;
  const liveCalories = useMemo(
    () =>
      calculateRunCalories(
        Math.max(0, distanceMeters / 1000),
        Math.max(0, Math.round(elapsedSec)),
        profile
      ),
    [distanceMeters, elapsedSec, profile]
  );
  const liveGoalProgress = useMemo(
    () =>
      computeLiveGoalProgress({
        goal: goalConfig,
        distanceMeters,
        elapsedSec,
        avgPaceSecPerKm: avgPaceLive,
        intervalState,
      }),
    [goalConfig, distanceMeters, elapsedSec, avgPaceLive, intervalState]
  );

  const activePrimaryTab: PrimaryTab =
    screen === 'history' || screen === 'summary'
      ? 'history'
      : screen === 'ranks'
      ? 'ranks'
      : screen === 'profile'
      ? 'profile'
      : 'calibration';

  const headerGpsBadge = (() => {
    const accTooltip =
      accuracyMeters !== null && Number.isFinite(accuracyMeters) && accuracyMeters > 0
        ? ` (±${accuracyMeters.toFixed(1)} m)`
        : '';
    if (signalQuality === 'strong') {
      return {
        label: 'GPS Excellent',
        shortLabel: 'Excellent',
        title: `GPS Excellent${accTooltip} — tap to refresh`,
        cls: 'border-er-success-border bg-er-success-bg text-er-success-fg',
        dotCls: 'bg-emerald-600 dark:bg-emerald-400',
      };
    }
    if (signalQuality === 'good') {
      return {
        label: 'GPS Good',
        shortLabel: 'Good',
        title: `GPS Good${accTooltip} — tap to refresh`,
        cls: 'border-er-info-border bg-er-info-bg text-er-info-fg',
        dotCls: 'bg-teal-600 dark:bg-teal-400',
      };
    }
    if (signalQuality === 'weak') {
      return {
        label: 'GPS Weak',
        shortLabel: 'Weak',
        title: `GPS Weak${accTooltip} — move outdoors for a clearer sky view`,
        cls: 'border-er-warning-border bg-er-warning-bg text-er-warning-fg',
        dotCls: 'bg-amber-500 dark:bg-amber-400',
      };
    }
    if (signalQuality === 'denied' || signalQuality === 'unavailable') {
      return {
        label: 'GPS Off',
        shortLabel: 'GPS Off',
        title: 'Location permission blocked or unavailable — tap to retry',
        cls: 'border-er-error-border bg-er-error-bg text-er-error-fg',
        dotCls: 'bg-rose-500 dark:bg-rose-400',
      };
    }
    return {
      label: 'Searching GPS',
      shortLabel: 'Searching',
      title: 'Searching for satellites — tap to retry',
      cls: 'border-er-border bg-er-surface-muted text-er-secondary',
      dotCls: 'bg-emerald-500/80 dark:bg-emerald-400/80',
    };
  })();

  if (screen === 'coach') {
    return (
      <CoachScreen
        user={user}
        runs={runs}
        profile={profile}
        personalBests={personalBestData.summary}
        gamification={gamification}
        plans={coachPlans}
        weeklySchedule={weeklySchedule}
        activePlanId={scheduleState.activePlanId}
        activeWeekNumber={scheduleState.activeWeekNumber}
        todayDateKey={todayDateKey}
        onSavePlan={handleSaveCoachPlan}
        onUpdatePlan={handleUpdateCoachPlan}
        onDeletePlan={handleDeleteCoachPlan}
        onActivatePlanWeek={handleActivatePlanWeek}
        onApplyWeeklySchedule={handleSaveWeeklySchedule}
        onOpenSchedule={handleOpenWeeklySchedule}
        onBack={() => setScreen('calibration')}
      />
    );
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-er-bg text-er-primary">
      {showIntro && (
        <IntroWalkthrough theme={theme} onDismiss={handleDismissIntro} />
      )}

      {showScreenNotice && screen !== 'live' && (
        <ScreenAwakeNoticeModal onDismiss={() => setShowScreenNotice(false)} />
      )}

      {showRunSettingsModal && screen !== 'live' && (
        <RunSettingsModal
          countdownSec={countdownSec}
          onSelectCountdownSec={handleSelectCountdownSec}
          autoPauseEnabled={autoPauseEnabled}
          onToggleAutoPause={handleToggleAutoPauseEnabled}
          voiceAlertsEnabled={voiceAlertsEnabled}
          onToggleVoiceAlerts={handleToggleVoiceAlerts}
          splitAlertInterval={splitAlertInterval}
          onSelectSplitAlertInterval={handleSelectSplitAlertInterval}
          splitAlertCueMode={splitAlertCueMode}
          onSelectSplitAlertCueMode={handleSelectSplitAlertCueMode}
          onClose={() => setShowRunSettingsModal(false)}
        />
      )}

      {countdownSession && (
        <CountdownOverlay
          startTimestamp={countdownSession.startTimestamp}
          initialDurationMs={countdownSession.durationMs}
          targetKm={targetKm}
          goalLabel={goalConfig.label}
          signalQuality={signalQuality}
          accuracyMeters={accuracyMeters}
          theme={theme}
          onComplete={handleCountdownCompleteOrSkip}
          onSkip={handleCountdownCompleteOrSkip}
          onCancel={handleCountdownCancel}
        />
      )}

      <SplitBanner
        split={activeSplitBanner}
        interval={splitAlertInterval}
        onDismiss={() => setActiveSplitBanner(null)}
      />

      {/* Compact Top App Bar (Primary navigation lives in the fixed bottom bar) */}
      <header className="sticky top-0 z-30 border-b border-er-border bg-er-surface/92 er-safe-top backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          <button
            type="button"
            onClick={() => {
              if (screen !== 'live') setScreen('calibration');
            }}
            aria-label="ExactRun Home"
            className="flex shrink-0 items-center rounded-er-sm py-0.5 whitespace-nowrap"
          >
            <BrandLogo theme={theme} size="md" />
          </button>

          {screen === 'live' ? (
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              {goalConfig.mode !== 'free' && (
                <span className="hidden max-w-[140px] truncate text-xs font-medium text-er-muted sm:inline">
                  {goalConfig.label}
                </span>
              )}
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap sm:text-xs ${
                  isPaused || isAutoPaused
                    ? 'border-er-warning-border bg-er-warning-bg text-er-warning-fg'
                    : 'border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg'
                }`}
              >
                <span className="sm:hidden">
                  {isPaused || isAutoPaused ? 'Paused' : 'Active'}
                </span>
                <span className="hidden sm:inline">
                  {isPaused ? 'Paused' : isAutoPaused ? 'Auto-Paused' : 'Active Run'}
                </span>
              </span>
              <span
                title={headerGpsBadge.title.replace(' — tap to refresh', '').replace(' — tap to retry', '')}
                aria-label={headerGpsBadge.title.replace(' — tap to refresh', '').replace(' — tap to retry', '')}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap sm:text-xs ${headerGpsBadge.cls}`}
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${headerGpsBadge.dotCls}`}
                  aria-hidden="true"
                />
                <span className="sm:hidden">{headerGpsBadge.shortLabel}</span>
                <span className="hidden sm:inline">{headerGpsBadge.label}</span>
              </span>
            </div>
          ) : screen === 'summary' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScreen('history')}
                className="min-h-[38px] shrink-0 rounded-full border border-er-border bg-er-surface-muted px-4 py-1.5 text-xs font-semibold text-er-primary transition-colors hover:border-er-brand-border hover:bg-er-brand-soft whitespace-nowrap"
              >
                All Runs
              </button>
              <button
                type="button"
                onClick={() => handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-er-border bg-er-surface text-er-secondary transition-colors hover:border-er-brand-border hover:text-er-brand-soft-fg"
              >
                {theme === 'dark' ? (
                  <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
                ) : (
                  <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
                )}
              </button>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={requestInitialOrRetryGps}
                title={headerGpsBadge.title}
                aria-label={headerGpsBadge.title}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 whitespace-nowrap sm:px-3 sm:text-xs ${headerGpsBadge.cls}`}
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${headerGpsBadge.dotCls}`}
                  aria-hidden="true"
                />
                <span className="sm:hidden">{headerGpsBadge.shortLabel}</span>
                <span className="hidden sm:inline">{headerGpsBadge.label}</span>
              </button>

              <button
                type="button"
                onClick={() => handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-er-border bg-er-surface text-er-secondary transition-colors hover:border-er-brand-border hover:text-er-brand-soft-fg"
              >
                {theme === 'dark' ? (
                  <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
                ) : (
                  <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </div>
      </header>

      <main
        className={`mx-auto max-w-6xl px-4 pt-5 sm:px-6 sm:pt-7 ${
          screen === 'live'
            ? 'pb-8'
            : 'pb-[calc(6.25rem+env(safe-area-inset-bottom))]'
        }`}
      >
        {screen !== 'live' && availableUpdate && (
          <UpdateBanner
            updateInfo={availableUpdate}
            isUpdating={isApplyingUpdate}
            onUpdateNow={handleUpdateNow}
          />
        )}
        {screen !== 'live' && <PWAInstallPrompt />}

        {screen === 'live' ? (
          <LiveRunScreen
            distanceMeters={distanceMeters}
            elapsedSec={elapsedSec}
            totalElapsedSec={totalElapsedSec}
            avgPaceSecPerKm={avgPaceLive}
            currentPaceSecPerKm={liveCurrentPaceSecPerKm}
            liveCalories={liveCalories}
            targetKm={targetKm}
            goalConfig={goalConfig}
            goalProgress={liveGoalProgress}
            signalQuality={signalQuality}
            accuracyMeters={accuracyMeters}
            isGpsStale={isGpsStale}
            wakeLockActive={wakeLockActive}
            voiceAlertsEnabled={voiceAlertsEnabled}
            splitAlertInterval={splitAlertInterval}
            autoPauseEnabled={autoPauseEnabled}
            isAutoPaused={isAutoPaused}
            isPaused={isPaused}
            route={route}
            currentPosition={currentPosition}
            splits={splits}
            splits500m={splits500m}
            onToggleVoiceAlerts={handleToggleVoiceAlerts}
            onTogglePause={handleTogglePause}
            onFinishRun={() => void handleFinishRun()}
          />
        ) : screen === 'summary' && selectedRun ? (
          <>
            <RunSummaryScreen
              run={selectedRun}
              profile={profile}
              currentStreak={gamification.currentStreak}
              brokenPBs={personalBestData.brokenPBsByRunId[selectedRun.id] ?? []}
              theme={theme}
              isSignedIn={Boolean(user)}
              onUpdateTitle={handleUpdateTitle}
              onUpdateDistance={handleUpdateDistance}
              onDeleteRun={handleDeleteRun}
              onViewHistory={() => setScreen('history')}
            />
            <AdsterraBanner300x250 />
          </>
        ) : (
          <SwipeTabView
            activeTab={activePrimaryTab}
            onChangeTab={(tab) => setScreen(tab)}
            renderTab={(tab, isActive) => {
              if (tab === 'calibration') {
                return (
                  <CalibrationScreen
                    signalQuality={signalQuality}
                    accuracyMeters={accuracyMeters}
                    isGpsStale={isGpsStale}
                    currentPosition={currentPosition}
                    goalConfig={goalConfig}
                    onSelectGoalConfig={handleSelectGoalConfig}
                    currentStreak={gamification.currentStreak}
                    todayDistanceKm={todayDistanceKm}
                    todayQualifiedStreak={gamification.todayQualifiedStreak}
                    totalDistanceKm={aggregateStats.totalDistanceKm}
                    totalRuns={aggregateStats.totalRuns}
                    longestRunKm={aggregateStats.longestRunKm}
                    countdownSec={countdownSec}
                    autoPauseEnabled={autoPauseEnabled}
                    voiceAlertsEnabled={voiceAlertsEnabled}
                    splitAlertInterval={splitAlertInterval}
                    splitAlertCueMode={splitAlertCueMode}
                    onSelectSplitAlertInterval={handleSelectSplitAlertInterval}
                    onToggleAutoPause={handleToggleAutoPauseEnabled}
                    onToggleVoiceAlerts={handleToggleVoiceAlerts}
                    onOpenRunSettings={() => setShowRunSettingsModal(true)}
                    onOpenScreenAwakeNotice={() => setShowScreenNotice(true)}
                    streakFreezeEnabled={streakProtection.freezeEnabled}
                    streakFreezeUsedThisWeek={streakFreezeSummary.freezeUsedThisWeek}
                    streakWarningDismissed={
                      streakProtection.dismissedWarningDateKey === gamification.todayDateKey
                    }
                    onDismissStreakWarning={handleDismissStreakWarning}
                    onToggleStreakFreeze={handleToggleStreakFreeze}
                    onStartRun={handleRequestStartRun}
                    onRetryGps={requestInitialOrRetryGps}
                    gpsError={gpsError}
                    weeklySchedule={weeklySchedule}
                    activePlanPeriod={activePlan?.period}
                    todayDateKey={todayDateKey}
                    onToggleWorkoutCompletion={handleToggleWorkoutCompletion}
                    onOpenWeeklySchedule={handleOpenWeeklySchedule}
                    onOpenCoach={() => setScreen('coach')}
                    activeCoachPlanSummary={activeCoachPlanSummary}
                  />
                );
              }
              if (tab === 'history') {
                return (
                  <HistoryScreen
                    runs={runs}
                    stats={aggregateStats}
                    profile={profile}
                    personalBests={personalBestData.summary}
                    brokenPBsByRunId={personalBestData.brokenPBsByRunId}
                    authReady={authReady}
                    user={user}
                    isSyncing={isSyncing}
                    pendingSyncCount={pendingSyncCount}
                    quarantinedSyncCount={quarantinedSyncCount}
                    authError={authError}
                    syncNotice={syncNotice}
                    onSignIn={() => void handleSignIn()}
                    onSignOut={() => void handleSignOut()}
                    onSyncNow={() => {
                      if (userRef.current) {
                        void performCloudSyncForUser(userRef.current, { isManualRetry: true });
                      }
                    }}
                    onExportBackup={handleExportSyncBackup}
                    onDiscardFailedSyncItems={handleDiscardFailedSyncItems}
                    onSelectRun={(run) => {
                      setSelectedRun(run);
                      setScreen('summary');
                    }}
                    onDeleteRun={handleDeleteRun}
                    onGoToTrack={() => setScreen('calibration')}
                    isActiveTab={isActive}
                    currentStreak={gamification.currentStreak}
                    todayDateKey={todayDateKey}
                  />
                );
              }
              if (tab === 'ranks') {
                return (
                  <>
                    <RanksScreen
                      gamification={gamification}
                      user={user}
                      weeklyDistanceKm={weeklyDistanceKm}
                      totalDistanceKm={aggregateStats.totalDistanceKm}
                      onGoToTrack={() => setScreen('calibration')}
                      runs={runs}
                      personalBests={personalBestData.summary}
                      myUsername={athletePrivacy.username}
                      myDisplayName={athletePrivacy.displayName}
                      todayDateKey={todayDateKey}
                      onOpenPrivacySettings={handleOpenPrivacySettings}
                    />
                    <AdsterraBanner300x250 enabled={isActive} />
                  </>
                );
              }
              return (
                <ProfileScreen
                  profile={profile}
                  onSaveProfile={handleSaveProfile}
                  gamification={gamification}
                  personalBests={personalBestData.summary}
                  streakFreezeEnabled={streakProtection.freezeEnabled}
                  streakFreezeUsedThisWeek={streakFreezeSummary.freezeUsedThisWeek}
                  streakFreezeRestDayKey={streakFreezeSummary.freezeRestDayKey}
                  onToggleStreakFreeze={handleToggleStreakFreeze}
                  onRewardedAdClaimed={handleRewardedAdClaimed}
                  authReady={authReady}
                  user={user}
                  isSyncing={isSyncing}
                  pendingSyncCount={pendingSyncCount}
                  quarantinedSyncCount={quarantinedSyncCount}
                  authError={authError}
                  syncNotice={syncNotice}
                  onSignIn={() => void handleSignIn()}
                  onSignOut={() => void handleSignOut()}
                  onSyncNow={() => {
                    if (userRef.current) {
                      void performCloudSyncForUser(userRef.current, { isManualRetry: true });
                    }
                  }}
                  onExportBackup={handleExportSyncBackup}
                  onDiscardFailedSyncItems={handleDiscardFailedSyncItems}
                  onOpenDemo={() => setShowIntro(true)}
                  isActiveTab={isActive}
                  weeklySchedule={weeklySchedule}
                  activePlanPeriod={activePlan?.period}
                  todayDateKey={todayDateKey}
                  onSaveWeeklySchedule={handleSaveWeeklySchedule}
                  athletePrivacy={athletePrivacy}
                  isSavingPrivacy={isSavingPrivacy}
                  onSaveAthletePrivacy={handleSaveAthletePrivacy}
                  customWorkouts={customWorkouts}
                  onSaveCustomWorkout={handleSaveCustomWorkout}
                  onDeleteCustomWorkout={handleDeleteCustomWorkout}
                  onStartCustomWorkout={handleStartCustomWorkout}
                  onConfirmWorkoutScheduleDay={handleConfirmWorkoutScheduleDay}
                  runs={runs}
                  coachPlans={scheduleState.plans}
                  coachChatHistory={loadCoachChatHistory(user?.uid ?? null)}
                  onRestoreBackup={handleRestoreBackup}
                />
              );
            }}
          />
        )}
      </main>

      {screen !== 'live' && (
        <BottomNav
          activeTab={activePrimaryTab}
          onSelectTab={(tab) => setScreen(tab)}
        />
      )}
    </div>
  );
}
