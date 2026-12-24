import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  ensureAuthPersistence,
  FirestoreDiagnosticError,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  AdClaimMode,
  GamificationState,
  LeaderboardEntry,
  RankTier,
  RewardedAdClaimRecord,
  RunnerProfile,
  RunRecord,
  SplitRecord,
  WeeklySchedule,
} from '../types/run';
import type { CoachPlanSession, CoachTrainingPlan } from '../types/coach';
import {
  filterRunsByDeletedTombstones,
  loadDeletedRunTombstones,
  loadPendingSyncOps,
  replaceRunHistory,
  type DeletedRunTombstoneMap,
} from './storage';
import {
  normalizeRankTier,
  replaceRewardedAdClaims,
  REWARDED_AD_POINTS,
} from './gamification';
import { sanitizeWeeklySchedule } from './weeklySchedule';
import {
  filterPlansByTombstones,
  type PlanTombstoneMap,
  sanitizePlanTombstones,
} from './unifiedSchedule';
import firebaseConfig from '../../firebase-applet-config.json';

interface CloudRoutePoint {
  lat: number;
  lng: number;
}

interface CloudRunDocument {
  id: string;
  ownerId: string;
  title: string;
  dateIso: string;
  targetKm: number | null;
  distanceKm: number;
  verifiedDistanceKm?: number;
  pointsAwarded?: number;
  integritySeal?: string;
  durationSec: number;
  avgPaceSecPerKm: number | null;
  bestSplitPaceSecPerKm: number | null;
  calories?: number;
  splits: SplitRecord[];
  splits500m?: SplitRecord[];
  route: CloudRoutePoint[];
  filterStats: RunRecord['filterStats'];
}

const AUTH_SESSION_HINT_KEY = 'exactrun_auth_hint_v1';
const AUTH_REDIRECT_PENDING_KEY = 'exactrun_auth_redirect_pending';

export type GoogleSignInOutcome =
  | { status: 'signed-in'; user: User }
  | { status: 'redirecting' }
  | { status: 'cancelled' };

export class GoogleSignInError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'GoogleSignInError';
    this.code = code;
  }
}

export function saveAuthSessionHint(uid: string): void {
  try {
    localStorage.setItem(AUTH_SESSION_HINT_KEY, uid);
  } catch {
    // Ignore storage errors
  }
}

export function clearAuthSessionHint(): void {
  try {
    localStorage.removeItem(AUTH_SESSION_HINT_KEY);
  } catch {
    // Ignore storage errors
  }
}

function setPendingAuthRedirect(): void {
  try {
    sessionStorage.setItem(AUTH_REDIRECT_PENDING_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

function clearPendingAuthRedirect(): boolean {
  try {
    const hadPending = Boolean(sessionStorage.getItem(AUTH_REDIRECT_PENDING_KEY));
    sessionStorage.removeItem(AUTH_REDIRECT_PENDING_KEY);
    return hadPending;
  } catch {
    return false;
  }
}

export type SyncErrorKind =
  | 'transient_network'
  | 'quota'
  | 'auth_missing'
  | 'permission_denied'
  | 'validation'
  | 'conflict'
  | 'unknown';

export interface ClassifiedSyncError {
  kind: SyncErrorKind;
  code: string;
  operationType?: string | null;
  isRetryable: boolean;
  summary: string;
  detail: string;
  path?: string | null;
}

/**
 * Strip any repeated leading error-code prefixes (e.g. "permission-denied: permission-denied: ...")
 * so UI banners never display duplicated codes from newly thrown or previously persisted errors.
 */
export function normalizeSyncErrorSummary(code: string, raw: string | null | undefined): string {
  const safeCode = (code || '').trim().toLowerCase();
  let text = (raw || '').trim();
  if (!text) return 'Sync failed';

  const escaped = safeCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const codePattern = escaped
    ? new RegExp(`^(?:${escaped}|permission-denied)\\s*:\\s*`, 'i')
    : /^permission-denied\s*:\s*/i;

  for (let i = 0; i < 4 && codePattern.test(text); i += 1) {
    text = text.replace(codePattern, '').trim();
  }
  return text || 'Sync failed';
}

export class CloudSyncValidationError extends Error {
  code = 'invalid-argument';
  path: string | null;

  constructor(message: string, path: string | null = null) {
    super(message);
    this.name = 'CloudSyncValidationError';
    this.path = path;
  }
}

function getFirebaseErrorCode(err: unknown): string {
  if (err instanceof FirestoreDiagnosticError && err.code) {
    return err.code.toLowerCase();
  }
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return code.toLowerCase();
    }
  }
  const message = err instanceof Error ? err.message : String(err ?? '');
  try {
    const parsed = JSON.parse(message) as { code?: unknown; error?: unknown };
    if (typeof parsed.code === 'string' && parsed.code.length > 0) {
      return parsed.code.toLowerCase();
    }
    if (typeof parsed.error === 'string') {
      const inner = parsed.error.match(/\((?:auth|firestore)\/[a-z0-9-]+\)/i);
      if (inner) return inner[0].slice(1, -1).toLowerCase();
    }
  } catch {
    // Not JSON
  }
  const match = message.match(/(?:auth|firestore)\/[a-z0-9-]+/i);
  if (match) return match[0].toLowerCase();
  const lower = message.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'permission-denied';
  }
  if (lower.includes('unauthenticated')) return 'unauthenticated';
  if (lower.includes('invalid-argument') || lower.includes('unsupported field value')) {
    return 'invalid-argument';
  }
  if (lower.includes('already-exists')) return 'already-exists';
  if (lower.includes('resource-exhausted') || lower.includes('quota exceeded')) {
    return 'resource-exhausted';
  }
  if (lower.includes('deadline-exceeded')) return 'deadline-exceeded';
  if (lower.includes('unavailable') || lower.includes('client is offline')) return 'unavailable';
  return '';
}

