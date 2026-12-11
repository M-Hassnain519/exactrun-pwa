import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth } from './firebase';
import {
  AppScreen,
  GamificationState,
  GpsReading,
  RunnerProfile,
  RunRecord,
  SignalQuality,
  SplitRecord,
} from './types/run';
import {
  AntiDriftProcessor,
  classifySignalQuality,
} from './utils/gpsAccuracyEngine';
import {
  announceKmSplit,
  cancelSpeech,
  CountdownDuration,
  createWakeLockController,
  loadCountdownSec,
  loadVoiceAlertsEnabled,
  playCountdownTick,
  playSplitBeep,
  primeSpeechVoices,
  saveCountdownSec,
  saveVoiceAlertsEnabled,
  triggerSplitVibration,
  unlockAudio,
  unlockSpeech,
} from './utils/feedback';
import {
  backupMissingAdClaimsToCloud,
  backupRunsToCloud,
  deleteCloudRun,
  fetchCloudProfile,
  restoreAdClaimsFromCloud,
  restoreRunsFromCloud,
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
  loadRewardedAdClaims,
  loadVerifiedGamificationState,
  previewRunPointsAward,
  reconcileGamificationFromRuns,
  recordVerifiedAdClaim,
} from './utils/gamification';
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
  loadRunHistory,
  saveRunRecord,
  updateRunMetrics,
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
import { BrandLogo } from './components/BrandLogo';
import { CalibrationScreen } from './components/CalibrationScreen';
import { CountdownOverlay } from './components/CountdownOverlay';
import { HistoryScreen } from './components/HistoryScreen';
import { IntroWalkthrough } from './components/IntroWalkthrough';
import { LiveRunScreen } from './components/LiveRunScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import { RanksScreen } from './components/RanksScreen';
import { RunSummaryScreen } from './components/RunSummaryScreen';
import { ScreenAwakeNoticeModal } from './components/ScreenAwakeNoticeModal';
import { SplitBanner } from './components/SplitBanner';
import { UpdateBanner } from './components/UpdateBanner';

const INTRO_SEEN_KEY = 'exactrun_intro_seen_v1';

