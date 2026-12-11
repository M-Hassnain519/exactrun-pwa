import { signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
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
} from '../types/run';
import { replaceRunHistory } from './storage';
import {
  normalizeRankTier,
  replaceRewardedAdClaims,
  REWARDED_AD_POINTS,
} from './gamification';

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

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

function sanitizeId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned.length > 0 ? cleaned : `run_${Date.now()}`;
}

function downsampleRoute(route: Array<[number, number]>, maxPoints = 4500): CloudRoutePoint[] {
  if (route.length <= maxPoints) {
    return route.map(([lat, lng]) => ({ lat, lng }));
  }
  const result: CloudRoutePoint[] = [];
  const step = (route.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints - 1; i++) {
    const idx = Math.round(i * step);
    result.push({ lat: route[idx][0], lng: route[idx][1] });
  }
  const last = route[route.length - 1];
  result.push({ lat: last[0], lng: last[1] });
  return result;
}

function sanitizeRunForCloud(run: RunRecord, uid: string): CloudRunDocument {
  const safeId = sanitizeId(run.id);
  const safeTitle = (run.title || 'ExactRun Session').trim().slice(0, 80) || 'ExactRun Session';
  const safeDateIso =
    typeof run.dateIso === 'string' && run.dateIso.length >= 10
      ? run.dateIso.slice(0, 40)
      : new Date().toISOString();

  return {
    id: safeId,
    ownerId: uid,
    title: safeTitle,
    dateIso: safeDateIso,
    targetKm:
      typeof run.targetKm === 'number' && run.targetKm > 0 && run.targetKm <= 500
        ? run.targetKm
        : null,
    distanceKm: Math.min(500, Math.max(0, Number(run.distanceKm) || 0)),
    verifiedDistanceKm: Math.min(
      500,
      Math.max(
        0,
        typeof run.verifiedDistanceKm === 'number'
          ? run.verifiedDistanceKm
          : Number(run.distanceKm) || 0
      )
    ),
    pointsAwarded: Math.min(
      55,
      Math.max(0, Math.round(run.pointsAwarded ?? 0))
    ),
    integritySeal:
      typeof run.integritySeal === 'string'
        ? run.integritySeal.slice(0, 16)
        : '',
    durationSec: Math.min(86400, Math.max(1, Math.round(run.durationSec) || 1)),
    avgPaceSecPerKm:
      typeof run.avgPaceSecPerKm === 'number' &&
      run.avgPaceSecPerKm > 0 &&
      run.avgPaceSecPerKm <= 3600
        ? run.avgPaceSecPerKm
        : null,
    bestSplitPaceSecPerKm:
      typeof run.bestSplitPaceSecPerKm === 'number' &&
      run.bestSplitPaceSecPerKm > 0 &&
      run.bestSplitPaceSecPerKm <= 3600
        ? run.bestSplitPaceSecPerKm
        : null,
    calories:
      typeof run.calories === 'number' && run.calories >= 0 && run.calories <= 20000
        ? Math.round(run.calories)
        : 0,
    splits: Array.isArray(run.splits) ? run.splits.slice(0, 200) : [],
    splits500m: Array.isArray(run.splits500m) ? run.splits500m.slice(0, 400) : [],
    route: Array.isArray(run.route) ? downsampleRoute(run.route) : [],
    filterStats: {
      totalReadings: Math.max(0, Math.round(run.filterStats?.totalReadings ?? 0)),
      rejectedAccuracy: Math.max(0, Math.round(run.filterStats?.rejectedAccuracy ?? 0)),
      rejectedMicroJump: Math.max(0, Math.round(run.filterStats?.rejectedMicroJump ?? 0)),
      rejectedSpeedSpike: Math.max(0, Math.round(run.filterStats?.rejectedSpeedSpike ?? 0)),
      acceptedPoints: Math.max(0, Math.round(run.filterStats?.acceptedPoints ?? 0)),
    },
  };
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
  };
}

export function mergeRunLists(
  localRuns: RunRecord[],
  cloudRuns: RunRecord[]
): RunRecord[] {
  const byId = new Map<string, RunRecord>();
  for (const run of cloudRuns) {
    byId.set(run.id, run);
  }
  for (const run of localRuns) {
    if (!byId.has(run.id)) {
      byId.set(run.id, run);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
  );
}

async function ensureUserMeta(uid: string): Promise<boolean> {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userRef);
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }
}