export function classifySyncError(err: unknown): ClassifiedSyncError {
  const code = getFirebaseErrorCode(err);
  const path =
    err instanceof FirestoreDiagnosticError
      ? err.path
      : err instanceof CloudSyncValidationError
      ? err.path
      : null;

  let rawMessage =
    err instanceof FirestoreDiagnosticError
      ? err.rawMessage
      : err instanceof Error
      ? err.message
      : String(err ?? 'Unknown sync error');

  const operationType =
    err instanceof FirestoreDiagnosticError ? err.operationType : null;
  const opTag = operationType ? `[${operationType.toUpperCase()}] ` : '';

  let authUserId: string | null | undefined;
  if (err instanceof FirestoreDiagnosticError) {
    authUserId = err.info.authInfo.userId;
  } else {
    try {
      const parsed = JSON.parse(rawMessage) as {
        error?: string;
        authInfo?: { userId?: string | null };
      };
      if (typeof parsed.error === 'string') rawMessage = parsed.error;
      authUserId = parsed.authInfo?.userId;
    } catch {
      // Plain error string
    }
  }

  const lower = rawMessage.toLowerCase();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (err instanceof CloudSyncValidationError || code === 'invalid-argument' || lower.includes('unsupported field value')) {
    return {
      kind: 'validation',
      code: code || 'invalid-argument',
      operationType,
      isRetryable: false,
      summary: `${opTag}Invalid run record format`,
      detail: `${code || 'invalid-argument'}: ${opTag}${rawMessage}${path ? ` (${path})` : ''}`,
      path,
    };
  }

  if (code === 'already-exists') {
    return {
      kind: 'conflict',
      code,
      operationType,
      isRetryable: false,
      summary: `${opTag}Run already exists in cloud`,
      detail: `${code}: ${opTag}${rawMessage}${path ? ` (${path})` : ''}`,
      path,
    };
  }

  if (code === 'unauthenticated' || code === 'auth/user-token-expired' || code === 'auth/invalid-user-token') {
    return {
      kind: 'auth_missing',
      code: code || 'unauthenticated',
      operationType,
      isRetryable: false,
      summary: `${opTag}Sign-in session expired`,
      detail: `${code || 'unauthenticated'}: ${opTag}${rawMessage}${path ? ` (${path})` : ''}`,
      path,
    };
  }

  if (code === 'permission-denied' || lower.includes('missing or insufficient permissions')) {
    const authNote = !authUserId
      ? 'No active signed-in user'
      : 'Firestore rules rejected this write/read';
    return {
      kind: 'permission_denied',
      code: code || 'permission-denied',
      operationType,
      isRetryable: false,
      summary: `${opTag}${authNote}${path ? ` (${path})` : ''}`,
      detail: `${code || 'permission-denied'}: ${opTag}${authNote}${path ? ` (${path})` : ''} — ${rawMessage}`,
      path,
    };
  }

  if (code === 'resource-exhausted' || lower.includes('quota exceeded')) {
    return {
      kind: 'quota',
      code: code || 'resource-exhausted',
      isRetryable: true,
      summary: 'Cloud quota reached temporarily',
      detail: `${code || 'resource-exhausted'}: ${rawMessage}${path ? ` (${path})` : ''}`,
      path,
    };
  }

  if (
    offline ||
    code === 'auth/network-request-failed' ||
    code === 'auth/internal-error' ||
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    lower.includes('network-request-failed') ||
    lower.includes('client is offline') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('timeout')
  ) {
    return {
      kind: 'transient_network',
      code: offline ? 'offline' : code || 'unavailable',
      isRetryable: true,
      summary: offline ? 'Offline' : 'Network/service temporarily unavailable',
      detail: `${offline ? 'offline' : code || 'unavailable'}: ${rawMessage}${path ? ` (${path})` : ''}`,
      path,
    };
  }

  return {
    kind: 'unknown',
    code: code || 'unknown',
    isRetryable: false,
    summary: rawMessage.slice(0, 120) || 'Unexpected sync error',
    detail: `${code || 'unknown'}: ${rawMessage}${path ? ` (${path})` : ''}`,
    path,
  };
}

export function isTransientAuthOrNetworkError(err: unknown): boolean {
  return classifySyncError(err).isRetryable;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function retryTransient<T>(
  fn: () => Promise<T>,
  retries = 2,
  delayMs = 900
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (!online || attempt >= retries || !isTransientAuthOrNetworkError(err)) {
        throw err;
      }
      attempt += 1;
      await sleep(delayMs * attempt);
    }
  }
}

/**
 * Run a Firestore sync operation; if it fails with permission-denied or
 * unauthenticated, force-refresh the user's Firebase ID token once and retry.
 */
export async function runWithFreshTokenRetry<T>(
  activeUser: User,
  fn: () => Promise<T>,
  options?: { alreadyRefreshed?: boolean }
): Promise<T> {
  let refreshed = Boolean(options?.alreadyRefreshed);
  try {
    return await retryTransient(fn);
  } catch (err) {
    const classified = classifySyncError(err);
    if (
      !refreshed &&
      (classified.kind === 'permission_denied' || classified.kind === 'auth_missing')
    ) {
      refreshed = true;
      try {
        await activeUser.getIdToken(true);
      } catch (tokenErr) {
        console.warn('[ExactRun Sync] Forced token refresh failed:', classifySyncError(tokenErr).detail);
        throw err;
      }
      return await fn();
    }
    throw err;
  }
}

function isTopLevelWindow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const navStandalone =
    'standalone' in window.navigator &&
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  const displayStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return navStandalone || displayStandalone;
}

export async function resolveStartupAuthState(): Promise<{
  user: User | null;
  redirectErrorCode: string | null;
}> {
  await auth.authStateReady();

  const hadPendingRedirect = clearPendingAuthRedirect();
  let redirectErrorCode: string | null = null;

  try {
    const timeoutMs = hadPendingRedirect ? 10000 : 3500;
    const redirectResult = await Promise.race([
      getRedirectResult(auth),
      new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);

    if (redirectResult?.user) {
      saveAuthSessionHint(redirectResult.user.uid);
      return { user: redirectResult.user, redirectErrorCode: null };
    }
  } catch (err) {
    const code = getFirebaseErrorCode(err);
    if (
      hadPendingRedirect &&
      code &&
      code !== 'auth/popup-closed-by-user' &&
      code !== 'auth/cancelled-popup-request'
    ) {
      redirectErrorCode = code;
    }
  }

  if (auth.currentUser) {
    saveAuthSessionHint(auth.currentUser.uid);
  }

  return {
    user: auth.currentUser,
    redirectErrorCode,
  };
}

export async function signInWithGoogle(): Promise<GoogleSignInOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new GoogleSignInError(
      'auth/network-request-failed',
      'You appear to be offline. Local runs remain safe on this device and you can sign in once connected.'
    );
  }

  await ensureAuthPersistence();

  const attemptPopup = async (): Promise<User> => {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  };

  const getSignedInUser = (): User | null => auth.currentUser;

  try {
    const user = await attemptPopup();
    saveAuthSessionHint(user.uid);
    return { status: 'signed-in', user };
  } catch (firstErr) {
    const firstFallbackUser = getSignedInUser();
    if (firstFallbackUser) {
      saveAuthSessionHint(firstFallbackUser.uid);
      return { status: 'signed-in', user: firstFallbackUser };
    }

    const code = getFirebaseErrorCode(firstErr);

    // Cancelled by user (check currentUser first above in case auth completed before close)
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return { status: 'cancelled' };
    }

    // Transient network or internal glitch: brief recovery pause + retry popup once
    if (
      (code === 'auth/network-request-failed' || code === 'auth/internal-error') &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      await sleep(750);
      try {
        const retriedUser = await attemptPopup();
        saveAuthSessionHint(retriedUser.uid);
        return { status: 'signed-in', user: retriedUser };
      } catch (retryErr) {
        const retryFallbackUser = getSignedInUser();
        if (retryFallbackUser) {
          saveAuthSessionHint(retryFallbackUser.uid);
          return { status: 'signed-in', user: retryFallbackUser };
        }
        const retryCode = getFirebaseErrorCode(retryErr);
        if (
          retryCode === 'auth/popup-closed-by-user' ||
          retryCode === 'auth/cancelled-popup-request'
        ) {
          return { status: 'cancelled' };
        }
        if (
          retryCode === 'auth/internal-error' &&
          isTopLevelWindow()
        ) {
          setPendingAuthRedirect();
          await signInWithRedirect(auth, googleProvider);
          return { status: 'redirecting' };
        }
        throw new GoogleSignInError(
          retryCode || 'auth/network-request-failed',
          'Connection was interrupted while contacting Google. Local runs are safe — please try again.'
        );
      }
    }

    // Popup blocked or unsupported in standalone PWAs / mobile browsers -> automatic redirect fallback
    const popupFallbackEligible =
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported' ||
      (isStandalonePwa() && code === 'auth/internal-error');

    if (popupFallbackEligible) {
      if (isTopLevelWindow()) {
        setPendingAuthRedirect();
        await signInWithRedirect(auth, googleProvider);
        return { status: 'redirecting' };
      }
      throw new GoogleSignInError(
        'auth/popup-blocked',
        'Pop-up sign-in was blocked by this browser view. Allow pop-ups for ExactRun and tap Sign In again.'
      );
    }

    if (code === 'auth/unauthorized-domain') {
      throw new GoogleSignInError(
        code,
        'Google Sign-In is not yet authorized for this web domain. Local data remains safe.'
      );
    }

    throw new GoogleSignInError(
      code || 'auth/unknown',
      'Could not complete Google Sign-In. Local runs are safe — please try again.'
    );
  }
}

