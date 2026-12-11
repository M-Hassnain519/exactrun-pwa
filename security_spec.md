# ExactRun Cloud Backup & Leaderboard Security Specification

## 1. Data Invariants
1. A run backup at `/users/{userId}/runs/{runId}` cannot be read, listed, created, updated, or deleted unless `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
2. Every `RunBackup` document must satisfy `ownerId == request.auth.uid`, `id == runId`, and valid parent `/users/{userId}` existence (`exists` or `existsAfter` in atomic batch).
3. `createdAt`, `ownerId`, `id`, `verifiedDistanceKm`, `pointsAwarded`, and `integritySeal` are immutable after creation; post-run updates may only modify `title`, `distanceKm`, `avgPaceSecPerKm`, `calories`, and `updatedAt`.
4. Weekly leaderboard entries at `/leaderboard/{userId}` contain strictly non-PII fields (`displayName`, `weekKey`, `weeklyPoints`, `totalPoints`, `currentStreak`, `rankTier` across the 9 sub-tiers Bronze 1–3 / Gold 1–3 / Platinum 1–3, `leaderboardUnlocked`, `updatedAt`), enforce `leaderboardUnlocked == true`, cap `weeklyPoints <= 700` (55/day run + 45/day rewarded ads * 7 days), and restrict writes strictly to `isOwner(userId)`.
5. Rewarded ad claims at `/users/{userId}/adClaims/{claimId}` are immutable once created (`update: false, delete: false`), require `ownerId == request.auth.uid`, enforce `pointsAwarded == 3` strictly, validate `dateKey`/`weekKey`/`mode`/`completionToken`/`integritySeal`, and enforce parent `/users/{userId}` existence.
6. All string fields (`title`, `dateIso`, `displayName`, `weekKey`, `dateKey`, `id`, `ownerId`, `completionToken`) and array fields (`splits`, `splits500m`, `route`) enforce strict `.size()` caps to prevent resource exhaustion.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Write**: `POST /users/u1/runs/run_1` with `auth: null`.
2. **Unverified Email**: `POST /users/u1/runs/run_1` with `email_verified: false`.
3. **Cross-User Read**: User `u2` reads `/users/u1/runs/run_1` or `/users/u1/adClaims/ad_1`.
4. **Cross-User List**: User `u2` queries `/users/u1/runs` or `/users/u1/adClaims` without owning `u1`.
5. **Owner Spoofing**: User `u1` creates `/users/u1/runs/run_1` or `/users/u1/adClaims/ad_1` with `ownerId: "u2"`.
6. **Shadow Field Injection**: User `u1` writes `/users/u1/runs/run_1`, `/users/u1/adClaims/ad_1`, or `/leaderboard/u1` with extra field `isAdmin: true` or `email`.
7. **Post-Run / Ad Points Inflation**: User `u1` updates `/users/u1/runs/run_1` modifying `pointsAwarded`, or writes `/users/u1/adClaims/ad_1` with `pointsAwarded: 500` (`!= 15`) or mutates an existing `adClaim`.
8. **Leaderboard Cap Spoofing**: User `u1` writes `/leaderboard/u1` with `weeklyPoints: 9999` (`> 700`) or `leaderboardUnlocked: false`.
9. **ID Poisoning**: User `u1` writes `/users/u1/runs/run$invalid..id` or a 500-char ID.
10. **String Overflow**: User `u1` updates `title` to a 5,000-character string (`> 80`) or `displayName > 40`.
11. **Unbounded Route Array**: User `u1` writes `route` with 10,000 entries (`> 5000`) or invalid element types.
12. **Orphaned Subcollection Write**: User `u1` writes `/users/u1/runs/run_1` or `/users/u1/adClaims/ad_1` without parent `/users/u1` existing or being created atomically.