export async function fetchCloudRuns(uid: string): Promise<RunRecord[]> {
  const runsPath = `users/${uid}/runs`;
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
): Promise<{ uploadedCount: number; totalCloudCount: number }> {
  const userExists = await ensureUserMeta(uid);
  const existingCloudRuns = await fetchCloudRuns(uid);
  const existingIds = new Set(existingCloudRuns.map((r) => r.id));

  const missingLocal = localRuns.filter((r) => !existingIds.has(sanitizeId(r.id)));
  const userRef = doc(db, 'users', uid);

  if (missingLocal.length === 0) {
    // Update sync timestamp only if user meta exists, or create it once
    try {
      if (!userExists) {
        await setDoc(userRef, {
          uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastSyncAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userRef, {
          updatedAt: serverTimestamp(),
          lastSyncAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }
    return {
      uploadedCount: 0,
      totalCloudCount: existingCloudRuns.length,
    };
  }

  // Batch writes (up to 400 per batch to stay well below Firestore's 500-op limit)
  const chunkSize = 400;
  let uploadedCount = 0;

  for (let i = 0; i < missingLocal.length; i += chunkSize) {
    const chunk = missingLocal.slice(i, i + chunkSize);
    const batch = writeBatch(db);

    if (i === 0) {
      if (!userExists) {
        batch.set(userRef, {
          uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastSyncAt: serverTimestamp(),
        });
      } else {
        batch.update(userRef, {
          updatedAt: serverTimestamp(),
          lastSyncAt: serverTimestamp(),
        });
      }
    }

    for (const run of chunk) {
      const payload = sanitizeRunForCloud(run, uid);
      const runRef = doc(db, 'users', uid, 'runs', payload.id);
      batch.set(runRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      uploadedCount += 1;
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/runs`);
    }
  }

  return {
    uploadedCount,
    totalCloudCount: existingCloudRuns.length + uploadedCount,
  };
}

export async function restoreRunsFromCloud(
  uid: string,
  localRuns: RunRecord[]
): Promise<{ mergedRuns: RunRecord[]; restoredCount: number }> {
  const cloudRuns = await fetchCloudRuns(uid);
  const localIds = new Set(localRuns.map((r) => r.id));
  const restoredCount = cloudRuns.filter((r) => !localIds.has(r.id)).length;
  const mergedRuns = mergeRunLists(localRuns, cloudRuns);
  replaceRunHistory(mergedRuns);
  return { mergedRuns, restoredCount };
}

export async function syncSingleRunToCloud(
  uid: string,
  run: RunRecord
): Promise<void> {
  const userExists = await ensureUserMeta(uid);
  const payload = sanitizeRunForCloud(run, uid);
  const userRef = doc(db, 'users', uid);
  const runRef = doc(db, 'users', uid, 'runs', payload.id);

  const batch = writeBatch(db);
  if (!userExists) {
    batch.set(userRef, {
      uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } else {
    batch.update(userRef, {
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  }

  batch.set(runRef, {
    ...payload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/runs/${payload.id}`);
  }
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
  try {
    const runRef = doc(db, 'users', uid, 'runs', safeId);
    const snap = await getDoc(runRef);
    if (!snap.exists()) return;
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
  const safeDistance = Math.min(500, Math.max(0, Number(patch.distanceKm) || 0));
  const safePace =
    typeof patch.avgPaceSecPerKm === 'number' &&
    patch.avgPaceSecPerKm > 0 &&
    patch.avgPaceSecPerKm <= 3600
      ? patch.avgPaceSecPerKm
      : null;
  const safeCalories = Math.min(20000, Math.max(0, Math.round(patch.calories) || 0));

  try {
    const runRef = doc(db, 'users', uid, 'runs', safeId);
    const snap = await getDoc(runRef);
    if (!snap.exists()) return;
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
  try {
    await deleteDoc(doc(db, 'users', uid, 'runs', safeId));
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
  const userExists = await ensureUserMeta(uid);
  const userRef = doc(db, 'users', uid);
  const cleanProfile = {
    age: profile.age,
    weightKg: Math.min(350, Math.max(20, Number(profile.weightKg) || 70)),
    heightCm: Math.min(260, Math.max(80, Math.round(profile.heightCm) || 175)),
    gender: profile.gender.slice(0, 32),
  };

  try {
    if (!userExists) {
      await setDoc(userRef, {
        uid,
        profile: cleanProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastSyncAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        profile: cleanProfile,
        updatedAt: serverTimestamp(),
        lastSyncAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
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
  const userExists = await ensureUserMeta(uid);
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

  const batch = writeBatch(db);
  if (!userExists) {
    batch.set(userRef, {
      uid,
      gamification: safeSummary,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } else {
    batch.update(userRef, {
      gamification: safeSummary,
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  }

  if (safeSummary.leaderboardUnlocked) {
    const lbRef = doc(db, 'leaderboard', uid);
    batch.set(lbRef, {
      uid,
      displayName: toSafePublicRunnerName(rawDisplayName),
      weekKey: safeSummary.currentWeekKey,
      weeklyPoints: safeSummary.weeklyPoints,
      totalPoints: safeSummary.totalPoints,
      currentStreak: safeSummary.currentStreak,
      rankTier: safeSummary.rankTier,
      leaderboardUnlocked: true,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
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
  const userExists = await ensureUserMeta(uid);
  const safeId = sanitizeId(claim.id);
  const userRef = doc(db, 'users', uid);
  const claimRef = doc(db, 'users', uid, 'adClaims', safeId);

  const batch = writeBatch(db);
  if (!userExists) {
    batch.set(userRef, {
      uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } else {
    batch.update(userRef, {
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  }

  batch.set(claimRef, {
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

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/adClaims/${safeId}`);
  }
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

