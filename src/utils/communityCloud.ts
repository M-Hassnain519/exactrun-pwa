import {
  collection,
  deleteDoc,
  doc,
  endAt,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAt,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AthletePrivacySettings,
  CustomWorkout,
  FollowSummaryItem,
  PublicAthleteProfile,
  PublicAthleteStats,
} from '../types/community';
import type {
  GamificationState,
  LeaderboardEntry,
  RankTier,
  RunRecord,
} from '../types/run';
import {
  applyPrivacyDisplayFilter,
  buildFollowEdgeId,
  buildPublicProfileStats,
  computeFollowEdgeVisibilityPatch,
  DEFAULT_ATHLETE_PRIVACY,
  filterPublicVisibleFollowEdges,
  FOLLOW_VISIBILITY_BATCH_LIMIT,
  isProfileAccessibleToViewer,
  normalizeUsername,
  sanitizeBio,
  sanitizeDisplayName,
  USERNAME_REGEX,
  validateUsername,
} from './community';

export { buildFollowEdgeId };
import type { PersonalBestSummary } from './personalBests';

const VALID_RANK_TIERS: RankTier[] = [
  'Bronze 1',
  'Bronze 2',
  'Bronze 3',
  'Gold 1',
  'Gold 2',
  'Gold 3',
  'Platinum 1',
  'Platinum 2',
  'Platinum 3',
];

function stripInternalPublicProfile(
  raw: Record<string, unknown>,
  fallbackUsername: string,
  currentUid?: string | null
): PublicAthleteProfile {
  const ownerId = typeof raw.ownerId === 'string' ? raw.ownerId : '';
  const username =
    typeof raw.username === 'string' && USERNAME_REGEX.test(raw.username)
      ? raw.username
      : fallbackUsername;
  const rawStats =
    raw.stats && typeof raw.stats === 'object' ? (raw.stats as PublicAthleteStats) : {};
  const updatedAtRaw = raw.updatedAt as { toDate?: () => Date } | undefined;
  const updatedAtIso =
    updatedAtRaw && typeof updatedAtRaw.toDate === 'function'
      ? updatedAtRaw.toDate().toISOString()
      : undefined;

  const model: PublicAthleteProfile = {
    username,
    displayName: sanitizeDisplayName(
      typeof raw.displayName === 'string' ? raw.displayName : 'Runner',
      'Runner'
    ),
    bio: sanitizeBio(typeof raw.bio === 'string' ? raw.bio : ''),
    isPublic: raw.isPublic === true,
    showDistance: raw.showDistance !== false,
    showRuns: raw.showRuns !== false,
    showPBs: raw.showPBs !== false,
    showSummaries: raw.showSummaries !== false,
    showAchievements: raw.showAchievements !== false,
    optInLeaderboard: raw.optInLeaderboard === true,
    stats: {
      totalRuns: typeof rawStats.totalRuns === 'number' ? rawStats.totalRuns : undefined,
      totalDistanceKm:
        typeof rawStats.totalDistanceKm === 'number' ? rawStats.totalDistanceKm : undefined,
      currentStreakDays:
        typeof rawStats.currentStreakDays === 'number' ? rawStats.currentStreakDays : undefined,
      longestRunKm:
        typeof rawStats.longestRunKm === 'number' || rawStats.longestRunKm === null
          ? rawStats.longestRunKm
          : undefined,
      rankTier:
        typeof rawStats.rankTier === 'string' &&
        VALID_RANK_TIERS.includes(rawStats.rankTier as RankTier)
          ? (rawStats.rankTier as RankTier)
          : undefined,
      best1kmSec:
        typeof rawStats.best1kmSec === 'number' || rawStats.best1kmSec === null
          ? rawStats.best1kmSec
          : undefined,
      best2kmSec:
        typeof rawStats.best2kmSec === 'number' || rawStats.best2kmSec === null
          ? rawStats.best2kmSec
          : undefined,
      best5kmSec:
        typeof rawStats.best5kmSec === 'number' || rawStats.best5kmSec === null
          ? rawStats.best5kmSec
          : undefined,
      weeklyDistanceKm:
        typeof rawStats.weeklyDistanceKm === 'number' ? rawStats.weeklyDistanceKm : undefined,
      weeklyRunsCount:
        typeof rawStats.weeklyRunsCount === 'number' ? rawStats.weeklyRunsCount : undefined,
      monthlyDistanceKm:
        typeof rawStats.monthlyDistanceKm === 'number' ? rawStats.monthlyDistanceKm : undefined,
      monthlyRunsCount:
        typeof rawStats.monthlyRunsCount === 'number' ? rawStats.monthlyRunsCount : undefined,
      unlockedBadgeIds: Array.isArray(rawStats.unlockedBadgeIds)
        ? rawStats.unlockedBadgeIds.filter((x): x is string => typeof x === 'string').slice(0, 20)
        : undefined,
    },
    followerCount:
      typeof raw.followerCount === 'number' && Number.isFinite(raw.followerCount)
        ? Math.max(0, Math.round(raw.followerCount))
        : 0,
    followingCount:
      typeof raw.followingCount === 'number' && Number.isFinite(raw.followingCount)
        ? Math.max(0, Math.round(raw.followingCount))
        : 0,
    updatedAtIso,
    isSelf: Boolean(currentUid && ownerId && ownerId === currentUid),
  };

  // Owner viewing own profile sees privacy-filtered projection of what public sees
  return applyPrivacyDisplayFilter(model);
}

