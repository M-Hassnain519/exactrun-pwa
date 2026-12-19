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
} from './types/run';
import {
  AntiDriftProcessor,
  classifySignalQuality,
  haversineMeters,
} from './utils/gpsAccuracyEngine';
import {
  cancelSpeech,
  CountdownDuration,
  createWakeLockController,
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
import {
  backupMissingAdClaimsToCloud,
  backupRunsToCloud,
  clearAuthSessionHint,
  deleteCloudRun,
  fetchCloudProfile,
  GoogleSignInError,
  resolveStartupAuthState,
  restoreAdClaimsFromCloud,
  restoreRunsFromCloud,
  retryTransient,
  saveAuthSessionHint,
  signInWithGoogle,
  signOutAccount,
  syncGamificationToCloud,
  syncProfileToCloud,
  syncSingleAdClaimToCloud,
  syncSingleRunToCloud,
  updateCloudRunMetrics,
  updateCloudRunTitle,
} from './utils/cloudSync';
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
  loadActiveRunSession,
  saveActiveRunSession,
} from './utils/activeSession';
import {
  computeAggregateStats,
  deleteRunRecord,
  enqueueSyncOp,
  loadPendingSyncOps,
  loadRunHistory,
  recoverRunsFromIndexedDBIfNeeded,
  removeSyncOp,
  saveRunRecord,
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

  const [screen, setScreen] = useState<AppScreen>(() =>
    restoredSession ? 'live' : 'calibration'
  );
  const [runs, setRuns] = useState<RunRecord[]>(() => loadRunHistory());
  const [gamification, setGamification] = useState<GamificationState>(() =>
    loadVerifiedGamificationState(loadRunHistory())
  );
  const [selectedRun, setSelectedRun] = useState<RunRecord | null>(null);
  const [profile, setProfile] = useState<RunnerProfile>(() => loadRunnerProfile());
  const [theme, setTheme] = useState<AppTheme>(() => loadTheme());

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
  const [authError, setAuthError] = useState<string | null>(null);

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
  const [elapsedSec, setElapsedSec] = useState(() => {
    if (!restoredSession) return 0;
    let totalMs = restoredSession.accumulatedActiveMs;
    if (
      !restoredSession.isPaused &&
      !restoredSession.isAutoPaused &&
      restoredSession.activeSegmentStartMs !== null
    ) {
      totalMs += Math.max(0, Date.now() - restoredSession.activeSegmentStartMs);
    }
    return Math.max(0, totalMs / 1000);
  });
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
  const processorRef = useRef(new AntiDriftProcessor());
  const wakeLockRef = useRef(createWakeLockController());
  const watchIdRef = useRef<number | null>(null);
  const lastGpsEventMsRef = useRef(0);
  const lastForegroundSyncMsRef = useRef(0);
  const lastDraftSaveMsRef = useRef(0);
  const currentPositionRef = useRef<{
    lat: number;
    lng: number;
    accuracy: number;
    timestamp: number;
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
    restoredSession ? restoredSession.accumulatedActiveMs : 0
  );
  const activeSegmentStartMsRef = useRef<number | null>(
    restoredSession ? restoredSession.activeSegmentStartMs : null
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
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  // Recover mirrored run history from IndexedDB if localStorage cache was cleared
  useEffect(() => {
    let mounted = true;
    void recoverRunsFromIndexedDBIfNeeded().then((recovered) => {
      if (!mounted || !recovered || recovered.length === 0) return;
      setRuns(recovered);
      const { state: recoveredGamification } = reconcileGamificationFromRuns(recovered);
      setGamification(recoveredGamification);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const performCloudSyncForUser = useCallback(async (activeUser: User) => {
    // Never interrupt or stall an active GPS live run; defer sync until run completes/exits
    if (screenRef.current === 'live') {
      pendingCloudSyncRef.current = true;
      return;
    }
    if (syncInFlightRef.current) {
      pendingCloudSyncRef.current = true;
      return;
    }

    syncInFlightRef.current = true;
    setIsSyncing(true);
    setAuthError(null);

    try {
      await activeUser.getIdToken(false).catch(() => {});

      // Replay queued offline edits/deletes/uploads first
      const queuedOps = loadPendingSyncOps();
      const runsSnapshotBeforeQueue = loadRunHistory();
      for (const op of queuedOps) {
        if (op.type === 'deleteRun') {
          await retryTransient(() => deleteCloudRun(activeUser.uid, op.runId));
          removeSyncOp(op.id);
        } else if (op.type === 'updateTitle') {
          await retryTransient(() => updateCloudRunTitle(activeUser.uid, op.runId, op.title));
          removeSyncOp(op.id);
        } else if (op.type === 'updateMetrics') {
          await retryTransient(() =>
            updateCloudRunMetrics(activeUser.uid, op.runId, {
              distanceKm: op.distanceKm,
              avgPaceSecPerKm: op.avgPaceSecPerKm,
              calories: op.calories,
            })
          );
          removeSyncOp(op.id);
        } else if (op.type === 'upsertRun') {
          const target = runsSnapshotBeforeQueue.find((r) => r.id === op.runId);
          if (target) {
            await retryTransient(() => syncSingleRunToCloud(activeUser.uid, target));
          }
          removeSyncOp(op.id);
        }
      }

      const localCurrent = loadRunHistory();
      const localAds = loadRewardedAdClaims();

      const { mergedRuns } = await retryTransient(() =>
        restoreRunsFromCloud(activeUser.uid, localCurrent)
      );
      const mergedAdClaims = await retryTransient(() =>
        restoreAdClaimsFromCloud(activeUser.uid, localAds)
      );

      await retryTransient(() => backupRunsToCloud(activeUser.uid, mergedRuns));
      await retryTransient(() =>
        backupMissingAdClaimsToCloud(activeUser.uid, mergedAdClaims)
      );

      const syncedRuns = updateRunsSyncStatus('all', 'synced');
      setRuns(syncedRuns);
      setPendingSyncCount(loadPendingSyncOps().length);

      const { state: nextGamification } = reconcileGamificationFromRuns(
        syncedRuns,
        new Date(),
        mergedAdClaims
      );
      setGamification(nextGamification);

      await retryTransient(() =>
        syncGamificationToCloud(
          activeUser.uid,
          activeUser.displayName,
          nextGamification
        )
      );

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

      lastAutoRestoredUidRef.current = activeUser.uid;
      pendingCloudSyncRef.current = false;
      setAuthError(null);
    } catch {
      pendingCloudSyncRef.current = true;
      const remainingQueue = loadPendingSyncOps().length;
      setPendingSyncCount(remainingQueue);
      const hasUnsyncedRuns = loadRunHistory().some((r) => r.syncStatus === 'pending');
      if (remainingQueue > 0 || hasUnsyncedRuns) {
        const offline =
          typeof navigator !== 'undefined' && navigator.onLine === false;
        setAuthError(
          offline
            ? 'Offline right now. Local data is safe and will sync automatically when reconnected.'
            : 'Cloud sync paused temporarily. Local data remains safe and will retry automatically.'
        );
      } else {
        setAuthError((prev) =>
          prev &&
          (prev.startsWith('Cloud sync paused temporarily') ||
            prev.startsWith('Offline right now') ||
            prev.includes('Cloud backup will retry automatically'))
            ? null
            : prev
        );
      }
    } finally {
      syncInFlightRef.current = false;
      setIsSyncing(false);
    }
  }, []);

  // Persist and restore Firebase Auth state reliably across refreshes, tabs, and PWAs
  useEffect(() => {
    let active = true;

    const applySignedInUser = (nextUser: User) => {
      setUser(nextUser);
      userRef.current = nextUser;
      setAuthReady(true);
      setAuthError(null);
      saveAuthSessionHint(nextUser.uid);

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
        return;
      }

      // Wait for authStateReady + redirect result before concluding user is in Guest Mode
      if (!startupAuthResolvedRef.current) {
        return;
      }

      setUser(null);
      userRef.current = null;
      setAuthReady(true);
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

  const persistCurrentRunSnapshot = useCallback(() => {
    if (screenRef.current !== 'live') return;
    lastDraftSaveMsRef.current = Date.now();
    saveActiveRunSession({
      version: 1,
      savedAtMs: lastDraftSaveMsRef.current,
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
      lastKnownPosition: currentPositionRef.current,
      processor: processorRef.current.exportSnapshot(),
    });
  }, []);

  const evaluateGoalAndIntervals = useCallback(
    (currentDistMeters: number, currentElapsedSec: number) => {
      if (screenRef.current !== 'live') return;
      const goal = goalConfigRef.current;
      if (goal.mode === 'free') return;

      if (
        (goal.mode === 'distance' || goal.mode === 'target_pace') &&
        typeof goal.targetDistanceKm === 'number' &&
        goal.targetDistanceKm > 0 &&
        !goalTargetCompletedRef.current &&
        currentDistMeters >= goal.targetDistanceKm * 1000
      ) {
        goalTargetCompletedRef.current = true;
        triggerGoalOrPhaseCue({
          enabled: voiceAlertsEnabledRef.current,
          cueMode: splitAlertCueModeRef.current,
          kind: 'goal',
          spokenText: `Target distance ${goal.targetDistanceKm.toFixed(1)} kilometers reached.`,
        });
        persistCurrentRunSnapshot();
        return;
      }

      if (
        goal.mode === 'time' &&
        typeof goal.targetDurationSec === 'number' &&
        goal.targetDurationSec > 0 &&
        !goalTargetCompletedRef.current &&
        currentElapsedSec >= goal.targetDurationSec
      ) {
        goalTargetCompletedRef.current = true;
        triggerGoalOrPhaseCue({
          enabled: voiceAlertsEnabledRef.current,
          cueMode: splitAlertCueModeRef.current,
          kind: 'goal',
          spokenText: 'Time goal complete. Great run!',
        });
        persistCurrentRunSnapshot();
        return;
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
            triggerGoalOrPhaseCue({
              enabled: voiceAlertsEnabledRef.current,
              cueMode: splitAlertCueModeRef.current,
              kind: 'goal',
              spokenText: 'Intervals complete. Great workout!',
            });
            persistCurrentRunSnapshot();
          } else {
            const nextState: IntervalLiveState = {
              ...st,
              phase: 'rest',
              phaseStartDistM: currentDistMeters,
              phaseStartElapsedSec: currentElapsedSec,
            };
            intervalStateRef.current = nextState;
            setIntervalState(nextState);
            triggerGoalOrPhaseCue({
              enabled: voiceAlertsEnabledRef.current,
              cueMode: splitAlertCueModeRef.current,
              kind: 'work_done',
              spokenText: `Interval ${st.round} complete. Rest ${restSec} seconds.`,
            });
            persistCurrentRunSnapshot();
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
          triggerGoalOrPhaseCue({
            enabled: voiceAlertsEnabledRef.current,
            cueMode: splitAlertCueModeRef.current,
            kind: 'rest_done',
            spokenText: `Rest complete. Start interval ${nextRound} of ${st.totalRounds}.`,
          });
          persistCurrentRunSnapshot();
        }
      }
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
      const nowMs = Date.now();
      // Reject stale OS-cached fixes replayed immediately after screen unlock or tab wake
      if (
        Number.isFinite(reading.timestamp) &&
        reading.timestamp > 1_000_000_000_000 &&
        nowMs - reading.timestamp > 20_000
      ) {
        if (screenRef.current === 'live' && !isPausedRef.current) {
          setIsGpsStale(true);
        }
        return;
      }

      lastGpsEventMsRef.current = nowMs;
      setIsGpsStale(false);
      const quality = classifySignalQuality(reading.accuracy);
      setSignalQuality(quality);
      setAccuracyMeters(reading.accuracy);
      setGpsError(null);
      const nextPosition = {
        lat: reading.lat,
        lng: reading.lng,
        accuracy: reading.accuracy,
        timestamp: reading.timestamp,
      };
      currentPositionRef.current = nextPosition;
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
            let confirmedResume = distFromAnchor >= 11 && reading.accuracy <= 12;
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
            activeSegmentStartMsRef.current = nowMs;
            lastMovementAtMsRef.current = nowMs;
            processorRef.current.resetAnchorOnResume();
            lastReadingDistanceMetersRef.current = processorRef.current.getDistanceMeters();
            lastReadingElapsedSecRef.current = getCurrentElapsedSec();
            void wakeLockRef.current.acquire().then((locked) => setWakeLockActive(locked));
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
        reading.timestamp
      );

      setDistanceMeters(result.totalDistanceMeters);
      if (result.accepted) {
        setLiveAvgPaceSecPerKm(result.avgPaceSecPerKm);
        if (result.deltaMeters >= 2.0 || processorRef.current.getRoute().length <= 1) {
          lastMovementAtMsRef.current = nowMs;
        }
        const safeEle =
          typeof reading.altitude === 'number' && Number.isFinite(reading.altitude)
            ? reading.altitude
            : null;
        routeElevationsRef.current.push(safeEle);
      }

      if (result.accepted) {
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

        const distSpanM = Math.max(0.01, newDistMeters - prevDistMeters);
        const timeSpanSec = Math.max(0, nowElapsedSec - prevElapsedSec);
        const interpolateMarkElapsed = (targetMeters: number): number => {
          if (newDistMeters <= prevDistMeters) return nowElapsedSec;
          const frac = Math.min(
            1,
            Math.max(0, (targetMeters - prevDistMeters) / distSpanM)
          );
          return prevElapsedSec + frac * timeSpanSec;
        };

        // Check for completed 500m (0.50 km) splits (supports multi-split batch catch-up)
        const completedHalfKm = Math.floor(newDistMeters / 500);
        if (completedHalfKm > lastRecordedHalfKmRef.current) {
          let latestHalfSplit: SplitRecord | null = null;
          while (lastRecordedHalfKmRef.current < completedHalfKm) {
            const nextHalfIdx = lastRecordedHalfKmRef.current + 1;
            const markMeters = nextHalfIdx * 500;
            const markElapsed = Math.max(
              lastHalfKmSplitElapsedSecRef.current + 1,
              interpolateMarkElapsed(markMeters)
            );
            const halfSplitDur = Math.max(
              1,
              markElapsed - lastHalfKmSplitElapsedSecRef.current
            );
            const newHalfSplit: SplitRecord = {
              kmIndex: nextHalfIdx,
              splitDurationSec: halfSplitDur,
              cumulativeDurationSec: markElapsed,
              paceSecPerKm: halfSplitDur / 0.5,
            };
            lastRecordedHalfKmRef.current = nextHalfIdx;
            lastHalfKmSplitElapsedSecRef.current = markElapsed;
            splits500mRef.current = [...splits500mRef.current, newHalfSplit];
            latestHalfSplit = newHalfSplit;
          }
          setSplits500m(splits500mRef.current);

          if (latestHalfSplit && splitAlertIntervalRef.current === '500m') {
            const cueKey = `500m-${latestHalfSplit.kmIndex}`;
            if (!firedSplitCuesRef.current.has(cueKey)) {
              firedSplitCuesRef.current.add(cueKey);
              showSplitNotification(latestHalfSplit);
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

        // Check for completed 1.00 km splits
        const completedKm = Math.floor(newDistMeters / 1000);
        if (completedKm > lastRecordedKmRef.current) {
          let latestCompletedSplit: SplitRecord | null = null;

          while (lastRecordedKmRef.current < completedKm) {
            const nextKm = lastRecordedKmRef.current + 1;
            const markMeters = nextKm * 1000;
            const markElapsed = Math.max(
              lastSplitElapsedSecRef.current + 1,
              interpolateMarkElapsed(markMeters)
            );
            const splitDur = Math.max(
              1,
              markElapsed - lastSplitElapsedSecRef.current
            );
            const newSplit: SplitRecord = {
              kmIndex: nextKm,
              splitDurationSec: splitDur,
              cumulativeDurationSec: markElapsed,
              paceSecPerKm: splitDur,
            };
            lastRecordedKmRef.current = nextKm;
            lastSplitElapsedSecRef.current = markElapsed;
            splitsRef.current = [...splitsRef.current, newSplit];
            latestCompletedSplit = newSplit;
          }

          setSplits(splitsRef.current);
          if (latestCompletedSplit && splitAlertIntervalRef.current === '1km') {
            const cueKey = `1km-${latestCompletedSplit.kmIndex}`;
            if (!firedSplitCuesRef.current.has(cueKey)) {
              firedSplitCuesRef.current.add(cueKey);
              showSplitNotification(latestCompletedSplit);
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

        lastReadingDistanceMetersRef.current = newDistMeters;
        lastReadingElapsedSecRef.current = nowElapsedSec;
        evaluateGoalAndIntervals(newDistMeters, nowElapsedSec);
        persistCurrentRunSnapshot();
      } else if (nowMs - lastDraftSaveMsRef.current >= 3000) {
        persistCurrentRunSnapshot();
      }
    },
    [
      evaluateGoalAndIntervals,
      getCurrentElapsedSec,
      persistCurrentRunSnapshot,
      showSplitNotification,
    ]
  );

  const startGpsWatch = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setSignalQuality('unavailable');
      setGpsError('Geolocation is not supported by this browser.');
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    setSignalQuality((prev) => (prev === 'denied' ? 'acquiring' : prev));
    setGpsError(null);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        handleIncomingReading({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
          altitude: pos.coords.altitude,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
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
  }, [handleIncomingReading]);

  const requestInitialOrRetryGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setSignalQuality('unavailable');
      setGpsError('Geolocation is not supported by this browser.');
      return;
    }

    setSignalQuality((prev) => (prev === 'denied' ? 'acquiring' : prev));
    setGpsError(null);

    // Trigger immediate upfront high-accuracy geolocation permission & fix request
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleIncomingReading({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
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

    startGpsWatch();
  }, [handleIncomingReading, startGpsWatch]);

  const refreshGpsOnForeground = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;

    const now = Date.now();
    if (now - lastForegroundSyncMsRef.current < 1000) return;
    lastForegroundSyncMsRef.current = now;

    // Request an immediate fresh high-accuracy fix after wake-up
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleIncomingReading({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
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

    // If watchPosition stalled for > 4 seconds while backgrounded or locked, restart it cleanly
    if (now - lastGpsEventMsRef.current > 4000) {
      if (screenRef.current === 'live' && !isPausedRef.current && lastGpsEventMsRef.current > 0) {
        setIsGpsStale(true);
      }
      startGpsWatch();
    }
  }, [handleIncomingReading, startGpsWatch]);

  // Upfront permissions & audio/speech readiness on app launch
  useEffect(() => {
    requestInitialOrRetryGps();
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
            setSignalQuality('denied');
            setGpsError(
              'Location permission blocked. Allow location access for ExactRun and tap Enable GPS.'
            );
          }
          status.onchange = () => {
            if (status.state === 'granted') {
              requestInitialOrRetryGps();
            } else if (status.state === 'denied') {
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
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      void wakeLockRef.current.release();
      if (splitBannerTimerRef.current !== null) {
        window.clearTimeout(splitBannerTimerRef.current);
      }
    };
  }, [requestInitialOrRetryGps]);

  // Wall-clock elapsed timer, Auto-Pause 10s idle detector, GPS stall watchdog & periodic snapshot
  useEffect(() => {
    if (screen !== 'live') {
      setIsGpsStale(false);
      return;
    }
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      const activeMovingSec = getCurrentElapsedSec();
      setElapsedSec(activeMovingSec);
      setTotalElapsedSec(Math.max(0, (nowMs - runStartMsRef.current) / 1000));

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
        setElapsedSec(getCurrentElapsedSec());
        persistCurrentRunSnapshot();
      }
    }, 250);
    const snapshotTimer = window.setInterval(() => {
      persistCurrentRunSnapshot();
    }, 3000);
    const gpsWatchdogTimer = window.setInterval(() => {
      if (isPausedRef.current) {
        setIsGpsStale(false);
        return;
      }
      const sinceLastGpsMs = Date.now() - lastGpsEventMsRef.current;
      if (lastGpsEventMsRef.current > 0 && sinceLastGpsMs > 9_000) {
        setIsGpsStale(true);
        refreshGpsOnForeground();
      }
    }, 4000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(snapshotTimer);
      window.clearInterval(gpsWatchdogTimer);
    };
  }, [
    screen,
    evaluateGoalAndIntervals,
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
      refreshGpsOnForeground();
    };

    const handleDraftSaveOnly = () => {
      if (screenRef.current === 'live') {
        persistCurrentRunSnapshot();
      }
    };

    const handleBackgroundPause = () => {
      if (screenRef.current === 'live') {
        persistCurrentRunSnapshot();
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
  }, [getCurrentElapsedSec, persistCurrentRunSnapshot, refreshGpsOnForeground]);

  const startRunActive = useCallback(async () => {
    unlockAudio();
    unlockSpeech();
    processorRef.current.reset();
    const startNowMs = Date.now();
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
    setIsGpsStale(false);
    goalTargetCompletedRef.current = false;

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
    setRoute([]);
    setSplits([]);
    setSplits500m([]);
    setActiveSplitBanner(null);

    // Seed origin if live GPS already locked using a fresh reading
    if (
      currentPosition &&
      currentPosition.accuracy <= 15 &&
      Date.now() - currentPosition.timestamp <= 20_000
    ) {
      const seedRes = processorRef.current.processReading(
        currentPosition.lat,
        currentPosition.lng,
        currentPosition.accuracy,
        currentPosition.timestamp
      );
      if (seedRes.accepted) {
        routeElevationsRef.current.push(null);
        setRoute(
          processorRef.current
            .getRoute()
            .map((pt) => [pt.lat, pt.lng] as [number, number])
        );
      }
    }

    setScreen('live');
    screenRef.current = 'live';
    persistCurrentRunSnapshot();

    const locked = await wakeLockRef.current.acquire();
    setWakeLockActive(locked);
  }, [currentPosition, persistCurrentRunSnapshot]);

  const handleRequestStartRun = useCallback(() => {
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
  }, [countdownSec, startRunActive]);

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
      persistCurrentRunSnapshot();
      refreshGpsOnForeground();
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
      setElapsedSec(getCurrentElapsedSec());
      setIsPaused(true);
      isPausedRef.current = true;
      persistCurrentRunSnapshot();
      void wakeLockRef.current.release();
      setWakeLockActive(false);
    }
  }, [getCurrentElapsedSec, persistCurrentRunSnapshot, refreshGpsOnForeground]);

  const handleFinishRun = useCallback(async () => {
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

    clearActiveRunSession();
    await wakeLockRef.current.release();
    cancelSpeech();
    setWakeLockActive(false);

    const finalDurationSec = Math.max(
      1,
      Math.round(accumulatedActiveMsRef.current / 1000)
    );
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

    // Append final partial 1 km split if >= 0.05 km beyond the last full kilometer
    const finalSplits = [...splitsRef.current];
    const remainingKm = finalDistanceKm - lastRecordedKmRef.current;
    if (remainingKm >= 0.05) {
      const partialDur = Math.max(
        1,
        finalDurationSec - lastSplitElapsedSecRef.current
      );
      finalSplits.push({
        kmIndex: lastRecordedKmRef.current + 1,
        splitDurationSec: partialDur,
        cumulativeDurationSec: finalDurationSec,
        paceSecPerKm: partialDur / remainingKm,
        isPartial: true,
        partialDistanceKm: remainingKm,
      });
    }

    // Append final partial 500m split if >= 0.05 km beyond the last full 500m mark
    const finalSplits500m = [...splits500mRef.current];
    const remainingHalfKm = finalDistanceKm - lastRecordedHalfKmRef.current * 0.5;
    if (remainingHalfKm >= 0.05) {
      const partialHalfDur = Math.max(
        1,
        finalDurationSec - lastHalfKmSplitElapsedSecRef.current
      );
      finalSplits500m.push({
        kmIndex: lastRecordedHalfKmRef.current + 1,
        splitDurationSec: partialHalfDur,
        cumulativeDurationSec: finalDurationSec,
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
      finalMovingSec >= 10 ? finalMovingSec : finalDurationSec;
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

    const runId = `run_${Date.now()}`;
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

    const updatedRuns = saveRunRecord(record);
    setRuns(updatedRuns);
    const { state: nextGamification } = reconcileGamificationFromRuns(updatedRuns);
    setGamification(nextGamification);
    setSelectedRun(record);
    setActiveSplitBanner(null);
    setScreen('summary');

    // Auto-backup newly completed run & verified points/rank when signed in (with offline retry queue)
    if (activeUser) {
      const opId = `upsert_${runId}_${Date.now()}`;
      enqueueSyncOp({
        id: opId,
        type: 'upsertRun',
        runId,
        createdAtMs: Date.now(),
      });
      setPendingSyncCount(loadPendingSyncOps().length);

      void Promise.all([
        retryTransient(() => syncSingleRunToCloud(activeUser.uid, record)),
        retryTransient(() =>
          syncGamificationToCloud(
            activeUser.uid,
            activeUser.displayName,
            nextGamification
          )
        ),
      ])
        .then(() => {
          removeSyncOp(opId);
          const syncedList = updateRunsSyncStatus([runId], 'synced');
          setRuns(syncedList);
          const refreshed = syncedList.find((r) => r.id === runId);
          if (refreshed) setSelectedRun(refreshed);
          const remaining = loadPendingSyncOps().length;
          setPendingSyncCount(remaining);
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
        })
        .catch(() => {
          pendingCloudSyncRef.current = true;
          setPendingSyncCount(loadPendingSyncOps().length);
          setAuthError(
            'Run saved locally. Cloud backup will retry automatically when online.'
          );
        });
    }
  }, [targetKm]);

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
    if (activeUser) {
      const uid = activeUser.uid;
      const opId = `title_${id}_${Date.now()}`;
      enqueueSyncOp({
        id: opId,
        type: 'updateTitle',
        runId: id,
        title,
        createdAtMs: Date.now(),
      });
      setPendingSyncCount(loadPendingSyncOps().length);

      void retryTransient(() => updateCloudRunTitle(uid, id, title))
        .then(() => {
          removeSyncOp(opId);
          const syncedList = updateRunsSyncStatus([id], 'synced');
          setRuns(syncedList);
          setSelectedRun((prev) =>
            prev && prev.id === id ? { ...prev, syncStatus: 'synced' } : prev
          );
          setPendingSyncCount(loadPendingSyncOps().length);
        })
        .catch(() => {
          pendingCloudSyncRef.current = true;
          setPendingSyncCount(loadPendingSyncOps().length);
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

    if (activeUser) {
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
      setPendingSyncCount(loadPendingSyncOps().length);

      void retryTransient(() =>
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
          setPendingSyncCount(loadPendingSyncOps().length);
        })
        .catch(() => {
          pendingCloudSyncRef.current = true;
          setPendingSyncCount(loadPendingSyncOps().length);
        });
    }
  };

  const handleDeleteRun = (id: string) => {
    const updated = deleteRunRecord(id);
    setRuns(updated);
    const { state: nextGamification } = reconcileGamificationFromRuns(updated);
    setGamification(nextGamification);
    if (selectedRun?.id === id) {
      setSelectedRun(null);
      setScreen('history');
    }
    if (userRef.current) {
      const activeUser = userRef.current;
      const opId = `delete_${id}_${Date.now()}`;
      enqueueSyncOp({
        id: opId,
        type: 'deleteRun',
        runId: id,
        createdAtMs: Date.now(),
      });
      setPendingSyncCount(loadPendingSyncOps().length);

      void Promise.all([
        deleteCloudRun(activeUser.uid, id),
        syncGamificationToCloud(
          activeUser.uid,
          activeUser.displayName,
          nextGamification
        ),
      ])
        .then(() => {
          removeSyncOp(opId);
          setPendingSyncCount(loadPendingSyncOps().length);
        })
        .catch(() => {
          pendingCloudSyncRef.current = true;
          setPendingSyncCount(loadPendingSyncOps().length);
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
      void retryTransient(() => syncProfileToCloud(uid, saved)).catch(() => {
        pendingCloudSyncRef.current = true;
      });
    }
  };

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
        ]).catch(() => {
          pendingCloudSyncRef.current = true;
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
    pendingCloudSyncRef.current = false;
    lastAutoRestoredUidRef.current = null;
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
    if (signalQuality === 'strong' || signalQuality === 'good') {
      return {
        label: 'GPS Ready',
        cls: 'border-emerald-600/25 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300',
        dotCls: 'bg-emerald-600 dark:bg-emerald-400',
      };
    }
    if (signalQuality === 'weak') {
      return {
        label: 'GPS Weak',
        cls: 'border-amber-500/30 bg-amber-50 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300',
        dotCls: 'bg-amber-500 dark:bg-amber-400',
      };
    }
    if (signalQuality === 'denied' || signalQuality === 'unavailable') {
      return {
        label: 'GPS Off',
        cls: 'border-rose-500/30 bg-rose-50 text-rose-700 dark:border-rose-400/35 dark:bg-rose-500/15 dark:text-rose-300',
        dotCls: 'bg-rose-500 dark:bg-rose-400',
      };
    }
    return {
      label: 'GPS Acquiring',
      cls: 'border-emerald-600/20 bg-emerald-50/80 text-emerald-800 dark:border-emerald-500/25 dark:bg-[#0D1E19] dark:text-emerald-200',
      dotCls: 'bg-emerald-500/80 dark:bg-emerald-400/80',
    };
  })();

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F4F8F6] text-slate-900 dark:bg-[#07120F] dark:text-[#F4FAF7]">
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
      <header className="sticky top-0 z-30 border-b border-[#DCE7E2] bg-white/90 backdrop-blur-md dark:border-[#1A352C] dark:bg-[#07120F]/92">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 sm:py-3">
          <button
            type="button"
            onClick={() => {
              if (screen !== 'live') setScreen('calibration');
            }}
            aria-label="ExactRun Home"
            className="flex items-center rounded-lg py-0.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-500"
          >
            <BrandLogo theme={theme} size="md" />
          </button>

          {screen === 'live' ? (
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-emerald-700 whitespace-nowrap sm:text-sm dark:text-emerald-400">
                Live Session
              </span>
              <button
                type="button"
                onClick={handleTogglePause}
                className="min-h-[40px] rounded-full border border-[#DCE7E2] bg-[#EFF5F2] px-4 py-1.5 text-xs font-bold text-slate-900 transition-colors hover:bg-emerald-100 whitespace-nowrap shrink-0 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-[#F4FAF7] dark:hover:bg-[#132922]"
              >
                {isPaused ? 'Resume' : 'Pause'}
              </button>
            </div>
          ) : screen === 'summary' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScreen('history')}
                className="min-h-[38px] rounded-full border border-[#DCE7E2] bg-[#EFF5F2] px-4 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-emerald-100 whitespace-nowrap shrink-0 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-[#F4FAF7] dark:hover:bg-[#132922]"
              >
                All Runs
              </button>
              <button
                type="button"
                onClick={() => handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#DCE7E2] bg-white text-slate-700 transition-colors hover:border-emerald-400 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-[#CBE0D8] dark:hover:border-emerald-500/50 dark:hover:text-emerald-300"
              >
                {theme === 'dark' ? (
                  <Sun className="h-[18px] w-[18px]" />
                ) : (
                  <Moon className="h-[18px] w-[18px]" />
                )}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={requestInitialOrRetryGps}
                title="Check or refresh GPS signal"
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-500 ${headerGpsBadge.cls}`}
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${headerGpsBadge.dotCls}`}
                  aria-hidden="true"
                />
                <span>{headerGpsBadge.label}</span>
              </button>

              <button
                type="button"
                onClick={() => handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#DCE7E2] bg-white text-slate-700 transition-colors hover:border-emerald-400 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-500 dark:border-[#1A352C] dark:bg-[#0D1E19] dark:text-[#CBE0D8] dark:hover:border-emerald-500/50 dark:hover:text-emerald-300"
              >
                {theme === 'dark' ? (
                  <Sun className="h-[18px] w-[18px]" />
                ) : (
                  <Moon className="h-[18px] w-[18px]" />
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
                    currentPosition={currentPosition}
                    goalConfig={goalConfig}
                    onSelectGoalConfig={handleSelectGoalConfig}
                    currentStreak={gamification.currentStreak}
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
                    onOpenRunSettings={() => setShowRunSettingsModal(true)}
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
                    authError={authError}
                    onSignIn={() => void handleSignIn()}
                    onSignOut={() => void handleSignOut()}
                    onSyncNow={() => {
                      if (userRef.current) {
                        void performCloudSyncForUser(userRef.current);
                      }
                    }}
                    onSelectRun={(run) => {
                      setSelectedRun(run);
                      setScreen('summary');
                    }}
                    onDeleteRun={handleDeleteRun}
                    onGoToTrack={() => setScreen('calibration')}
                    isActiveTab={isActive}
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
                  authError={authError}
                  onSignIn={() => void handleSignIn()}
                  onSignOut={() => void handleSignOut()}
                  onSyncNow={() => {
                    if (userRef.current) {
                      void performCloudSyncForUser(userRef.current);
                    }
                  }}
                  onOpenDemo={() => setShowIntro(true)}
                  isActiveTab={isActive}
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