export async function signOutAccount(): Promise<void> {
  clearAuthSessionHint();
  clearPendingAuthRedirect();
  await signOut(auth);
}

function sanitizeId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned.length > 0 ? cleaned : `run_${Date.now()}`;
}

function downsampleRoute(route: Array<[number, number]>, maxPoints = 4500): CloudRoutePoint[] {
  const valid = route.filter(
    (pt): pt is [number, number] =>
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === 'number' &&
      typeof pt[1] === 'number' &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1]) &&
      Math.abs(pt[0]) <= 90 &&
      Math.abs(pt[1]) <= 180
  );
  if (valid.length <= maxPoints) {
    return valid.map(([lat, lng]) => ({ lat, lng }));
  }
  const result: CloudRoutePoint[] = [];
  const step = (valid.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints - 1; i++) {
    const idx = Math.round(i * step);
    result.push({ lat: valid[idx][0], lng: valid[idx][1] });
  }
  const last = valid[valid.length - 1];
  result.push({ lat: last[0], lng: last[1] });
  return result;
}

function sanitizeSplitsForCloud(raw: unknown, maxCount: number): SplitRecord[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: SplitRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<SplitRecord>;
    if (
      typeof s.kmIndex !== 'number' ||
      !Number.isFinite(s.kmIndex) ||
      typeof s.splitDurationSec !== 'number' ||
      !Number.isFinite(s.splitDurationSec) ||
      typeof s.paceSecPerKm !== 'number' ||
      !Number.isFinite(s.paceSecPerKm)
    ) {
      continue;
    }
    const entry: SplitRecord = {
      kmIndex: s.kmIndex,
      splitDurationSec: Math.max(0, s.splitDurationSec),
      cumulativeDurationSec:
        typeof s.cumulativeDurationSec === 'number' && Number.isFinite(s.cumulativeDurationSec)
          ? Math.max(0, s.cumulativeDurationSec)
          : Math.max(0, s.splitDurationSec),
      paceSecPerKm: Math.max(0, s.paceSecPerKm),
    };
    if (typeof s.isPartial === 'boolean') {
      entry.isPartial = s.isPartial;
    }
    if (typeof s.partialDistanceKm === 'number' && Number.isFinite(s.partialDistanceKm)) {
      entry.partialDistanceKm = Math.max(0, s.partialDistanceKm);
    }
    cleaned.push(entry);
    if (cleaned.length >= maxCount) break;
  }
  return cleaned;
}

export function sanitizeRunForCloud(run: RunRecord, uid: string): CloudRunDocument {
  const safeId = sanitizeId(run.id);
  const safeTitle = (run.title || 'ExactRun Session').trim().slice(0, 80) || 'ExactRun Session';
  const safeDateIso =
    typeof run.dateIso === 'string' && run.dateIso.length >= 10
      ? run.dateIso.slice(0, 40)
      : new Date().toISOString();

  const finiteOrNull = (val: unknown, max: number): number | null =>
    typeof val === 'number' && Number.isFinite(val) && val > 0 && val <= max ? val : null;

  const rawDist = Number(run.distanceKm);
  const safeDist = Number.isFinite(rawDist) ? Math.min(500, Math.max(0, rawDist)) : 0;
  const rawVerified =
    typeof run.verifiedDistanceKm === 'number' ? run.verifiedDistanceKm : rawDist;
  const safeVerified = Number.isFinite(rawVerified) ? Math.min(500, Math.max(0, rawVerified)) : 0;
  const rawPoints = Number(run.pointsAwarded ?? 0);
  const safePoints = Number.isFinite(rawPoints) ? Math.min(55, Math.max(0, Math.round(rawPoints))) : 0;
  const rawDuration = Number(run.durationSec);
  const safeDuration = Number.isFinite(rawDuration)
    ? Math.min(86400, Math.max(1, Math.round(rawDuration)))
    : 1;
  const rawCalories = Number(run.calories ?? 0);
  const safeCalories = Number.isFinite(rawCalories)
    ? Math.min(20000, Math.max(0, Math.round(rawCalories)))
    : 0;

  return {
    id: safeId,
    ownerId: uid,
    title: safeTitle,
    dateIso: safeDateIso,
    targetKm: finiteOrNull(run.targetKm, 500),
    distanceKm: safeDist,
    verifiedDistanceKm: safeVerified,
    pointsAwarded: safePoints,
    integritySeal:
      typeof run.integritySeal === 'string'
        ? run.integritySeal.slice(0, 16)
        : '',
    durationSec: safeDuration,
    avgPaceSecPerKm: finiteOrNull(run.avgPaceSecPerKm, 3600),
    bestSplitPaceSecPerKm: finiteOrNull(run.bestSplitPaceSecPerKm, 3600),
    calories: safeCalories,
    splits: sanitizeSplitsForCloud(run.splits, 200),
    splits500m: sanitizeSplitsForCloud(run.splits500m, 400),
    route: Array.isArray(run.route) ? downsampleRoute(run.route) : [],
    filterStats: {
      totalReadings: Math.max(0, Math.round(Number(run.filterStats?.totalReadings) || 0)),
      rejectedAccuracy: Math.max(0, Math.round(Number(run.filterStats?.rejectedAccuracy) || 0)),
      rejectedMicroJump: Math.max(0, Math.round(Number(run.filterStats?.rejectedMicroJump) || 0)),
      rejectedSpeedSpike: Math.max(0, Math.round(Number(run.filterStats?.rejectedSpeedSpike) || 0)),
      acceptedPoints: Math.max(0, Math.round(Number(run.filterStats?.acceptedPoints) || 0)),
    },
  };
}

export function validateCloudRunPayload(payload: CloudRunDocument): string | null {
  const idRegex = /^[a-zA-Z0-9_-]{1,128}$/;
  if (!idRegex.test(payload.id)) return `Invalid run ID: ${payload.id}`;
  if (!idRegex.test(payload.ownerId)) return `Invalid owner ID: ${payload.ownerId}`;
  if (!payload.title || payload.title.length > 80) return 'Run title must be 1-80 characters';
  if (payload.dateIso.length < 10 || payload.dateIso.length > 40) return 'Invalid run dateIso';
  if (!Number.isFinite(payload.distanceKm) || payload.distanceKm < 0 || payload.distanceKm > 500) {
    return `Invalid distanceKm: ${payload.distanceKm}`;
  }
  if (!Number.isFinite(payload.durationSec) || payload.durationSec < 1 || payload.durationSec > 86400) {
    return `Invalid durationSec: ${payload.durationSec}`;
  }
  if (payload.splits.length > 200) return 'Too many 1km splits (>200)';
  if (payload.splits500m && payload.splits500m.length > 400) return 'Too many 500m splits (>400)';
  if (payload.route.length > 5000) return 'Too many route points (>5000)';
  return null;
}