export async function checkUsernameAvailable(
  rawUsername: string,
  currentUid?: string | null
): Promise<{ available: boolean; normalized: string; reason?: string }> {
  const validated = validateUsername(rawUsername);
  if (!validated.valid) {
    return { available: false, normalized: normalizeUsername(rawUsername), reason: validated.error };
  }
  try {
    const snap = await getDoc(doc(db, 'usernames', validated.normalized));
    if (!snap.exists()) {
      return { available: true, normalized: validated.normalized };
    }
    const data = snap.data();
    if (currentUid && data?.ownerId === currentUid) {
      return { available: true, normalized: validated.normalized };
    }
    return {
      available: false,
      normalized: validated.normalized,
      reason: 'That username is already claimed by another runner.',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `usernames/${validated.normalized}`);
  }
}

export async function fetchMyAthletePrivacy(
  uid: string
): Promise<AthletePrivacySettings | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const raw = snap.data()?.athletePrivacy;
    if (!raw || typeof raw !== 'object') return null;
    const p = raw as Partial<AthletePrivacySettings>;
    return {
      username:
        typeof p.username === 'string' && USERNAME_REGEX.test(p.username) ? p.username : null,
      displayName: sanitizeDisplayName(p.displayName || 'Runner', 'Runner'),
      bio: sanitizeBio(p.bio || ''),
      isPublic: p.isPublic === true,
      showDistance: p.showDistance !== false,
      showRuns: p.showRuns !== false,
      showPBs: p.showPBs !== false,
      showSummaries: p.showSummaries !== false,
      showAchievements: p.showAchievements !== false,
      optInLeaderboard: p.optInLeaderboard === true,
      updatedAtIso: typeof p.updatedAtIso === 'string' ? p.updatedAtIso : undefined,
    };
  } catch (error) {
    console.warn('Could not fetch cloud athlete privacy:', error);
    return null;
  }
}

