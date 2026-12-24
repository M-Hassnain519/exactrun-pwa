import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  Flame,
  Lock,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import type { FollowSummaryItem, PublicAthleteProfile } from '../types/community';
import {
  checkIsFollowing,
  fetchFollowersList,
  fetchFollowingList,
  fetchPublicAthleteProfile,
  followAthlete,
  unfollowAthlete,
} from '../utils/communityCloud';
import { formatPace } from '../utils/gpsAccuracyEngine';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  InfoChip,
  LoadingState,
  SegmentedControl,
  StatusBadge,
} from './ui';

interface AthleteProfileViewProps {
  username: string;
  currentUid: string | null;
  myUsername: string | null;
  myDisplayName: string;
  onSelectUsername?: (username: string) => void;
  onClose: () => void;
}

type ProfileTab = 'overview' | 'followers' | 'following';

export function AthleteProfileView({
  username,
  currentUid,
  myUsername,
  myDisplayName,
  onSelectUsername,
  onClose,
}: AthleteProfileViewProps) {
  const [profile, setProfile] = useState<PublicAthleteProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const [listItems, setListItems] = useState<FollowSummaryItem[]>([]);
  const [listLoading, setListLoading] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    setFollowError(null);
    setActiveTab('overview');
    try {
      const data = await fetchPublicAthleteProfile(username, currentUid);
      setProfile(data);
      if (data && myUsername && !data.isSelf) {
        const following = await checkIsFollowing(myUsername, data.username);
        setIsFollowing(following);
      } else {
        setIsFollowing(false);
      }
    } catch {
      setError('Could not load this athlete profile right now.');
    } finally {
      setLoading(false);
    }
  }, [username, currentUid, myUsername]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (!profile || activeTab === 'overview') return;
    let active = true;
    setListLoading(true);
    const loader =
      activeTab === 'followers'
        ? fetchFollowersList(profile.username, currentUid)
        : fetchFollowingList(profile.username, !profile.isSelf, currentUid);
    loader
      .then((rows) => {
        if (active) setListItems(rows);
      })
      .finally(() => {
        if (active) setListLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile, activeTab, currentUid]);

  const handleToggleFollow = async () => {
    if (!profile || !currentUid || !myUsername || profile.isSelf || followBusy) return;
    setFollowBusy(true);
    setFollowError(null);
    try {
      if (isFollowing) {
        await unfollowAthlete({ myUsername, targetUsername: profile.username });
        setIsFollowing(false);
        setProfile((prev) =>
          prev ? { ...prev, followerCount: Math.max(0, prev.followerCount - 1) } : prev
        );
      } else {
        await followAthlete({
          uid: currentUid,
          myUsername,
          myDisplayName,
          target: profile,
        });
        setIsFollowing(true);
        setProfile((prev) =>
          prev ? { ...prev, followerCount: prev.followerCount + 1 } : prev
        );
      }
    } catch (err) {
      setFollowError(err instanceof Error ? err.message : 'Unable to update follow status.');
    } finally {
      setFollowBusy(false);
    }
  };

  const canFollow = Boolean(currentUid && myUsername && profile && !profile.isSelf && profile.isPublic);

  return (
    <Dialog
      title={profile ? `@${profile.username}` : `@${username}`}
      subtitle={profile?.displayName || 'Athlete Profile'}
      icon={<Users className="h-5 w-5" />}
      maxWidth="lg"
      onClose={onClose}
      footer={
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      {loading && <LoadingState label="Loading athlete profile..." />}

      {!loading && error && (
        <EmptyState
          icon={<AlertCircle className="h-6 w-6 text-er-error-fg" />}
          title="Could not load profile"
          description={error}
          action={
            <Button variant="outline" size="sm" onClick={() => void loadProfile()}>
              Retry
            </Button>
          }
        />
      )}

      {!loading && !error && !profile && (
        <EmptyState
          icon={<Lock className="h-6 w-6" />}
          title="Profile private or unavailable"
          description="This athlete either has not created a profile or keeps their profile private."
        />
      )}

      {!loading && !error && profile && (
        <div className="space-y-4">
          {/* Header summary */}
          <Card variant="muted" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-er-primary">{profile.displayName}</h3>
                  {profile.isSelf && <StatusBadge tone="brand">You</StatusBadge>}
                  <StatusBadge tone={profile.isPublic ? 'success' : 'neutral'}>
                    {profile.isPublic ? 'Public' : 'Private'}
                  </StatusBadge>
                </div>
                <p className="font-mono text-xs text-er-muted">@{profile.username}</p>
                {profile.bio && (
                  <p className="mt-2 text-sm leading-relaxed text-er-secondary">{profile.bio}</p>
                )}
              </div>

              {canFollow && (
                <Button
                  variant={isFollowing ? 'outline' : 'primary'}
                  size="sm"
                  disabled={followBusy}
                  onClick={() => void handleToggleFollow()}
                >
                  {isFollowing ? (
                    <>
                      <UserCheck className="h-4 w-4" aria-hidden="true" />
                      {followBusy ? 'Updating...' : 'Following'}
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      {followBusy ? 'Updating...' : 'Follow'}
                    </>
                  )}
                </Button>
              )}
            </div>

            {!myUsername && currentUid && !profile.isSelf && (
              <p className="text-xs text-er-muted">
                Claim your own username in Profile to follow other athletes.
              </p>
            )}

            {followError && (
              <p className="text-xs font-medium text-er-error-fg" role="alert">
                {followError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setActiveTab('followers')}
                className="text-xs font-semibold text-er-primary hover:underline"
              >
                <span className="font-mono tabular-nums">{profile.followerCount}</span>{' '}
                <span className="text-er-muted">Followers</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('following')}
                className="text-xs font-semibold text-er-primary hover:underline"
              >
                <span className="font-mono tabular-nums">{profile.followingCount}</span>{' '}
                <span className="text-er-muted">Following</span>
              </button>
              {profile.stats.rankTier && profile.showAchievements && (
                <InfoChip tone="brand">{profile.stats.rankTier}</InfoChip>
              )}
            </div>
          </Card>

          <SegmentedControl<ProfileTab>
            ariaLabel="Athlete profile sections"
            value={activeTab}
            onChange={setActiveTab}
            fullWidth
            size="sm"
            options={[
              { value: 'overview', label: 'Stats' },
              { value: 'followers', label: `Followers (${profile.followerCount})` },
              { value: 'following', label: `Following (${profile.followingCount})` },
            ]}
          />

          {activeTab === 'overview' && (
            <div className="space-y-3">
              {!profile.isPublic && (
                <Card variant="muted" padding="md" className="flex items-start gap-2.5 text-xs text-er-secondary">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-er-muted" aria-hidden="true" />
                  <span>
                    Your profile is currently private. Other runners cannot search or view it until
                    you turn on Public Profile in settings.
                  </span>
                </Card>
              )}

              {profile.isPublic && (
                <>
                  {(profile.showDistance || profile.showRuns) && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {profile.showDistance && (
                        <Card variant="muted" padding="sm">
                          <div className="er-caption">Distance</div>
                          <div className="mt-1 font-mono text-base font-bold tabular-nums text-er-primary">
                            {(profile.stats.totalDistanceKm ?? 0).toFixed(1)} km
                          </div>
                        </Card>
                      )}
                      {profile.showDistance && (
                        <Card variant="muted" padding="sm">
                          <div className="er-caption">Longest</div>
                          <div className="mt-1 font-mono text-base font-bold tabular-nums text-er-primary">
                            {profile.stats.longestRunKm
                              ? `${profile.stats.longestRunKm.toFixed(2)} km`
                              : '--'}
                          </div>
                        </Card>
                      )}
                      {profile.showRuns && (
                        <Card variant="muted" padding="sm">
                          <div className="er-caption">Runs</div>
                          <div className="mt-1 font-mono text-base font-bold tabular-nums text-er-primary">
                            {profile.stats.totalRuns ?? 0}
                          </div>
                        </Card>
                      )}
                      {profile.showRuns && (
                        <Card variant="muted" padding="sm">
                          <div className="er-caption flex items-center gap-1">
                            <Flame className="h-3 w-3 text-er-warning-fg" aria-hidden="true" />
                            Streak
                          </div>
                          <div className="mt-1 font-mono text-base font-bold tabular-nums text-er-primary">
                            {profile.stats.currentStreakDays ?? 0}d
                          </div>
                        </Card>
                      )}
                    </div>
                  )}

                  {profile.showSummaries && (
                    <Card variant="muted" padding="md" className="space-y-2">
                      <div className="er-label text-er-muted">Weekly &amp; Monthly Summary</div>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <div className="er-caption">This Week</div>
                          <div className="font-mono font-bold tabular-nums text-er-primary">
                            {(profile.stats.weeklyDistanceKm ?? 0).toFixed(1)} km ·{' '}
                            {profile.stats.weeklyRunsCount ?? 0} runs
                          </div>
                        </div>
                        <div>
                          <div className="er-caption">This Month</div>
                          <div className="font-mono font-bold tabular-nums text-er-primary">
                            {(profile.stats.monthlyDistanceKm ?? 0).toFixed(1)} km ·{' '}
                            {profile.stats.monthlyRunsCount ?? 0} runs
                          </div>
                        </div>
                      </div>
                    </Card>
                  )}

                  {profile.showPBs && (
                    <Card variant="muted" padding="md" className="space-y-2">
                      <div className="er-label text-er-muted">Personal Bests</div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-er-sm border border-er-border bg-er-surface p-2">
                          <div className="er-caption">1 km</div>
                          <div className="font-mono text-xs font-bold tabular-nums text-er-primary">
                            {profile.stats.best1kmSec ? formatPace(profile.stats.best1kmSec) : '--'}
                          </div>
                        </div>
                        <div className="rounded-er-sm border border-er-border bg-er-surface p-2">
                          <div className="er-caption">2 km</div>
                          <div className="font-mono text-xs font-bold tabular-nums text-er-primary">
                            {profile.stats.best2kmSec ? formatPace(profile.stats.best2kmSec) : '--'}
                          </div>
                        </div>
                        <div className="rounded-er-sm border border-er-border bg-er-surface p-2">
                          <div className="er-caption">5 km</div>
                          <div className="font-mono text-xs font-bold tabular-nums text-er-primary">
                            {profile.stats.best5kmSec ? formatPace(profile.stats.best5kmSec) : '--'}
                          </div>
                        </div>
                      </div>
                    </Card>
                  )}

                  {profile.showAchievements && (
                    <Card variant="muted" padding="md" className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-er-primary">
                        <Award className="h-4 w-4 text-er-brand-soft-fg" aria-hidden="true" />
                        Unlocked Badges ({profile.stats.unlockedBadgeIds?.length ?? 0})
                      </div>
                      {profile.stats.unlockedBadgeIds && profile.stats.unlockedBadgeIds.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {profile.stats.unlockedBadgeIds.map((badgeId) => (
                            <InfoChip key={badgeId} tone="success">
                              {badgeId.replace(/_/g, ' ')}
                            </InfoChip>
                          ))}
                        </div>
                      ) : (
                        <p className="er-caption">No badges unlocked yet.</p>
                      )}
                    </Card>
                  )}

                  {!profile.showDistance &&
                    !profile.showRuns &&
                    !profile.showPBs &&
                    !profile.showSummaries &&
                    !profile.showAchievements && (
                      <EmptyState
                        icon={<ShieldCheck className="h-5 w-5" />}
                        title="Stats hidden by athlete"
                        description="This runner keeps their individual running metrics private."
                      />
                    )}
                </>
              )}

              <p className="flex items-center gap-1.5 text-[11px] text-er-muted">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
                ExactRun never shares email, phone, account IDs, GPS routes, or home locations.
              </p>
            </div>
          )}

          {(activeTab === 'followers' || activeTab === 'following') && (
            <div className="space-y-2">
              {listLoading ? (
                <LoadingState label={`Loading ${activeTab}...`} />
              ) : listItems.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-5 w-5" />}
                  title={`No ${activeTab} yet`}
                  description={
                    activeTab === 'followers'
                      ? 'When athletes follow this profile, they will appear here.'
                      : 'Public athletes followed by this runner will appear here.'
                  }
                />
              ) : (
                <div className="divide-y divide-er-divider rounded-er-md border border-er-border bg-er-surface">
                  {listItems.map((item) => (
                    <button
                      key={item.username}
                      type="button"
                      onClick={() => onSelectUsername?.(item.username)}
                      className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-er-surface-alt"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-er-primary">
                          {item.displayName}
                        </div>
                        <div className="font-mono text-xs text-er-muted">@{item.username}</div>
                      </div>
                      <StatusBadge tone="neutral">View</StatusBadge>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