function mapCloudDocToRunRecord(data: CloudRunDocument): RunRecord {
  return {
    id: data.id,
    title: data.title,
    dateIso: data.dateIso,
    targetKm: data.targetKm ?? null,
    distanceKm: data.distanceKm,
    verifiedDistanceKm:
      typeof data.verifiedDistanceKm === 'number'
        ? data.verifiedDistanceKm
        : data.distanceKm,
    pointsAwarded:
      typeof data.pointsAwarded === 'number' ? data.pointsAwarded : undefined,
    integritySeal:
      typeof data.integritySeal === 'string' && data.integritySeal.length > 0
        ? data.integritySeal
        : undefined,
    durationSec: data.durationSec,
    avgPaceSecPerKm: data.avgPaceSecPerKm ?? null,
    bestSplitPaceSecPerKm: data.bestSplitPaceSecPerKm ?? null,
    calories: typeof data.calories === 'number' ? data.calories : undefined,
    splits: Array.isArray(data.splits) ? data.splits : [],
    splits500m: Array.isArray(data.splits500m) ? data.splits500m : undefined,
    route: Array.isArray(data.route)
      ? data.route.map((pt) => [pt.lat, pt.lng] as [number, number])
      : [],
    filterStats: data.filterStats ?? {
      totalReadings: 0,
      rejectedAccuracy: 0,
      rejectedMicroJump: 0,
      rejectedSpeedSpike: 0,
      acceptedPoints: 0,
    },
    syncStatus: 'synced',
  };
}

export interface MergeRunListsOptions {
  deletedRunTombstones?: DeletedRunTombstoneMap;
  pendingDeleteIds?: ReadonlySet<string>;
  pendingUpsertIds?: ReadonlySet<string>;
  /**
   * When true, cloudRuns represents the complete authoritative cloud run list
   * (below query limit), so local runs already marked 'synced' that are absent
   * from cloudRuns are treated as deleted on another device and dropped instead
   * of being resurrected and re-uploaded.
   */
  authoritativeCloud?: boolean;
}

export function mergeRunLists(
  localRuns: RunRecord[],
  cloudRuns: RunRecord[],
  options?: MergeRunListsOptions
): RunRecord[] {
  const tombstones = options?.deletedRunTombstones ?? {};
  const pendingDeleteIds = options?.pendingDeleteIds;
  const pendingUpsertIds = options?.pendingUpsertIds;
  const authoritativeCloud = options?.authoritativeCloud === true;

  const isDeleted = (runId: string): boolean =>
    Boolean((tombstones && runId in tombstones) || pendingDeleteIds?.has(runId));

  const visibleLocalRuns = filterRunsByDeletedTombstones(
    localRuns.filter((r) => r && r.id && !isDeleted(r.id)),
    tombstones
  );
  const visibleCloudRuns = filterRunsByDeletedTombstones(
    cloudRuns.filter((r) => r && r.id && !isDeleted(r.id)),
    tombstones
  );

  const localById = new Map<string, RunRecord>();
  for (const run of visibleLocalRuns) {
    localById.set(run.id, run);
  }

  const byId = new Map<string, RunRecord>();
  for (const cloudRun of visibleCloudRuns) {
    const local = localById.get(cloudRun.id);
    if (local) {
      byId.set(cloudRun.id, {
        ...cloudRun,
        ...(local.activityType !== undefined ? { activityType: local.activityType } : {}),
        movingDurationSec: local.movingDurationSec,
        totalElapsedSec: local.totalElapsedSec,
        routeElevations: local.routeElevations,
        updatedAtIso: local.updatedAtIso,
        runPointsAwarded: local.runPointsAwarded,
        streakBonusAwarded: local.streakBonusAwarded,
        syncStatus: local.syncStatus === 'pending' ? 'pending' : 'synced',
      });
    } else {
      byId.set(cloudRun.id, {
        ...cloudRun,
        syncStatus: 'synced',
      });
    }
  }
  for (const run of visibleLocalRuns) {
    if (!byId.has(run.id)) {
      const hasPendingUpsert = Boolean(pendingUpsertIds?.has(run.id));
      const isLocallyUnsynced = run.syncStatus === 'pending' || run.syncStatus === 'local';
      // If cloud returned the complete authoritative list and this run was previously
      // marked 'synced' with no pending upsert, it was deleted on another device.
      if (authoritativeCloud && !hasPendingUpsert && !isLocallyUnsynced) {
        continue;
      }
      byId.set(run.id, run);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
  );
}

const ensureUserMetaInFlight = new Map<string, Promise<void>>();

function assertAuthenticatedUser(uid: string, path: string | null = null): void {
  if (!uid) {
    throw new FirestoreDiagnosticError(
      Object.assign(new Error('No authenticated user UID available for cloud sync.'), {
        code: 'unauthenticated',
      }),
      OperationType.WRITE,
      path
    );
  }
  const current = auth.currentUser;
  if (!current) {
    throw new FirestoreDiagnosticError(
      Object.assign(new Error('Authentication session is not active.'), {
        code: 'unauthenticated',
      }),
      OperationType.WRITE,
      path ?? `users/${uid}`
    );
  }
  if (current.uid !== uid) {
    throw new FirestoreDiagnosticError(
      Object.assign(
        new Error('Authenticated user changed during sync; aborted to protect account isolation.'),
        { code: 'permission-denied' }
      ),
      OperationType.WRITE,
      path ?? `users/${uid}`
    );
  }
}

async function ensureUserMetaDoc(uid: string): Promise<void> {
  const userPath = `users/${uid}`;
  assertAuthenticatedUser(uid, userPath);

  const inFlight = ensureUserMetaInFlight.get(uid);
  if (inFlight) {
    return inFlight;
  }

  const task = (async () => {
    const userRef = doc(db, 'users', uid);
    let exists = false;
    try {
      const snap = await getDoc(userRef);
      exists = snap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }

    if (exists) {
      return;
    }

    try {
      await setDoc(userRef, {
        uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastSyncAt: serverTimestamp(),
      });
    } catch (createErr) {
      // If a concurrent tab/session created users/{uid} after our getDoc,
      // re-check existence instead of failing with permission-denied on createdAt.
      const code = getFirebaseErrorCode(createErr);
      if (code === 'permission-denied' || code === 'already-exists') {
        try {
          const retrySnap = await getDoc(userRef);
          if (retrySnap.exists()) {
            return;
          }
        } catch {
          // Fall through to report the original create error accurately.
        }
      }
      handleFirestoreError(createErr, OperationType.CREATE, userPath);
    }
  })().finally(() => {
    ensureUserMetaInFlight.delete(uid);
  });

  ensureUserMetaInFlight.set(uid, task);
  return task;
}

async function touchUserLastSync(uid: string): Promise<void> {
  if (auth.currentUser?.uid !== uid) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-fatal metadata update; never block or misattribute run syncs.
    console.warn('[ExactRun Sync] Could not update lastSyncAt metadata:', classifySyncError(err).detail);
  }
}

export async function fetchCloudRuns(uid: string): Promise<RunRecord[]> {
  const runsPath = `users/${uid}/runs`;
  assertAuthenticatedUser(uid, runsPath);
  try {
    const q = query(
      collection(db, 'users', uid, 'runs'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapCloudDocToRunRecord(d.data() as CloudRunDocument));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, runsPath);
  }
}