export async function saveAthletePrivacyAndPublicProfile(params: {
  uid: string;
  settings: AthletePrivacySettings;
  previousUsername: string | null;
  runs: RunRecord[];
  personalBests: PersonalBestSummary;
  gamification: GamificationState;
  referenceDateKey?: string;
}): Promise<AthletePrivacySettings> {
  const { uid, previousUsername, runs, personalBests, gamification, referenceDateKey } = params;
  const displayName = sanitizeDisplayName(params.settings.displayName, 'Runner');
  const bio = sanitizeBio(params.settings.bio);

  let nextUsername: string | null = null;
  if (params.settings.username && params.settings.username.trim()) {
    const check = validateUsername(params.settings.username);
    if (!check.valid) {
      throw new Error(check.error);
    }
    nextUsername = check.normalized;
  } else if (params.settings.isPublic) {
    throw new Error('Claim a unique username before enabling your public profile.');
  }

  const nowIso = new Date().toISOString();
  const normalizedSettings: AthletePrivacySettings = {
    ...DEFAULT_ATHLETE_PRIVACY,
    ...params.settings,
    username: nextUsername,
    displayName,
    bio,
    isPublic: Boolean(nextUsername && params.settings.isPublic),
    optInLeaderboard: Boolean(params.settings.optInLeaderboard),
    updatedAtIso: nowIso,
  };

  const stats = buildPublicProfileStats(
    normalizedSettings,
    runs,
    personalBests,
    gamification,
    referenceDateKey
  );

  // Strip undefined keys before Firestore write
  const cleanStats: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(stats)) {
    if (v !== undefined) {
      cleanStats[k] = v;
    }
  }

  const userRef = doc(db, 'users', uid);
  const existingUserSnap = await getDoc(userRef);
  const batch = writeBatch(db);

  if (existingUserSnap.exists()) {
    batch.update(userRef, {
      athletePrivacy: normalizedSettings,
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  } else {
    batch.set(userRef, {
      uid,
      athletePrivacy: normalizedSettings,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  }

  const isRename = Boolean(
    previousUsername && nextUsername && previousUsername !== nextUsername
  );

  let hadExistingProfile = false;
  let previousIsPublic = false;

  if (nextUsername) {
    const usernameRef = doc(db, 'usernames', nextUsername);
    const profileRef = doc(db, 'publicProfiles', nextUsername);
    const [existingLockSnap, existingProfileSnap] = await Promise.all([
      getDoc(usernameRef),
      getDoc(profileRef),
    ]);

    if (existingLockSnap.exists() && existingLockSnap.data()?.ownerId !== uid) {
      throw new Error('That username is already taken. Please choose another.');
    }

    if (!existingProfileSnap.exists()) {
      batch.set(usernameRef, {
        username: nextUsername,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
      batch.set(profileRef, {
        username: nextUsername,
        ownerId: uid,
        displayName: normalizedSettings.displayName,
        bio: normalizedSettings.bio,
        isPublic: normalizedSettings.isPublic,
        showDistance: normalizedSettings.showDistance,
        showRuns: normalizedSettings.showRuns,
        showPBs: normalizedSettings.showPBs,
        showSummaries: normalizedSettings.showSummaries,
        showAchievements: normalizedSettings.showAchievements,
        optInLeaderboard: normalizedSettings.optInLeaderboard,
        stats: cleanStats,
        followerCount: 0,
        followingCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      hadExistingProfile = true;
      previousIsPublic = existingProfileSnap.data()?.isPublic === true;
      batch.update(profileRef, {
        displayName: normalizedSettings.displayName,
        bio: normalizedSettings.bio,
        isPublic: normalizedSettings.isPublic,
        showDistance: normalizedSettings.showDistance,
        showRuns: normalizedSettings.showRuns,
        showPBs: normalizedSettings.showPBs,
        showSummaries: normalizedSettings.showSummaries,
        showAchievements: normalizedSettings.showAchievements,
        optInLeaderboard: normalizedSettings.optInLeaderboard,
        stats: cleanStats,
        updatedAt: serverTimestamp(),
      });
    }

    if (isRename && previousUsername) {
      batch.delete(doc(db, 'publicProfiles', previousUsername));
      batch.delete(doc(db, 'usernames', previousUsername));
    }
  } else if (previousUsername) {
    batch.delete(doc(db, 'publicProfiles', previousUsername));
    batch.delete(doc(db, 'usernames', previousUsername));
  }

  // Sync opt-in state to leaderboard entry without altering existing unlocked rules
  const leaderboardRef = doc(db, 'leaderboard', uid);
  if (normalizedSettings.optInLeaderboard && gamification.leaderboardUnlocked) {
    batch.set(leaderboardRef, {
      uid,
      displayName: normalizedSettings.displayName,
      weekKey: gamification.currentWeekKey,
      weeklyPoints: Math.min(700, Math.max(0, Math.round(gamification.weeklyPoints))),
      totalPoints: Math.min(500000, Math.max(0, Math.round(gamification.totalPoints))),
      currentStreak: Math.min(3650, Math.max(0, Math.round(gamification.currentStreak))),
      rankTier: gamification.rankTier,
      leaderboardUnlocked: true,
      optedIn: true,
      updatedAt: serverTimestamp(),
    });
  } else {
    const lbSnap = await getDoc(leaderboardRef);
    if (lbSnap.exists()) {
      batch.update(leaderboardRef, {
        displayName: normalizedSettings.displayName,
        optedIn: false,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publicProfiles/${nextUsername || uid}`);
  }

  // Synchronize incoming /follows edges after locking publicProfiles so private stats
  // are protected immediately even if a follow-edge batch encounters a transient error.
  if (nextUsername && hadExistingProfile) {
    const shouldHideStaleEdges = !normalizedSettings.isPublic;
    const shouldRestoreEdges = normalizedSettings.isPublic && !previousIsPublic;
    if (shouldHideStaleEdges || shouldRestoreEdges) {
      try {
        await syncIncomingFollowEdgesVisibility(
          nextUsername,
          uid,
          normalizedSettings.isPublic
        );
      } catch (followSyncErr) {
        console.warn(
          '[ExactRun Privacy] Follow-edge visibility sync deferred:',
          followSyncErr
        );
      }
    }
  }

  return normalizedSettings;
}

async function syncIncomingFollowEdgesVisibility(
  targetUsername: string,
  targetOwnerId: string,
  nextIsPublic: boolean
): Promise<void> {
  const followsCol = collection(db, 'follows');
  const q = nextIsPublic
    ? query(
        followsCol,
        where('targetUsername', '==', targetUsername),
        where('targetOwnerId', '==', targetOwnerId)
      )
    : query(
        followsCol,
        where('targetUsername', '==', targetUsername),
        where('isTargetPublic', '==', true)
      );

  const snap = await getDocs(q);
  if (snap.empty) return;

  const updates: Array<{
    ref: (typeof snap.docs)[number]['ref'];
    patch: { isTargetPublic: boolean; targetOwnerId?: string };
  }> = [];

  for (const d of snap.docs) {
    const data = d.data();
    const patch = computeFollowEdgeVisibilityPatch(
      {
        isTargetPublic: data.isTargetPublic === true,
        targetOwnerId: typeof data.targetOwnerId === 'string' ? data.targetOwnerId : null,
      },
      nextIsPublic,
      targetOwnerId
    );
    if (patch) {
      updates.push({ ref: d.ref, patch });
    }
  }

  for (let i = 0; i < updates.length; i += FOLLOW_VISIBILITY_BATCH_LIMIT) {
    const chunk = updates.slice(i, i + FOLLOW_VISIBILITY_BATCH_LIMIT);
    const b = writeBatch(db);
    for (const item of chunk) {
      b.update(item.ref, item.patch);
    }
    await b.commit();
  }
}

/**
 * Updates ONLY the privacy-filtered `stats` snapshot on an existing public profile
 * owned by `uid` (for example after a run holding a PB is deleted). Never modifies
 * `isPublic` or any privacy toggle, and returns cleanly if offline or private.
 */
export async function refreshPublicProfileStatsIfPublic(params: {
  uid: string;
  privacy: AthletePrivacySettings;
  runs: RunRecord[];
  personalBests: PersonalBestSummary;
  gamification: GamificationState;
  referenceDateKey?: string;
}): Promise<void> {
  const { uid, privacy, runs, personalBests, gamification, referenceDateKey } = params;
  if (!uid || !privacy.isPublic || !privacy.username || !USERNAME_REGEX.test(privacy.username)) {
    return;
  }
  const profileRef = doc(db, 'publicProfiles', privacy.username);
  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) return;
    const data = snap.data();
    if (data?.ownerId !== uid || data?.isPublic !== true) return;

    const effectivePrivacy: AthletePrivacySettings = {
      ...DEFAULT_ATHLETE_PRIVACY,
      ...privacy,
      isPublic: true,
      showDistance: data.showDistance !== false,
      showRuns: data.showRuns !== false,
      showPBs: data.showPBs !== false,
      showSummaries: data.showSummaries !== false,
      showAchievements: data.showAchievements !== false,
    };

    const stats = buildPublicProfileStats(
      effectivePrivacy,
      runs,
      personalBests,
      gamification,
      referenceDateKey
    );
    const cleanStats: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(stats)) {
      if (v !== undefined) {
        cleanStats[k] = v;
      }
    }

    await updateDoc(profileRef, {
      stats: cleanStats,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('[ExactRun Sync] Public profile PB stats refresh deferred:', err);
  }
}

export async function fetchPublicAthleteProfile(
  rawUsername: string,
  currentUid?: string | null
): Promise<PublicAthleteProfile | null> {
  const normalized = normalizeUsername(rawUsername);
  if (!USERNAME_REGEX.test(normalized)) return null;
  try {
    const snap = await getDoc(doc(db, 'publicProfiles', normalized));
    if (!snap.exists()) return null;
    const raw = snap.data() as Record<string, unknown>;
    if (
      !isProfileAccessibleToViewer(
        {
          isPublic: raw.isPublic === true,
          ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : '',
        },
        currentUid
      )
    ) {
      return null;
    }
    return stripInternalPublicProfile(raw, normalized, currentUid);
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'permission-denied') {
      // Private profile or not allowed to view
      return null;
    }
    handleFirestoreError(error, OperationType.GET, `publicProfiles/${normalized}`);
  }
}

export async function searchPublicAthletesByUsername(
  rawPrefix: string,
  currentUid?: string | null
): Promise<PublicAthleteProfile[]> {
  const prefix = normalizeUsername(rawPrefix);
  const colRef = collection(db, 'publicProfiles');
  try {
    const q = prefix
      ? query(
          colRef,
          where('isPublic', '==', true),
          orderBy('username'),
          startAt(prefix),
          endAt(`${prefix}\uf8ff`),
          limit(15)
        )
      : query(colRef, where('isPublic', '==', true), limit(15));
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      stripInternalPublicProfile(d.data() as Record<string, unknown>, d.id, currentUid)
    );
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'failed-precondition') {
      // Fallback when composite index (isPublic + username) isn't provisioned yet
      try {
        const fallbackQ = query(colRef, where('isPublic', '==', true), limit(50));
        const fallbackSnap = await getDocs(fallbackQ);
        return fallbackSnap.docs
          .map((d) =>
            stripInternalPublicProfile(d.data() as Record<string, unknown>, d.id, currentUid)
          )
          .filter((p) => !prefix || p.username.startsWith(prefix))
          .slice(0, 15);
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, 'publicProfiles');
      }
    }
    handleFirestoreError(error, OperationType.LIST, 'publicProfiles');
  }
}

export async function checkIsFollowing(
  followerUsername: string,
  targetUsername: string
): Promise<boolean> {
  const a = normalizeUsername(followerUsername);
  const b = normalizeUsername(targetUsername);
  if (!USERNAME_REGEX.test(a) || !USERNAME_REGEX.test(b) || a === b) return false;
  try {
    const snap = await getDoc(doc(db, 'follows', buildFollowEdgeId(a, b)));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function followAthlete(params: {
  uid: string;
  myUsername: string;
  myDisplayName: string;
  target: PublicAthleteProfile;
}): Promise<void> {
  const follower = normalizeUsername(params.myUsername);
  const target = normalizeUsername(params.target.username);
  if (!USERNAME_REGEX.test(follower)) {
    throw new Error('Claim your own username in Profile before following other athletes.');
  }
  if (!USERNAME_REGEX.test(target) || follower === target) {
    throw new Error('You cannot follow your own profile.');
  }
  if (!params.target.isPublic) {
    throw new Error('This athlete profile is private.');
  }

  const followId = buildFollowEdgeId(follower, target);
  const followRef = doc(db, 'follows', followId);
  const targetRef = doc(db, 'publicProfiles', target);
  const [existing, targetSnap] = await Promise.all([getDoc(followRef), getDoc(targetRef)]);
  if (existing.exists()) return;
  if (!targetSnap.exists() || targetSnap.data()?.isPublic !== true) {
    throw new Error('This athlete profile is private.');
  }
  const rawTargetOwnerId = targetSnap.data()?.ownerId;
  const targetOwnerId =
    typeof rawTargetOwnerId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(rawTargetOwnerId)
      ? rawTargetOwnerId
      : '';

  const batch = writeBatch(db);
  batch.set(followRef, {
    id: followId,
    followerUsername: follower,
    followerOwnerId: params.uid,
    followerDisplayName: sanitizeDisplayName(params.myDisplayName, 'Runner'),
    targetUsername: target,
    targetDisplayName: sanitizeDisplayName(params.target.displayName, 'Runner'),
    ...(targetOwnerId ? { targetOwnerId } : {}),
    isTargetPublic: true,
    createdAt: serverTimestamp(),
  });
  batch.update(targetRef, {
    followerCount: increment(1),
    lastFollowEventId: followId,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'publicProfiles', follower), {
    followingCount: increment(1),
    lastFollowingEventId: followId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function unfollowAthlete(params: {
  myUsername: string;
  targetUsername: string;
}): Promise<void> {
  const follower = normalizeUsername(params.myUsername);
  const target = normalizeUsername(params.targetUsername);
  if (!USERNAME_REGEX.test(follower) || !USERNAME_REGEX.test(target) || follower === target) {
    return;
  }

  const followId = buildFollowEdgeId(follower, target);
  const followRef = doc(db, 'follows', followId);
  const existing = await getDoc(followRef);
  if (!existing.exists()) return;

  const batch = writeBatch(db);
  batch.delete(followRef);
  const targetSnap = await getDoc(doc(db, 'publicProfiles', target));
  if (targetSnap.exists()) {
    batch.update(doc(db, 'publicProfiles', target), {
      followerCount: increment(-1),
      lastFollowEventId: followId,
      updatedAt: serverTimestamp(),
    });
  }
  const followerSnap = await getDoc(doc(db, 'publicProfiles', follower));
  if (followerSnap.exists()) {
    batch.update(doc(db, 'publicProfiles', follower), {
      followingCount: increment(-1),
      lastFollowingEventId: followId,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `follows/${followId}`);
  }
}

export async function fetchFollowersList(
  targetUsername: string,
  currentUid?: string | null
): Promise<FollowSummaryItem[]> {
  const target = normalizeUsername(targetUsername);
  if (!USERNAME_REGEX.test(target)) return [];
  try {
    const profileSnap = await getDoc(doc(db, 'publicProfiles', target));
    if (!profileSnap.exists()) return [];
    const profileData = profileSnap.data();
    if (
      !isProfileAccessibleToViewer(
        {
          isPublic: profileData.isPublic === true,
          ownerId: typeof profileData.ownerId === 'string' ? profileData.ownerId : '',
        },
        currentUid
      )
    ) {
      return [];
    }

    const q =
      profileData.isPublic === true
        ? query(
            collection(db, 'follows'),
            where('targetUsername', '==', target),
            where('isTargetPublic', '==', true),
            limit(50)
          )
        : query(
            collection(db, 'follows'),
            where('targetUsername', '==', target),
            where('targetOwnerId', '==', currentUid),
            limit(50)
          );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        username: String(data.followerUsername || ''),
        displayName: sanitizeDisplayName(String(data.followerDisplayName || 'Runner')),
        isPublic: true,
      };
    });
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'permission-denied') {
      return [];
    }
    console.warn('Could not load followers list:', error);
    return [];
  }
}

export async function fetchFollowingList(
  followerUsername: string,
  onlyPublic = false,
  currentUid?: string | null
): Promise<FollowSummaryItem[]> {
  const follower = normalizeUsername(followerUsername);
  if (!USERNAME_REGEX.test(follower)) return [];
  const enforcePublicOnly = onlyPublic || !currentUid;
  try {
    const q = enforcePublicOnly
      ? query(
          collection(db, 'follows'),
          where('followerUsername', '==', follower),
          where('isTargetPublic', '==', true),
          limit(50)
        )
      : query(
          collection(db, 'follows'),
          where('followerUsername', '==', follower),
          where('followerOwnerId', '==', currentUid),
          limit(50)
        );
    const snap = await getDocs(q);
    const rawItems = snap.docs.map((d) => {
      const data = d.data();
      return {
        username: String(data.targetUsername || ''),
        targetUsername: String(data.targetUsername || ''),
        displayName: sanitizeDisplayName(String(data.targetDisplayName || 'Runner')),
        isTargetPublic: data.isTargetPublic === true,
        isPublic: data.isTargetPublic === true,
      };
    });

    if (!enforcePublicOnly) {
      return rawItems.map(({ username, displayName, isPublic }) => ({
        username,
        displayName,
        isPublic,
      }));
    }

    // Defense-in-depth: confirm each followed profile is still public so a stale
    // follow edge never exposes a private profile in another athlete's list.
    const uniqueTargets = Array.from(
      new Set(rawItems.map((item) => normalizeUsername(item.targetUsername)).filter(Boolean))
    );
    const checks = await Promise.all(
      uniqueTargets.map(async (targetName) => {
        try {
          const profile = await fetchPublicAthleteProfile(targetName, currentUid);
          return profile && profile.isPublic ? targetName : null;
        } catch {
          return null;
        }
      })
    );
    const publicUsernames = new Set(
      checks.filter((name): name is string => Boolean(name))
    );
    return filterPublicVisibleFollowEdges(rawItems, publicUsernames).map(
      ({ username, displayName, isPublic }) => ({
        username,
        displayName,
        isPublic,
      })
    );
  } catch (error) {
    console.warn('Could not load following list:', error);
    return [];
  }
}

/**
 * Strictly real opted-in runners only — zero bots or fabricated rankings.
 */
export async function fetchOptInCommunityLeaderboard(
  currentWeekKey: string,
  currentUid: string | null
): Promise<LeaderboardEntry[]> {
  const mapSnap = (docs: Array<{ id: string; data: () => Record<string, unknown> }>): LeaderboardEntry[] => {
    const rows: LeaderboardEntry[] = [];
    for (const d of docs) {
      const data = d.data();
      // Strictly require explicit opt-in for the Phase 3 Community Leaderboard
      if (data.optedIn !== true) continue;
      if (!VALID_RANK_TIERS.includes(data.rankTier as RankTier)) continue;
      const isCurrentWeek = data.weekKey === currentWeekKey;
      rows.push({
        uid: d.id,
        displayName: sanitizeDisplayName(String(data.displayName || 'Runner')),
        weekKey: String(data.weekKey || currentWeekKey),
        weeklyPoints: isCurrentWeek ? Math.max(0, Number(data.weeklyPoints) || 0) : 0,
        totalPoints: Math.max(0, Number(data.totalPoints) || 0),
        currentStreak: Math.max(0, Number(data.currentStreak) || 0),
        rankTier: data.rankTier as RankTier,
        isSelf: Boolean(currentUid && d.id === currentUid),
      });
    }
    rows.sort((a, b) => b.weeklyPoints - a.weeklyPoints || b.totalPoints - a.totalPoints);
    return rows;
  };

  try {
    const q = query(
      collection(db, 'leaderboard'),
      where('leaderboardUnlocked', '==', true),
      where('optedIn', '==', true),
      where('weeklyPoints', '>=', 0),
      where('weeklyPoints', '<=', 700),
      limit(50)
    );
    const snap = await getDocs(q);
    return mapSnap(snap.docs);
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'failed-precondition') {
      try {
        const fallbackQ = query(
          collection(db, 'leaderboard'),
          where('leaderboardUnlocked', '==', true),
          where('weeklyPoints', '>=', 0),
          where('weeklyPoints', '<=', 700),
          limit(100)
        );
        const fallbackSnap = await getDocs(fallbackQ);
        return mapSnap(fallbackSnap.docs);
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, 'leaderboard');
      }
    }
    handleFirestoreError(error, OperationType.LIST, 'leaderboard');
  }
}

export async function fetchCloudCustomWorkouts(uid: string): Promise<CustomWorkout[]> {
  if (!uid) return [];
  try {
    const q = query(
      collection(db, 'users', uid, 'customWorkouts'),
      where('ownerId', '==', uid),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const w = d.data();
      return {
        id: d.id,
        title: String(w.title || 'Custom Workout'),
        category: w.category as CustomWorkout['category'],
        rounds: Number(w.rounds) || 4,
        workValue: Number(w.workValue) || 400,
        workUnit: w.workUnit === 'seconds' ? 'seconds' : 'meters',
        recoveryValue: Number(w.recoveryValue) || 60,
        recoveryUnit: w.recoveryUnit === 'meters' ? 'meters' : 'seconds',
        targetPaceSecPerKm:
          typeof w.targetPaceSecPerKm === 'number' ? w.targetPaceSecPerKm : null,
        warmupMin: Number(w.warmupMin) || 0,
        cooldownMin: Number(w.cooldownMin) || 0,
        notes: String(w.notes || ''),
        createdAtIso: String(w.createdAtIso || new Date().toISOString()),
        updatedAtIso: String(w.updatedAtIso || new Date().toISOString()),
      };
    });
  } catch (error) {
    console.warn('Could not fetch cloud custom workouts:', error);
    return [];
  }
}

export async function saveCloudCustomWorkout(
  uid: string,
  workout: CustomWorkout
): Promise<void> {
  if (!uid) return;
  const userRef = doc(db, 'users', uid);
  const wRef = doc(db, 'users', uid, 'customWorkouts', workout.id);
  const [userSnap, existingSnap] = await Promise.all([getDoc(userRef), getDoc(wRef)]);
  const batch = writeBatch(db);
  if (!userSnap.exists()) {
    batch.set(userRef, {
      uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastSyncAt: serverTimestamp(),
    });
  }
  const payload = {
    id: workout.id,
    ownerId: uid,
    title: workout.title.slice(0, 60),
    category: workout.category,
    rounds: workout.rounds,
    workValue: workout.workValue,
    workUnit: workout.workUnit,
    recoveryValue: workout.recoveryValue,
    recoveryUnit: workout.recoveryUnit,
    targetPaceSecPerKm: workout.targetPaceSecPerKm ?? null,
    warmupMin: workout.warmupMin,
    cooldownMin: workout.cooldownMin,
    notes: workout.notes.slice(0, 240),
    createdAtIso: workout.createdAtIso,
    updatedAtIso: workout.updatedAtIso,
    updatedAt: serverTimestamp(),
  };
  if (existingSnap.exists()) {
    batch.update(wRef, {
      ...payload,
      createdAt: existingSnap.data()?.createdAt || serverTimestamp(),
    });
  } else {
    batch.set(wRef, {
      ...payload,
      createdAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/customWorkouts/${workout.id}`);
  }
}

export async function deleteCloudCustomWorkout(
  uid: string,
  workoutId: string
): Promise<void> {
  if (!uid || !workoutId) return;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customWorkouts', workoutId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/customWorkouts/${workoutId}`);
  }
}

// Keep unused imports clean if needed
export { setDoc };