function buildDefaultRunTitle(targetKm: number | null): string {
  const hour = new Date().getHours();
  const timeOfDay =
    hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  return targetKm ? `${timeOfDay} ${targetKm} km Run` : `${timeOfDay} Open Run`;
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
  const [targetKm, setTargetKm] = useState<number | null>(() =>
    restoredSession ? restoredSession.targetKm : 5
  );
  const [signalQuality, setSignalQuality] = useState<SignalQuality>('acquiring');
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [currentPosition, setCurrentPosition] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    timestamp: number;
  } | null>(null);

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

  // Optional Firebase Auth & Cloud Sync state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // In-app version check state
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);

  // Active run & countdown state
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
  const [isPaused, setIsPaused] = useState(() =>
    restoredSession ? restoredSession.isPaused : false
  );
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [distanceMeters, setDistanceMeters] = useState(() =>
    restoredSession ? restoredSession.processor.totalDistanceMeters : 0
  );
  const [elapsedSec, setElapsedSec] = useState(() => {
    if (!restoredSession) return 0;
    let totalMs = restoredSession.accumulatedActiveMs;
    if (!restoredSession.isPaused && restoredSession.activeSegmentStartMs !== null) {
      totalMs += Math.max(0, Date.now() - restoredSession.activeSegmentStartMs);
    }
    return Math.max(0, totalMs / 1000);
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
  const [activeSplitBanner, setActiveSplitBanner] = useState<SplitRecord | null>(null);

  // Refs for real-time GPS event handlers without stale closures
  const screenRef = useRef<AppScreen>(screen);
  const isPausedRef = useRef(isPaused);
  const targetKmRef = useRef<number | null>(targetKm);
  const voiceAlertsEnabledRef = useRef(voiceAlertsEnabled);
  const processorRef = useRef(new AntiDriftProcessor());
  const wakeLockRef = useRef(createWakeLockController());
  const watchIdRef = useRef<number | null>(null);
  const lastGpsEventMsRef = useRef(0);
  const lastForegroundSyncMsRef = useRef(0);

  const runStartIsoRef = useRef<string>(
    restoredSession ? restoredSession.runStartIso : new Date().toISOString()
  );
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

  useEffect(() => {
    if (!restoredSession) return;
    processorRef.current.restoreSnapshot(restoredSession.processor);
    if (!restoredSession.isPaused && document.visibilityState === 'visible') {
      void wakeLockRef.current.acquire().then((locked) => setWakeLockActive(locked));
    }
  }, [restoredSession]);

  useEffect(() => {
    targetKmRef.current = targetKm;
  }, [targetKm]);

  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    voiceAlertsEnabledRef.current = voiceAlertsEnabled;
  }, [voiceAlertsEnabled]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  // Listen to optional Google Auth state and auto-sync runs & profile when signed in
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      userRef.current = nextUser;
      setAuthReady(true);

      if (!nextUser) {
        lastAutoRestoredUidRef.current = null;
        return;
      }

      if (lastAutoRestoredUidRef.current === nextUser.uid) {
        return;
      }
      lastAutoRestoredUidRef.current = nextUser.uid;
      setIsSyncing(true);
      setAuthError(null);
      try {
        const localCurrent = loadRunHistory();
        const localAds = loadRewardedAdClaims();
        const { mergedRuns } = await restoreRunsFromCloud(
          nextUser.uid,
          localCurrent
        );
        const mergedAdClaims = await restoreAdClaimsFromCloud(
          nextUser.uid,
          localAds
        );
        setRuns(mergedRuns);
        await backupRunsToCloud(nextUser.uid, mergedRuns);
        await backupMissingAdClaimsToCloud(nextUser.uid, mergedAdClaims);
        const { state: nextGamification } = reconcileGamificationFromRuns(
          mergedRuns,
          new Date(),
          mergedAdClaims
        );
        setGamification(nextGamification);
        await syncGamificationToCloud(
          nextUser.uid,
          nextUser.displayName,
          nextGamification
        );

        const cloudProfile = await fetchCloudProfile(nextUser.uid);
        if (cloudProfile) {
          const savedProfile = saveRunnerProfile(cloudProfile);
          setProfile(savedProfile);
        } else {
          await syncProfileToCloud(nextUser.uid, profileRef.current);
        }
      } catch {
        setAuthError('Could not complete automatic cloud sync. Local data remains safe.');
      } finally {
        setIsSyncing(false);
      }
    });

    return unsubscribe;
  }, []);

  const persistCurrentRunSnapshot = useCallback(() => {
    if (screenRef.current !== 'live') return;
    saveActiveRunSession({
      version: 1,
      savedAtMs: Date.now(),
      runStartIso: runStartIsoRef.current,
      targetKm: targetKmRef.current,
      isPaused: isPausedRef.current,
      accumulatedActiveMs: accumulatedActiveMsRef.current,
      activeSegmentStartMs: activeSegmentStartMsRef.current,
      lastRecordedKm: lastRecordedKmRef.current,
      lastSplitElapsedSec: lastSplitElapsedSecRef.current,
      splits: splitsRef.current,
      lastRecordedHalfKm: lastRecordedHalfKmRef.current,
      lastHalfKmSplitElapsedSec: lastHalfKmSplitElapsedSecRef.current,
      splits500m: splits500mRef.current,
      processor: processorRef.current.exportSnapshot(),
    });
  }, []);

  const getCurrentElapsedSec = useCallback((): number => {
    let totalMs = accumulatedActiveMsRef.current;
    if (activeSegmentStartMsRef.current !== null && !isPausedRef.current) {
      totalMs += Math.max(0, Date.now() - activeSegmentStartMsRef.current);
    }
    return Math.max(0, totalMs / 1000);
  }, []);

  const showSplitNotification = useCallback((split: SplitRecord) => {
    playSplitBeep();
    triggerSplitVibration();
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
      lastGpsEventMsRef.current = Date.now();
      const quality = classifySignalQuality(reading.accuracy);
      setSignalQuality(quality);
      setAccuracyMeters(reading.accuracy);
      setGpsError(null);
      setCurrentPosition({
        lat: reading.lat,
        lng: reading.lng,
        accuracy: reading.accuracy,
        timestamp: reading.timestamp,
      });

      if (screenRef.current !== 'live' || isPausedRef.current) {
        return;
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
        const updatedRoute = processorRef.current
          .getRoute()
          .map((pt) => [pt.lat, pt.lng] as [number, number]);
        setRoute(updatedRoute);

        const newDistMeters = result.totalDistanceMeters;
        const nowElapsedSec = getCurrentElapsedSec();
        setElapsedSec(nowElapsedSec);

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
          }
          setSplits500m(splits500mRef.current);
        }

        // Check for completed 1.00 km splits + voice / chime / vibration alerts
        const completedKm = Math.floor(newDistMeters / 1000);
        if (completedKm > lastRecordedKmRef.current) {
          const avgPaceNow =
            newDistMeters >= 20 && nowElapsedSec > 0
              ? nowElapsedSec / (newDistMeters / 1000)
              : null;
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
          if (latestCompletedSplit) {
            showSplitNotification(latestCompletedSplit);

            if (voiceAlertsEnabledRef.current) {
              announceKmSplit({
                kmIndex: latestCompletedSplit.kmIndex,
                cumulativeDurationSec: latestCompletedSplit.cumulativeDurationSec,
                splitPaceSecPerKm: latestCompletedSplit.splitDurationSec,
                avgPaceSecPerKm: avgPaceNow,
              });
            }
          }
        }

        lastReadingDistanceMetersRef.current = newDistMeters;
        lastReadingElapsedSecRef.current = nowElapsedSec;
        persistCurrentRunSnapshot();
      }
    },
    [getCurrentElapsedSec, persistCurrentRunSnapshot, showSplitNotification]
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

    // If watchPosition stalled for > 5 seconds while backgrounded, restart it cleanly
    if (now - lastGpsEventMsRef.current > 5000) {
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

  // Wall-clock elapsed timer + periodic active session backup while live
  useEffect(() => {
    if (screen !== 'live') return;
    const timer = window.setInterval(() => {
      setElapsedSec(getCurrentElapsedSec());
    }, 250);
    const snapshotTimer = window.setInterval(() => {
      persistCurrentRunSnapshot();
    }, 5000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(snapshotTimer);
    };
  }, [screen, getCurrentElapsedSec, persistCurrentRunSnapshot]);

  // Background & screen-off lifecycle: snapshot, graceful Wake Lock release, and foreground GPS/time resync
  useEffect(() => {
    const handleForegroundRestore = () => {
      if (screenRef.current === 'live') {
        setElapsedSec(getCurrentElapsedSec());
        if (!isPausedRef.current) {
          void wakeLockRef.current.acquire().then((active) => {
            setWakeLockActive(active);
          });
        }
      }
      refreshGpsOnForeground();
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
    window.addEventListener('pagehide', handleBackgroundPause);
    window.addEventListener('pageshow', handleForegroundRestore);
    window.addEventListener('focus', handleForegroundRestore);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handleBackgroundPause);
      window.removeEventListener('pageshow', handleForegroundRestore);
      window.removeEventListener('focus', handleForegroundRestore);
    };
  }, [getCurrentElapsedSec, persistCurrentRunSnapshot, refreshGpsOnForeground]);

  const startRunActive = useCallback(async () => {
    unlockAudio();
    unlockSpeech();
    processorRef.current.reset();
    runStartIsoRef.current = new Date().toISOString();
    accumulatedActiveMsRef.current = 0;
    activeSegmentStartMsRef.current = Date.now();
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

    setDistanceMeters(0);
    setElapsedSec(0);
    setRoute([]);
    setSplits([]);
    setSplits500m([]);
    setActiveSplitBanner(null);

    // Seed origin if live GPS already locked using reading's own timestamp
    if (currentPosition && currentPosition.accuracy <= 15) {
      const seedRes = processorRef.current.processReading(
        currentPosition.lat,
        currentPosition.lng,
        currentPosition.accuracy,
        currentPosition.timestamp
      );
      if (seedRes.accepted) {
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
      // Resuming
      activeSegmentStartMsRef.current = Date.now();
      processorRef.current.resetAnchorOnResume();
      lastReadingDistanceMetersRef.current = processorRef.current.getDistanceMeters();
      lastReadingElapsedSecRef.current = getCurrentElapsedSec();
      setIsPaused(false);
      isPausedRef.current = false;
      persistCurrentRunSnapshot();
      refreshGpsOnForeground();
      void wakeLockRef.current.acquire().then((locked) => {
        setWakeLockActive(locked);
      });
    } else {
      // Pausing
      if (activeSegmentStartMsRef.current !== null) {
        accumulatedActiveMsRef.current +=
          Date.now() - activeSegmentStartMsRef.current;
        activeSegmentStartMsRef.current = null;
      }
      setElapsedSec(getCurrentElapsedSec());
      setIsPaused(true);
      isPausedRef.current = true;
      persistCurrentRunSnapshot();
      void wakeLockRef.current.release();
      setWakeLockActive(false);
    }
  }, [getCurrentElapsedSec, persistCurrentRunSnapshot, refreshGpsOnForeground]);

  const handleFinishRun = useCallback(async () => {
    if (activeSegmentStartMsRef.current !== null && !isPausedRef.current) {
      accumulatedActiveMsRef.current +=
        Date.now() - activeSegmentStartMsRef.current;
      activeSegmentStartMsRef.current = null;
    }

    clearActiveRunSession();
    await wakeLockRef.current.release();
    cancelSpeech();
    setWakeLockActive(false);

    const finalDurationSec = Math.max(
      1,
      Math.round(accumulatedActiveMsRef.current / 1000)
    );
    const finalDistanceKm = processorRef.current.getDistanceMeters() / 1000;
    const finalRoute = processorRef.current
      .getRoute()
      .map((pt) => [pt.lat, pt.lng] as [number, number]);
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

    const avgPaceSecPerKm =
      finalDistanceKm >= 0.02 ? finalDurationSec / finalDistanceKm : null;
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

    const baseRecord: RunRecord = {
      id: runId,
      title: buildDefaultRunTitle(targetKm),
      dateIso,
      targetKm,
      distanceKm: roundedDistanceKm,
      verifiedDistanceKm: roundedDistanceKm,
      integritySeal,
      durationSec: finalDurationSec,
      avgPaceSecPerKm,
      bestSplitPaceSecPerKm,
      calories,
      splits: finalSplits,
      splits500m: finalSplits500m,
      route: finalRoute,
      filterStats: finalStats,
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

    // Auto-backup newly completed run & verified points/rank when signed in
    const activeUser = userRef.current;
    if (activeUser) {
      void Promise.all([
        syncSingleRunToCloud(activeUser.uid, record),
        syncGamificationToCloud(
          activeUser.uid,
          activeUser.displayName,
          nextGamification
        ),
      ]).catch(() => {
        setAuthError('Run saved locally. Cloud backup will retry when online.');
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
    const updated = updateRunTitle(id, title);
    setRuns(updated);
    if (selectedRun && selectedRun.id === id) {
      setSelectedRun({ ...selectedRun, title });
    }
    if (userRef.current) {
      void updateCloudRunTitle(userRef.current.uid, id, title).catch(() => {
        // Non-blocking background sync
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

    const updated = updateRunMetrics(id, {
      distanceKm: cleanDistanceKm,
      avgPaceSecPerKm: nextAvgPace,
      calories: nextCalories,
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
      });
    }

    if (userRef.current) {
      void updateCloudRunMetrics(userRef.current.uid, id, {
        distanceKm: cleanDistanceKm,
        avgPaceSecPerKm: nextAvgPace,
        calories: nextCalories,
      }).catch(() => {
        // Non-blocking background sync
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
      void Promise.all([
        deleteCloudRun(activeUser.uid, id),
        syncGamificationToCloud(
          activeUser.uid,
          activeUser.displayName,
          nextGamification
        ),
      ]).catch(() => {
        // Non-blocking background sync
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

  const handleSaveProfile = (nextProfile: RunnerProfile) => {
    const saved = saveRunnerProfile(nextProfile);
    setProfile(saved);
    if (userRef.current) {
      void syncProfileToCloud(userRef.current.uid, saved).catch(() => {
        // Non-blocking background sync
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
          syncSingleAdClaimToCloud(activeUser.uid, claim),
          syncGamificationToCloud(
            activeUser.uid,
            activeUser.displayName,
            nextGamification
          ),
        ]).catch(() => {
          // Non-blocking background sync; local claim remains intact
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
      await signInWithGoogle();
    } catch (err) {
      const msg =
        err instanceof Error && err.message.includes('popup-closed-by-user')
          ? 'Sign-in was cancelled before completing.'
          : 'Unable to sign in with Google right now. You can keep using ExactRun in Guest mode.';
      setAuthError(msg);
      setIsSyncing(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    try {
      await signOutAccount();
    } catch {
      setAuthError('Could not sign out cleanly. Please try again.');
    }
  };

  const aggregateStats = useMemo(() => computeAggregateStats(runs), [runs]);
  const avgPaceLive =
    distanceMeters >= 20 && elapsedSec > 0
      ? elapsedSec / (distanceMeters / 1000)
      : null;

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F8FAFC] text-slate-900 dark:bg-[#0B111E] dark:text-slate-100">
      {showIntro && (
        <IntroWalkthrough theme={theme} onDismiss={handleDismissIntro} />
      )}

      {showScreenNotice && screen !== 'live' && (
        <ScreenAwakeNoticeModal onDismiss={() => setShowScreenNotice(false)} />
      )}

      {countdownSession && (
        <CountdownOverlay
          startTimestamp={countdownSession.startTimestamp}
          initialDurationMs={countdownSession.durationMs}
          targetKm={targetKm}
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
        onDismiss={() => setActiveSplitBanner(null)}
      />

      {/* Clean Top Bar: Wordmark + 4 primary sections (Track / History / Ranks / Profile) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B111E]/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3.5 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
          <button
            type="button"
            onClick={() => {
              if (screen !== 'live') setScreen('calibration');
            }}
            aria-label="ExactRun Home"
            className="flex items-center rounded-lg py-0.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <BrandLogo theme={theme} size="md" />
          </button>

          {screen !== 'live' ? (
            <nav
              aria-label="Primary"
              className="flex items-center gap-3 text-xs font-semibold sm:gap-7 sm:text-sm"
            >
              <button
                type="button"
                onClick={() => setScreen('calibration')}
                className={`min-h-[40px] transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'calibration'
                    ? 'text-emerald-700 underline decoration-emerald-600 underline-offset-8 dark:text-emerald-400 dark:decoration-emerald-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Track
              </button>
              <button
                type="button"
                onClick={() => setScreen('history')}
                className={`min-h-[40px] transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'history' || screen === 'summary'
                    ? 'text-emerald-700 underline decoration-emerald-600 underline-offset-8 dark:text-emerald-400 dark:decoration-emerald-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                History
              </button>
              <button
                type="button"
                onClick={() => setScreen('ranks')}
                className={`min-h-[40px] transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'ranks'
                    ? 'text-emerald-700 underline decoration-emerald-600 underline-offset-8 dark:text-emerald-400 dark:decoration-emerald-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Ranks
              </button>
              <button
                type="button"
                onClick={() => setScreen('profile')}
                className={`min-h-[40px] transition-colors whitespace-nowrap shrink-0 ${
                  screen === 'profile'
                    ? 'text-emerald-700 underline decoration-emerald-600 underline-offset-8 dark:text-emerald-400 dark:decoration-emerald-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Profile
              </button>
            </nav>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-emerald-700 whitespace-nowrap sm:text-sm dark:text-emerald-400">
                Live Session
              </span>
              <button
                type="button"
                onClick={handleTogglePause}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-200 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                {isPaused ? 'Resume' : 'Pause'}
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {screen !== 'live' && availableUpdate && (
          <UpdateBanner
            updateInfo={availableUpdate}
            isUpdating={isApplyingUpdate}
            onUpdateNow={handleUpdateNow}
          />
        )}
        {screen !== 'live' && <PWAInstallPrompt />}
        {screen === 'calibration' && (
          <CalibrationScreen
            signalQuality={signalQuality}
            accuracyMeters={accuracyMeters}
            currentPosition={currentPosition}
            targetKm={targetKm}
            onSelectTargetKm={setTargetKm}
            countdownSec={countdownSec}
            onSelectCountdownSec={handleSelectCountdownSec}
            voiceAlertsEnabled={voiceAlertsEnabled}
            onToggleVoiceAlerts={handleToggleVoiceAlerts}
            onStartRun={handleRequestStartRun}
            onRetryGps={requestInitialOrRetryGps}
            gpsError={gpsError}
          />
        )}

        {screen === 'live' && (
          <LiveRunScreen
            distanceMeters={distanceMeters}
            elapsedSec={elapsedSec}
            avgPaceSecPerKm={avgPaceLive}
            targetKm={targetKm}
            signalQuality={signalQuality}
            accuracyMeters={accuracyMeters}
            wakeLockActive={wakeLockActive}
            voiceAlertsEnabled={voiceAlertsEnabled}
            isPaused={isPaused}
            route={route}
            currentPosition={currentPosition}
            splits={splits}
            splits500m={splits500m}
            onToggleVoiceAlerts={handleToggleVoiceAlerts}
            onTogglePause={handleTogglePause}
            onFinishRun={() => void handleFinishRun()}
          />
        )}

        {screen === 'summary' && selectedRun && (
          <RunSummaryScreen
            run={selectedRun}
            profile={profile}
            theme={theme}
            onUpdateTitle={handleUpdateTitle}
            onUpdateDistance={handleUpdateDistance}
            onDeleteRun={handleDeleteRun}
            onViewHistory={() => setScreen('history')}
          />
        )}

        {screen === 'history' && (
          <HistoryScreen
            runs={runs}
            stats={aggregateStats}
            profile={profile}
            authReady={authReady}
            user={user}
            isSyncing={isSyncing}
            authError={authError}
            onSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
            onSelectRun={(run) => {
              setSelectedRun(run);
              setScreen('summary');
            }}
            onDeleteRun={handleDeleteRun}
            onGoToTrack={() => setScreen('calibration')}
          />
        )}

        {screen === 'ranks' && (
          <RanksScreen
            gamification={gamification}
            user={user}
            onGoToTrack={() => setScreen('calibration')}
          />
        )}

        {screen === 'profile' && (
          <ProfileScreen
            profile={profile}
            onSaveProfile={handleSaveProfile}
            gamification={gamification}
            onRewardedAdClaimed={handleRewardedAdClaimed}
            theme={theme}
            onChangeTheme={handleChangeTheme}
            authReady={authReady}
            user={user}
            isSyncing={isSyncing}
            authError={authError}
            onSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
            onOpenDemo={() => setShowIntro(true)}
          />
        )}
      </main>
    </div>
  );
}