export async function backupRunsToCloud(
  uid: string,
  localRuns: RunRecord[]
): Promise<{
  uploadedCount: number;
  updatedCount: number;
  skippedCount: number;
  failed: Array<{ runId: string; error: ClassifiedSyncError }>;
  totalCloudCount: number;
}> {
  assertAuthenticatedUser(uid, `users/${uid}/runs`);
  await ensureUserMetaDoc(uid);
  const existingCloudRuns = await fetchCloudRuns(uid);
  const existingIds = new Set(existingCloudRuns.map((r) => sanitizeId(r.id)));
  const tombstones = loadDeletedRunTombstones(uid);
  const pendingDeleteIds = new Set(
    loadPendingSyncOps()
      .filter((op) => op.type === 'deleteRun')
      .map((op) => op.runId)
  );

  // Never re-upload a locally deleted/tombstoned run back into Firestore
  const eligibleLocalRuns = filterRunsByDeletedTombstones(
    localRuns.filter((r) => r && r.id && !pendingDeleteIds.has(r.id)),
    tombstones
  );
  const missingLocal = eligibleLocalRuns.filter((r) => !existingIds.has(sanitizeId(r.id)));

  if (missingLocal.length === 0) {
    await touchUserLastSync(uid);
    return {
      uploadedCount: 0,
      updatedCount: 0,
      skippedCount: localRuns.length,
      failed: [],
      totalCloudCount: existingCloudRuns.length,
    };
  }

  const chunkSize = 400;
  let uploadedCount = 0;
  let updatedCount = 0;
  let skippedCount = localRuns.length - missingLocal.length;
  const failed: Array<{ runId: string; error: ClassifiedSyncError }> = [];

  for (let i = 0; i < missingLocal.length; i += chunkSize) {
    assertAuthenticatedUser(uid, `users/${uid}/runs`);
    const chunk = missingLocal.slice(i, i + chunkSize);
    const validPairs: Array<{ run: RunRecord; payload: CloudRunDocument }> = [];

    for (const run of chunk) {
      const payload = sanitizeRunForCloud(run, uid);
      const validationIssue = validateCloudRunPayload(payload);
      if (validationIssue) {
        failed.push({
          runId: run.id,
          error: classifySyncError(
            new CloudSyncValidationError(validationIssue, `users/${uid}/runs/${payload.id}`)
          ),
        });
        continue;
      }
      validPairs.push({ run, payload });
    }

    if (validPairs.length === 0) continue;

    // Write ONLY run documents in this batch so a users/{uid} metadata issue
    // can never block or misattribute a users/{uid}/runs/{runId} write.
    const batch = writeBatch(db);
    for (const { payload } of validPairs) {
      const runRef = doc(db, 'users', uid, 'runs', payload.id);
      batch.set(runRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      uploadedCount += validPairs.length;
    } catch (batchErr) {
      const classified = classifySyncError(batchErr);
      console.warn('[ExactRun Sync] Batch backup failed, falling back to per-run upsert:', classified.detail);
      if (classified.isRetryable || classified.kind === 'auth_missing') {
        throw batchErr;
      }
      // Isolate bad/conflicting docs instead of trapping the entire batch
      for (const { run } of validPairs) {
        try {
          const outcome = await syncSingleRunToCloud(uid, run);
          if (outcome.status === 'created') uploadedCount += 1;
          else if (outcome.status === 'updated') updatedCount += 1;
          else skippedCount += 1;
        } catch (runErr) {
          failed.push({ runId: run.id, error: classifySyncError(runErr) });
        }
      }
    }
  }

  if (uploadedCount > 0 || updatedCount > 0) {
    await touchUserLastSync(uid);
  }

  return {
    uploadedCount,
    updatedCount,
    skippedCount,
    failed,
    totalCloudCount: existingCloudRuns.length + uploadedCount,
  };
}

const FETCH_CLOUD_RUNS_LIMIT = 200;

export async function restoreRunsFromCloud(
  uid: string,
  localRuns: RunRecord[]
): Promise<{
  mergedRuns: RunRecord[];
  restoredCount: number;
  tombstonedCloudRunIds: string[];
  removedRemoteDeletedCount: number;
}> {
  const cloudRuns = await fetchCloudRuns(uid);
  const tombstones = loadDeletedRunTombstones(uid);
  const queuedOps = loadPendingSyncOps();
  const pendingDeleteIds = new Set(
    queuedOps.filter((op) => op.type === 'deleteRun').map((op) => op.runId)
  );
  const pendingUpsertIds = new Set(
    queuedOps.filter((op) => op.type === 'upsertRun').map((op) => op.runId)
  );

  const tombstonedCloudRunIds = cloudRuns
    .filter((r) => r.id in tombstones || pendingDeleteIds.has(r.id))
    .map((r) => r.id);

  const mergedRuns = mergeRunLists(localRuns, cloudRuns, {
    deletedRunTombstones: tombstones,
    pendingDeleteIds,
    pendingUpsertIds,
    authoritativeCloud: cloudRuns.length < FETCH_CLOUD_RUNS_LIMIT,
  });

  const localIds = new Set(localRuns.map((r) => r.id));
  const mergedIds = new Set(mergedRuns.map((r) => r.id));
  const restoredCount = mergedRuns.filter((r) => !localIds.has(r.id)).length;
  const removedRemoteDeletedCount = localRuns.filter(
    (r) => !mergedIds.has(r.id) && !(r.id in tombstones) && !pendingDeleteIds.has(r.id)
  ).length;

  replaceRunHistory(mergedRuns, uid);
  return {
    mergedRuns,
    restoredCount,
    tombstonedCloudRunIds,
    removedRemoteDeletedCount,
  };
}

export async function syncSingleRunToCloud(
  uid: string,
  run: RunRecord
): Promise<{ status: 'created' | 'updated' | 'already_exists'; id: string }> {
  const payload = sanitizeRunForCloud(run, uid);
  const path = `users/${uid}/runs/${payload.id}`;
  assertAuthenticatedUser(uid, path);

  const validationIssue = validateCloudRunPayload(payload);
  if (validationIssue) {
    throw new CloudSyncValidationError(validationIssue, path);
  }

  // Ensure parent users/{uid} exists independently before touching runs/{runId},
  // so any parent doc failure reports path users/{uid} instead of blaming the run.
  await ensureUserMetaDoc(uid);

  const runRef = doc(db, 'users', uid, 'runs', payload.id);

  // Check existence first so retries of already-uploaded runs never violate
  // firestore.rules update constraints (which forbid rewriting createdAt/splits/route).
  const currentUid = auth.currentUser?.uid ?? null;
  let existingData: Partial<CloudRunDocument> | null = null;
  try {
    const snap = await getDoc(runRef);
    if (snap.exists()) {
      existingData = snap.data() as Partial<CloudRunDocument>;
    }
  } catch (error) {
    console.error('[ExactRun Sync] Diagnostic GET failed', {
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      operation: 'GET',
      path,
      requestedUid: uid,
      authCurrentUid: currentUid,
      uidMatch: currentUid === uid,
    });
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existingData) {
    const changed =
      existingData.title !== payload.title ||
      existingData.distanceKm !== payload.distanceKm ||
      (existingData.avgPaceSecPerKm ?? null) !== (payload.avgPaceSecPerKm ?? null) ||
      (existingData.calories ?? 0) !== (payload.calories ?? 0);

    if (!changed) {
      return { status: 'already_exists', id: payload.id };
    }

    try {
      await updateDoc(runRef, {
        title: payload.title,
        distanceKm: payload.distanceKm,
        avgPaceSecPerKm: payload.avgPaceSecPerKm,
        calories: payload.calories ?? 0,
        updatedAt: serverTimestamp(),
      });
      await touchUserLastSync(uid);
      return { status: 'updated', id: payload.id };
    } catch (error) {
      console.error('[ExactRun Sync] Diagnostic UPDATE failed', {
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId,
        operation: 'UPDATE',
        path,
        requestedUid: uid,
        authCurrentUid: auth.currentUser?.uid ?? null,
        uidMatch: auth.currentUser?.uid === uid,
        existingHasOwnerId: 'ownerId' in existingData,
        existingOwnerMatchesUid: existingData.ownerId === uid,
      });
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  try {
    await setDoc(runRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.error('[ExactRun Sync] Diagnostic CREATE failed', {
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      operation: 'CREATE',
      path,
      requestedUid: uid,
      authCurrentUid: auth.currentUser?.uid ?? null,
      uidMatch: auth.currentUser?.uid === uid,
      payloadKeys: Object.keys(payload),
      splitsCount: payload.splits.length,
      splits500mCount: payload.splits500m?.length ?? 0,
      routeCount: payload.route.length,
      durationSec: payload.durationSec,
      distanceKm: payload.distanceKm,
    });
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await touchUserLastSync(uid);
  return { status: 'created', id: payload.id };
}

export async function updateCloudRunTitle(
  uid: string,
  runId: string,
  title: string
): Promise<void> {
  const safeId = sanitizeId(runId);
  const safeTitle = title.trim().slice(0, 80);
  if (!safeTitle) return;
  const path = `users/${uid}/runs/${safeId}`;
  assertAuthenticatedUser(uid, path);
  const runRef = doc(db, 'users', uid, 'runs', safeId);
  let exists = false;
  try {
    const snap = await getDoc(runRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!exists) return;
  try {
    await updateDoc(runRef, {
      title: safeTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudRunMetrics(
  uid: string,
  runId: string,
  patch: {
    distanceKm: number;
    avgPaceSecPerKm: number | null;
    calories: number;
  }
): Promise<void> {
  const safeId = sanitizeId(runId);
  const path = `users/${uid}/runs/${safeId}`;
  assertAuthenticatedUser(uid, path);
  const safeDistance = Math.min(500, Math.max(0, Number(patch.distanceKm) || 0));
  const safePace =
    typeof patch.avgPaceSecPerKm === 'number' &&
    patch.avgPaceSecPerKm > 0 &&
    patch.avgPaceSecPerKm <= 3600
      ? patch.avgPaceSecPerKm
      : null;
  const safeCalories = Math.min(20000, Math.max(0, Math.round(patch.calories) || 0));

  const runRef = doc(db, 'users', uid, 'runs', safeId);
  let exists = false;
  try {
    const snap = await getDoc(runRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!exists) return;
  try {
    await updateDoc(runRef, {
      distanceKm: safeDistance,
      avgPaceSecPerKm: safePace,
      calories: safeCalories,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudRun(uid: string, runId: string): Promise<void> {
  const safeId = sanitizeId(runId);
  const path = `users/${uid}/runs/${safeId}`;
  assertAuthenticatedUser(uid, path);
  const runRef = doc(db, 'users', uid, 'runs', safeId);
  let exists = false;
  try {
    const snap = await getDoc(runRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!exists) return;
  try {
    await deleteDoc(runRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchCloudProfile(uid: string): Promise<RunnerProfile | null> {
  const userPath = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as { profile?: Partial<RunnerProfile> };
    if (!data.profile || typeof data.profile.weightKg !== 'number' || typeof data.profile.heightCm !== 'number') {
      return null;
    }
    return {
      age: typeof data.profile.age === 'number' ? data.profile.age : null,
      weightKg: data.profile.weightKg,
      heightCm: data.profile.heightCm,
      gender:
        data.profile.gender === 'female' ||
        data.profile.gender === 'male' ||
        data.profile.gender === 'other'
          ? data.profile.gender
          : 'unspecified',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }
}

export async function syncProfileToCloud(
  uid: string,
  profile: RunnerProfile
): Promise<void> {
  assertAuthenticatedUser(uid, `users/${uid}`);
  await ensureUserMetaDoc(uid);
  const userRef = doc(db, 'users', uid);
  const rawAge =
    typeof profile.age === 'number' && Number.isFinite(profile.age)
      ? Math.round(profile.age)
      : null;
  const cleanAge = rawAge !== null && rawAge >= 10 && rawAge <= 120 ? rawAge : null;
  const cleanProfile = {
    age: cleanAge,
    weightKg: Math.min(350, Math.max(20, Number(profile.weightKg) || 70)),
    heightCm: Math.min(260, Math.max(80, Math.round(profile.heightCm) || 175)),
    gender: profile.gender.slice(0, 32),
  };

  try {
    await updateDoc(userRef, {
      profile: cleanProfile,
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function fetchCloudWeeklyScheduleState(uid: string): Promise<{
  schedule: WeeklySchedule | null;
  deletedCoachPlans: PlanTombstoneMap;
}> {
  const userPath = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) {
      return { schedule: null, deletedCoachPlans: {} };
    }
    const data = snap.data() as {
      weeklySchedule?: unknown;
      deletedCoachPlans?: unknown;
    };
    const schedule =
      data.weeklySchedule && typeof data.weeklySchedule === 'object'
        ? sanitizeWeeklySchedule(data.weeklySchedule)
        : null;
    const deletedCoachPlans = sanitizePlanTombstones(data.deletedCoachPlans);
    return { schedule, deletedCoachPlans };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }
}

export async function fetchCloudWeeklySchedule(
  uid: string
): Promise<WeeklySchedule | null> {
  const { schedule } = await fetchCloudWeeklyScheduleState(uid);
  return schedule;
}

export async function syncDeletedCoachPlansToCloud(
  uid: string,
  tombstones: PlanTombstoneMap
): Promise<void> {
  assertAuthenticatedUser(uid, `users/${uid}`);
  await ensureUserMetaDoc(uid);
  const userRef = doc(db, 'users', uid);
  const clean = sanitizePlanTombstones(tombstones);
  try {
    await updateDoc(userRef, {
      deletedCoachPlans: clean,
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function syncWeeklyScheduleToCloud(
  uid: string,
  schedule: WeeklySchedule
): Promise<void> {
  assertAuthenticatedUser(uid, `users/${uid}`);
  await ensureUserMetaDoc(uid);
  const userRef = doc(db, 'users', uid);
  const clean = sanitizeWeeklySchedule(schedule);

  try {
    await updateDoc(userRef, {
      weeklySchedule: {
        days: clean.days.map((d) => {
          const item: Record<string, unknown> = {
            day: d.day,
            type: d.type,
            title: d.title,
            details: d.details,
          };
          if (d.workoutFormat) item.workoutFormat = d.workoutFormat;
          if (d.roundsSummary) item.roundsSummary = d.roundsSummary;
          if (typeof d.durationMin === 'number') item.durationMin = d.durationMin;
          if (typeof d.distanceKm === 'number') item.distanceKm = d.distanceKm;
          if (d.warmup) item.warmup = d.warmup;
          if (d.mainSet) item.mainSet = d.mainSet;
          if (d.cooldown) item.cooldown = d.cooldown;
          if (d.effortGuidance) item.effortGuidance = d.effortGuidance;
          if (d.sourcePlanId) item.sourcePlanId = d.sourcePlanId;
          if (d.sourceSessionId) item.sourceSessionId = d.sourceSessionId;
          if (typeof d.weekNumber === 'number') item.weekNumber = d.weekNumber;
          if (d.status) item.status = d.status;
          if (d.completedAtIso) item.completedAtIso = d.completedAtIso;
          if (d.completedDateKey) item.completedDateKey = d.completedDateKey;
          if (typeof d.perceivedDifficulty === 'number') {
            item.perceivedDifficulty = d.perceivedDifficulty;
          }
          if (d.feedbackNote) item.feedbackNote = d.feedbackNote;
          return item;
        }),
        updatedAtIso: clean.updatedAtIso,
        presetName: clean.presetName ?? null,
        sourcePlanId: clean.sourcePlanId ?? null,
        sourcePlanTitle: clean.sourcePlanTitle ?? null,
        sourceWeekNumber: clean.sourceWeekNumber ?? null,
      },
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function clearCloudWeeklySchedule(uid: string): Promise<void> {
  assertAuthenticatedUser(uid, `users/${uid}`);
  const userRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) return;
    const data = snap.data() as { weeklySchedule?: unknown };
    if (!('weeklySchedule' in data)) return;
    await updateDoc(userRef, {
      weeklySchedule: deleteField(),
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

function toSafePublicRunnerName(rawDisplayName: string | null | undefined): string {
  const trimmed = (rawDisplayName || '').trim();
  if (!trimmed || trimmed.includes('@')) {
    return 'Runner';
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0].slice(0, 24);
    const lastInitial = parts[1][0]?.toUpperCase() ?? '';
    return `${first} ${lastInitial}.`.slice(0, 40);
  }
  return parts[0].slice(0, 40) || 'Runner';
}

function sanitizeRankTier(tier: string): RankTier {
  return normalizeRankTier(tier);
}

export async function syncGamificationToCloud(
  uid: string,
  rawDisplayName: string | null | undefined,
  gamification: GamificationState
): Promise<void> {
  assertAuthenticatedUser(uid, `users/${uid}`);
  await ensureUserMetaDoc(uid);
  const userRef = doc(db, 'users', uid);

  const safeSummary = {
    totalPoints: Math.min(500000, Math.max(0, Math.round(gamification.totalPoints))),
    weeklyPoints: Math.min(700, Math.max(0, Math.round(gamification.weeklyPoints))),
    currentWeekKey: gamification.currentWeekKey.slice(0, 10),
    currentStreak: Math.min(3650, Math.max(0, Math.round(gamification.currentStreak))),
    maxStreak: Math.min(3650, Math.max(0, Math.round(gamification.maxStreak))),
    leaderboardUnlocked: Boolean(gamification.leaderboardUnlocked),
    rankTier: sanitizeRankTier(gamification.rankTier),
  };

  try {
    await updateDoc(userRef, {
      gamification: safeSummary,
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }

  if (safeSummary.leaderboardUnlocked) {
    const lbRef = doc(db, 'leaderboard', uid);
    try {
      const existingLb = await getDoc(lbRef);
      const lbPayload = {
        uid,
        displayName: toSafePublicRunnerName(rawDisplayName),
        weekKey: safeSummary.currentWeekKey,
        weeklyPoints: safeSummary.weeklyPoints,
        totalPoints: safeSummary.totalPoints,
        currentStreak: safeSummary.currentStreak,
        rankTier: safeSummary.rankTier,
        leaderboardUnlocked: true,
        updatedAt: serverTimestamp(),
      };
      if (existingLb.exists()) {
        await updateDoc(lbRef, lbPayload);
      } else {
        await setDoc(lbRef, {
          ...lbPayload,
          optedIn: false,
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `leaderboard/${uid}`);
    }
  }
}

interface CloudAdClaimDocument {
  id: string;
  ownerId: string;
  dateIso: string;
  dateKey: string;
  weekKey: string;
  pointsAwarded: number;
  mode: AdClaimMode;
  completionToken: string;
  integritySeal: string;
}

export async function fetchCloudAdClaims(
  uid: string
): Promise<RewardedAdClaimRecord[]> {
  const path = `users/${uid}/adClaims`;
  try {
    const q = query(
      collection(db, 'users', uid, 'adClaims'),
      where('ownerId', '==', uid),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as CloudAdClaimDocument;
      return {
        id: data.id,
        dateIso: data.dateIso,
        dateKey: data.dateKey,
        weekKey: data.weekKey,
        pointsAwarded: data.pointsAwarded ?? REWARDED_AD_POINTS,
        mode: data.mode ?? 'preview',
        completionToken: data.completionToken ?? '',
        integritySeal: data.integritySeal ?? '',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function restoreAdClaimsFromCloud(
  uid: string,
  localClaims: RewardedAdClaimRecord[]
): Promise<RewardedAdClaimRecord[]> {
  const cloudClaims = await fetchCloudAdClaims(uid);
  const byId = new Map<string, RewardedAdClaimRecord>();
  for (const c of cloudClaims) byId.set(c.id, c);
  for (const c of localClaims) {
    if (!byId.has(c.id)) byId.set(c.id, c);
  }
  return replaceRewardedAdClaims(Array.from(byId.values()));
}

export async function syncSingleAdClaimToCloud(
  uid: string,
  claim: RewardedAdClaimRecord
): Promise<void> {
  const safeId = sanitizeId(claim.id);
  const path = `users/${uid}/adClaims/${safeId}`;
  assertAuthenticatedUser(uid, path);
  await ensureUserMetaDoc(uid);
  const claimRef = doc(db, 'users', uid, 'adClaims', safeId);

  try {
    const existing = await getDoc(claimRef);
    if (existing.exists()) {
      return;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    await setDoc(claimRef, {
      id: safeId,
      ownerId: uid,
      dateIso: claim.dateIso.slice(0, 40),
      dateKey: claim.dateKey.slice(0, 10),
      weekKey: claim.weekKey.slice(0, 10),
      pointsAwarded: REWARDED_AD_POINTS,
      mode: claim.mode,
      completionToken: claim.completionToken.slice(0, 64),
      integritySeal: claim.integritySeal.slice(0, 16),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await touchUserLastSync(uid);
}

export async function backupMissingAdClaimsToCloud(
  uid: string,
  localClaims: RewardedAdClaimRecord[]
): Promise<void> {
  if (localClaims.length === 0) return;
  const existing = await fetchCloudAdClaims(uid);
  const existingIds = new Set(existing.map((c) => c.id));
  const missing = localClaims.filter((c) => !existingIds.has(sanitizeId(c.id)));
  for (const claim of missing.slice(0, 50)) {
    await syncSingleAdClaimToCloud(uid, claim);
  }
}

export async function fetchWeeklyLeaderboard(
  currentWeekKey: string,
  currentUid: string | null
): Promise<LeaderboardEntry[]> {
  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, 'leaderboard'),
      where('leaderboardUnlocked', '==', true),
      where('weeklyPoints', '>=', 0),
      where('weeklyPoints', '<=', 700),
      limit(50)
    );
    const snap = await getDocs(q);
    const entries: LeaderboardEntry[] = snap.docs.map((d) => {
      const data = d.data() as {
        uid: string;
        displayName: string;
        weekKey: string;
        weeklyPoints: number;
        totalPoints: number;
        currentStreak: number;
        rankTier: string;
      };
      const isCurrentWeek = data.weekKey === currentWeekKey;
      return {
        uid: data.uid,
        displayName: data.displayName || 'Runner',
        weekKey: isCurrentWeek ? data.weekKey : currentWeekKey,
        weeklyPoints: isCurrentWeek ? data.weeklyPoints : 0,
        totalPoints: data.totalPoints ?? 0,
        currentStreak: data.currentStreak ?? 0,
        rankTier: sanitizeRankTier(data.rankTier),
        isSelf: currentUid !== null && data.uid === currentUid,
      };
    });

    return entries.sort((a, b) => {
      if (b.weeklyPoints !== a.weeklyPoints) return b.weeklyPoints - a.weeklyPoints;
      return b.totalPoints - a.totalPoints;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

interface CloudCoachPlanDocument {
  id: string;
  ownerId: string;
  title: string;
  summary: string;
  period: CoachTrainingPlan['period'];
  experience: CoachTrainingPlan['experience'];
  goalDistance: CoachTrainingPlan['goalDistance'];
  progressionNote: string;
  safetyNote: string;
  basedOnRecordedData: boolean;
  availableDays: CoachTrainingPlan['availableDays'];
  availableMinutesPerSession: number;
  status: 'approved';
  createdAtIso: string;
  updatedAtIso: string;
  sessions: CoachPlanSession[];
}

function sanitizeCoachSessionForCloud(session: CoachPlanSession): CoachPlanSession {
  const validStatuses: CoachPlanSession['status'][] = ['upcoming', 'completed', 'skipped'];
  const validKinds: CoachPlanSession['workoutType'][] = [
    'easy',
    'intervals',
    'tempo',
    'speed',
    'long',
    'recovery',
    'assessment',
    'rest',
  ];
  const status = validStatuses.includes(session.status) ? session.status : 'upcoming';
  const workoutType = validKinds.includes(session.workoutType) ? session.workoutType : 'easy';
  const safeDist =
    workoutType === 'rest'
      ? null
      : typeof session.distanceKm === 'number' &&
          Number.isFinite(session.distanceKm) &&
          session.distanceKm >= 0
        ? Math.min(100, Number(session.distanceKm.toFixed(2)))
        : null;
  const safeRpe =
    typeof session.perceivedDifficulty === 'number' && Number.isFinite(session.perceivedDifficulty)
      ? Math.min(10, Math.max(1, Math.round(session.perceivedDifficulty)))
      : null;
  const safeCompletedDateKey =
    typeof session.completedDateKey === 'string' &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(session.completedDateKey)
      ? session.completedDateKey
      : null;

  const cleaned: CoachPlanSession = {
    id: sanitizeId(session.id),
    weekNumber: Math.min(12, Math.max(1, Math.round(Number(session.weekNumber) || 1))),
    day: session.day,
    title: String(session.title || 'Training Run').trim().slice(0, 80) || 'Training Run',
    workoutType,
    durationMin:
      workoutType === 'rest'
        ? 0
        : Math.min(240, Math.max(5, Math.round(Number(session.durationMin) || 30))),
    distanceKm: safeDist,
    effortGuidance: String(session.effortGuidance || '').trim().slice(0, 140),
    warmup: String(session.warmup || '').trim().slice(0, 220),
    mainSet: String(session.mainSet || '').trim().slice(0, 320),
    cooldown: String(session.cooldown || '').trim().slice(0, 220),
    status,
    completedAtIso:
      typeof session.completedAtIso === 'string' && session.completedAtIso.length >= 10
        ? session.completedAtIso.slice(0, 40)
        : null,
    completedDateKey: safeCompletedDateKey,
    perceivedDifficulty: safeRpe,
    feedbackNote:
      typeof session.feedbackNote === 'string' && session.feedbackNote.trim()
        ? session.feedbackNote.trim().slice(0, 300)
        : null,
  };
  if (session.workoutFormat) cleaned.workoutFormat = session.workoutFormat;
  if (typeof session.roundsSummary === 'string' && session.roundsSummary.trim()) {
    cleaned.roundsSummary = session.roundsSummary.trim().slice(0, 160);
  }
  return cleaned;
}

function sanitizeCoachPlanForCloud(plan: CoachTrainingPlan, uid: string): CloudCoachPlanDocument {
  const safeId = sanitizeId(plan.id);
  const nowIso = new Date().toISOString();
  const safeCreatedIso =
    typeof plan.createdAtIso === 'string' && plan.createdAtIso.length >= 10
      ? plan.createdAtIso.slice(0, 40)
      : nowIso;
  const safeUpdatedIso =
    typeof plan.updatedAtIso === 'string' && plan.updatedAtIso.length >= 10
      ? plan.updatedAtIso.slice(0, 40)
      : nowIso;
  const validDays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
  const availableDays = Array.isArray(plan.availableDays)
    ? Array.from(
        new Set(plan.availableDays.filter((d): d is typeof validDays[number] => validDays.includes(d)))
      ).slice(0, 7)
    : [];

  return {
    id: safeId,
    ownerId: uid,
    title: String(plan.title || 'Running Training Plan').trim().slice(0, 100) || 'Running Training Plan',
    summary: String(plan.summary || '').trim().slice(0, 400),
    period:
      plan.period === 'daily' || plan.period === 'weekly' || plan.period === 'monthly'
        ? plan.period
        : 'weekly',
    experience:
      plan.experience === 'beginner' ||
      plan.experience === 'intermediate' ||
      plan.experience === 'advanced'
        ? plan.experience
        : 'beginner',
    goalDistance:
      plan.goalDistance === '1km' ||
      plan.goalDistance === '2km' ||
      plan.goalDistance === '5km' ||
      plan.goalDistance === '10km' ||
      plan.goalDistance === 'general'
        ? plan.goalDistance
        : 'general',
    progressionNote: String(plan.progressionNote || '').trim().slice(0, 360),
    safetyNote: String(plan.safetyNote || '').trim().slice(0, 360),
    basedOnRecordedData: Boolean(plan.basedOnRecordedData),
    availableDays,
    availableMinutesPerSession: Math.min(
      180,
      Math.max(15, Math.round(Number(plan.availableMinutesPerSession) || 35))
    ),
    status: 'approved',
    createdAtIso: safeCreatedIso,
    updatedAtIso: safeUpdatedIso,
    sessions: Array.isArray(plan.sessions)
      ? plan.sessions.slice(0, 28).map(sanitizeCoachSessionForCloud)
      : [],
  };
}

export function mergeCoachPlans(
  localPlans: CoachTrainingPlan[],
  cloudPlans: CoachTrainingPlan[],
  tombstones?: PlanTombstoneMap
): CoachTrainingPlan[] {
  const byId = new Map<string, CoachTrainingPlan>();
  for (const plan of [...cloudPlans, ...localPlans]) {
    if (!plan || !plan.id) continue;
    const existing = byId.get(plan.id);
    if (!existing) {
      byId.set(plan.id, plan);
      continue;
    }
    const existingMs = new Date(existing.updatedAtIso).getTime() || 0;
    const candidateMs = new Date(plan.updatedAtIso).getTime() || 0;
    if (candidateMs >= existingMs) {
      byId.set(plan.id, plan);
    }
  }
  const merged = Array.from(byId.values());
  const filtered = tombstones ? filterPlansByTombstones(merged, tombstones) : merged;
  return filtered
    .sort((a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime())
    .slice(0, 12);
}

export async function fetchCloudCoachPlans(uid: string): Promise<CoachTrainingPlan[]> {
  const path = `users/${uid}/coachPlans`;
  assertAuthenticatedUser(uid, path);
  try {
    const q = query(
      collection(db, 'users', uid, 'coachPlans'),
      where('ownerId', '==', uid),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as CloudCoachPlanDocument;
      return {
        id: data.id,
        title: data.title,
        summary: data.summary,
        period: data.period,
        experience: data.experience,
        goalDistance: data.goalDistance,
        progressionNote: data.progressionNote,
        safetyNote: data.safetyNote,
        basedOnRecordedData: Boolean(data.basedOnRecordedData),
        availableDays: Array.isArray(data.availableDays) ? data.availableDays : [],
        availableMinutesPerSession: data.availableMinutesPerSession ?? 35,
        status: 'approved',
        createdAtIso: data.createdAtIso,
        updatedAtIso: data.updatedAtIso,
        sessions: Array.isArray(data.sessions) ? data.sessions : [],
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function syncCoachPlanToCloud(
  uid: string,
  plan: CoachTrainingPlan
): Promise<void> {
  if (plan.status !== 'approved') return;
  const payload = sanitizeCoachPlanForCloud(plan, uid);
  const path = `users/${uid}/coachPlans/${payload.id}`;
  assertAuthenticatedUser(uid, path);
  await ensureUserMetaDoc(uid);

  const planRef = doc(db, 'users', uid, 'coachPlans', payload.id);
  let exists = false;
  try {
    const snap = await getDoc(planRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (exists) {
      await updateDoc(planRef, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(planRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCloudCoachPlan(
  uid: string,
  planId: string
): Promise<void> {
  const safeId = sanitizeId(planId);
  const path = `users/${uid}/coachPlans/${safeId}`;
  assertAuthenticatedUser(uid, path);
  const planRef = doc(db, 'users', uid, 'coachPlans', safeId);
  let exists = false;
  try {
    const snap = await getDoc(planRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!exists) return;
  try {
    await deleteDoc(planRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


