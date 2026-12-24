import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Flame,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Target,
  Trophy,
  Users,
  WifiOff,
} from 'lucide-react';
import type {
  PublicAthleteProfile,
  ShareableAchievementPayload,
} from '../types/community';
import type {
  GamificationState,
  LeaderboardEntry,
  RunRecord,
} from '../types/run';
import {
  computeAchievementBadges,
  computePersonalMilestones,
  computeWeeklyChallenges,
  normalizeUsername,
} from '../utils/community';
import {
  fetchOptInCommunityLeaderboard,
  searchPublicAthletesByUsername,
} from '../utils/communityCloud';
import type { PersonalBestSummary } from '../utils/personalBests';
import { AchievementShareModal } from './AchievementShareModal';
import { AthleteProfileView } from './AthleteProfileView';
import {
  Button,
  Card,
  EmptyState,
  InfoChip,
  Input,
  LoadingState,
  SectionHeader,
  StatusBadge,
} from './ui';

interface CommunityHubSectionProps {
  mode: 'community' | 'athletes';
  runs: RunRecord[];
  personalBests: PersonalBestSummary;
  gamification: GamificationState;
  currentUid: string | null;
  myUsername: string | null;
  myDisplayName: string;
  todayDateKey: string;
  onOpenPrivacySettings?: () => void;
}

export function CommunityHubSection({
  mode,
  runs,
  personalBests,
  gamification,
  currentUid,
  myUsername,
  myDisplayName,
  todayDateKey,
  onOpenPrivacySettings,
}: CommunityHubSectionProps) {
  const [sharePayload, setSharePayload] = useState<ShareableAchievementPayload | null>(null);
  const [selectedAthlete, setSelectedAthlete] = useState<string | null>(null);

  // Real opt-in community leaderboard state (strictly zero bots)
  const [realBoard, setRealBoard] = useState<LeaderboardEntry[]>([]);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);

  // Athlete search state
  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<PublicAthleteProfile[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const challenges = useMemo(
    () => computeWeeklyChallenges(runs, todayDateKey),
    [runs, todayDateKey]
  );
  const badges = useMemo(
    () => computeAchievementBadges(runs, personalBests, gamification),
    [runs, personalBests, gamification]
  );
  const milestones = useMemo(
    () => computePersonalMilestones(runs, personalBests, gamification),
    [runs, personalBests, gamification]
  );

  const unlockedCount = badges.filter((b) => b.unlocked).length;

  const loadOptInBoard = useCallback(async () => {
    if (!currentUid || isOffline) {
      setRealBoard([]);
      return;
    }
    setBoardLoading(true);
    setBoardError(null);
    try {
      const rows = await fetchOptInCommunityLeaderboard(
        gamification.currentWeekKey,
        currentUid
      );
      setRealBoard(rows);
    } catch {
      setBoardError('Unable to load the opt-in community leaderboard right now.');
    } finally {
      setBoardLoading(false);
    }
  }, [currentUid, gamification.currentWeekKey, isOffline]);

  useEffect(() => {
    if (mode === 'community') {
      void loadOptInBoard();
    }
  }, [mode, loadOptInBoard]);

  const runAthleteSearch = useCallback(
    async (rawQuery: string) => {
      if (!currentUid || isOffline) {
        setSearchResults([]);
        setHasSearched(true);
        return;
      }
      setSearchLoading(true);
      setSearchError(null);
      setHasSearched(true);
      try {
        const list = await searchPublicAthletesByUsername(rawQuery, currentUid);
        setSearchResults(list);
      } catch {
        setSearchError('Could not search public athletes right now.');
      } finally {
        setSearchLoading(false);
      }
    },
    [currentUid, isOffline]
  );

  useEffect(() => {
    if (mode === 'athletes' && currentUid && !isOffline && !hasSearched) {
      void runAthleteSearch('');
    }
  }, [mode, currentUid, isOffline, hasSearched, runAthleteSearch]);

  if (mode === 'athletes') {
    return (
      <div className="space-y-4">
        <Card padding="md" className="space-y-4 sm:p-5">
          <SectionHeader
            title="Find Public Athletes"
            description="Search strictly by @username. Private profiles never appear here."
            action={
              onOpenPrivacySettings && (
                <Button variant="outline" size="sm" onClick={onOpenPrivacySettings}>
                  My Privacy
                </Button>
              )
            }
          />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runAthleteSearch(searchInput);
            }}
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
          >
            <div className="min-w-0 flex-1">
              <Input
                id="athlete-search"
                label="Search Username"
                placeholder="e.g. maya_runs"
                value={searchInput}
                onChange={(e) => setSearchInput(normalizeUsername(e.target.value))}
                maxLength={20}
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!currentUid || isOffline || searchLoading}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              Search
            </Button>
          </form>

          {!currentUid && (
            <EmptyState
              icon={<ShieldCheck className="h-6 w-6" />}
              title="Sign in to browse athletes"
              description="Athlete search requires a signed-in ExactRun account to enforce privacy rules."
            />
          )}

          {currentUid && isOffline && (
            <EmptyState
              icon={<WifiOff className="h-6 w-6" />}
              title="You are offline"
              description="Reconnect to search public athlete profiles."
            />
          )}

          {currentUid && !isOffline && searchLoading && (
            <LoadingState label="Searching public athletes..." />
          )}

          {currentUid && !isOffline && searchError && (
            <EmptyState
              icon={<AlertCircle className="h-6 w-6 text-er-error-fg" />}
              title="Search unavailable"
              description={searchError}
              action={
                <Button variant="outline" size="sm" onClick={() => void runAthleteSearch(searchInput)}>
                  Retry
                </Button>
              }
            />
          )}

          {currentUid &&
            !isOffline &&
            !searchLoading &&
            !searchError &&
            hasSearched &&
            searchResults.length === 0 && (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="No matching public athletes"
                description={
                  searchInput
                    ? `No public profile starts with "@${searchInput}".`
                    : 'No runners have enabled Public Profile yet. You can be the first in Profile settings.'
                }
              />
            )}

          {currentUid && !isOffline && !searchLoading && !searchError && searchResults.length > 0 && (
            <div className="divide-y divide-er-divider rounded-er-md border border-er-border bg-er-surface">
              {searchResults.map((athlete) => (
                <button
                  key={athlete.username}
                  type="button"
                  onClick={() => setSelectedAthlete(athlete.username)}
                  className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-er-surface-alt"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-bold text-er-primary">
                        {athlete.displayName}
                      </span>
                      {athlete.isSelf && <StatusBadge tone="brand">You</StatusBadge>}
                    </div>
                    <div className="font-mono text-xs text-er-muted">@{athlete.username}</div>
                    {athlete.bio && (
                      <p className="mt-0.5 truncate text-xs text-er-secondary">{athlete.bio}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-xs font-bold tabular-nums text-er-primary">
                      {athlete.followerCount}
                    </div>
                    <div className="er-caption">followers</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          <p className="flex items-center gap-1.5 text-[11px] text-er-muted">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
            Direct messaging and live location sharing are intentionally disabled for runner safety.
          </p>
        </Card>

        {selectedAthlete && (
          <AthleteProfileView
            username={selectedAthlete}
            currentUid={currentUid}
            myUsername={myUsername}
            myDisplayName={myDisplayName}
            onSelectUsername={(next) => setSelectedAthlete(next)}
            onClose={() => setSelectedAthlete(null)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Weekly Challenges */}
      <Card padding="md" className="space-y-4 sm:p-5">
        <SectionHeader
          title="Weekly Running Challenges"
          description="Calculated automatically from your real Monday–Sunday saved runs."
          action={
            <InfoChip tone="brand" tabular>
              {challenges.filter((c) => c.completed).length}/{challenges.length} done
            </InfoChip>
          }
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {challenges.map((ch) => (
            <Card key={ch.id} variant="muted" padding="sm" className="space-y-2.5 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-er-primary">
                    {ch.completed ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
                    ) : (
                      <Target className="h-4 w-4 shrink-0 text-er-muted" aria-hidden="true" />
                    )}
                    <span className="truncate">{ch.title}</span>
                  </div>
                  <p className="er-caption mt-0.5 leading-snug">{ch.description}</p>
                </div>
                {ch.completed && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Share ${ch.title}`}
                    onClick={() =>
                      setSharePayload({
                        kind: 'challenge',
                        title: ch.title,
                        subtitle: ch.description,
                        metricLabel: 'Weekly Target Cleared',
                        metricValue: `${ch.current} / ${ch.target} ${ch.unit}`,
                        badgeTag: 'Challenge',
                      })
                    }
                  >
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between font-mono text-xs tabular-nums">
                  <span className="font-semibold text-er-primary">
                    {ch.current} / {ch.target} {ch.unit}
                  </span>
                  <span className="text-er-muted">{ch.progressPct}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-er-surface-muted">
                  <div
                    className={`h-full rounded-full transition-all ${
                      ch.completed ? 'bg-er-brand' : 'bg-er-brand/70'
                    }`}
                    style={{ width: `${ch.progressPct}%` }}
                  />
                </div>
              </div>
            </Card>
          ))}
        </div>
      </Card>

      {/* Personal Milestones */}
      <Card padding="md" className="space-y-3 sm:p-5">
        <SectionHeader
          title="Personal Milestones"
          description="Your real lifetime progression highlights."
        />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {milestones.map((ms) => (
            <Card key={ms.id} variant="muted" padding="sm" className="space-y-1.5">
              <div className="er-caption">{ms.label}</div>
              <div className="font-mono text-lg font-bold tabular-nums text-er-primary">
                {ms.valueLabel}
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] text-er-muted">{ms.detail}</span>
                {ms.achieved && (
                  <button
                    type="button"
                    aria-label={`Share ${ms.label}`}
                    onClick={() =>
                      setSharePayload({
                        kind: 'milestone',
                        title: ms.label,
                        subtitle: ms.detail,
                        metricLabel: 'ExactRun Milestone',
                        metricValue: ms.valueLabel,
                        badgeTag: 'Milestone',
                      })
                    }
                    className="shrink-0 rounded-er-sm p-1 text-er-muted hover:bg-er-surface-muted hover:text-er-primary"
                  >
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </Card>
          ))}
        </div>
      </Card>

      {/* Achievement Badges */}
      <Card padding="md" className="space-y-4 sm:p-5">
        <SectionHeader
          title="Achievement Badges"
          description="Distance, consistency, speed, and milestone honors."
          action={
            <InfoChip tone="success" tabular>
              {unlockedCount}/{badges.length} unlocked
            </InfoChip>
          }
        />

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {badges.map((badge) => (
            <Card
              key={badge.id}
              variant={badge.unlocked ? 'default' : 'muted'}
              padding="sm"
              className={`flex items-start justify-between gap-3 p-3.5 ${
                badge.unlocked ? 'border-er-brand-border' : 'opacity-80'
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-er-md ${
                    badge.unlocked
                      ? 'bg-er-brand-soft text-er-brand-soft-fg'
                      : 'bg-er-surface-muted text-er-muted'
                  }`}
                >
                  <Award className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-er-primary">{badge.title}</span>
                    {badge.unlocked && <StatusBadge tone="success">Unlocked</StatusBadge>}
                  </div>
                  <p className="er-caption leading-snug">{badge.description}</p>
                  <div className="font-mono text-[11px] tabular-nums text-er-muted">
                    {badge.currentLabel} · Target {badge.thresholdLabel}
                  </div>
                </div>
              </div>

              {badge.unlocked && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Share ${badge.title} badge`}
                  onClick={() =>
                    setSharePayload({
                      kind: 'badge',
                      title: badge.title,
                      subtitle: badge.description,
                      metricLabel: badge.category.toUpperCase(),
                      metricValue: badge.thresholdLabel,
                      badgeTag: 'Badge',
                    })
                  }
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
            </Card>
          ))}
        </div>
      </Card>

      {/* Opt-In Real Community Leaderboard (ZERO Bots) */}
      <Card padding="md" className="space-y-4 sm:p-5">
        <SectionHeader
          title="Opt-In Community Leaderboard"
          description="Real ExactRun runners who explicitly opted in. No bots or fabricated entries."
          action={
            <div className="flex items-center gap-2">
              {onOpenPrivacySettings && (
                <Button variant="outline" size="sm" onClick={onOpenPrivacySettings}>
                  Opt-In Settings
                </Button>
              )}
              {currentUid && !isOffline && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Refresh opt-in leaderboard"
                  onClick={() => void loadOptInBoard()}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          }
        />

        {!currentUid && (
          <EmptyState
            icon={<Trophy className="h-6 w-6" />}
            title="Sign in to view real runners"
            description="Sign in with Google to view runners who opted into the live community standings."
          />
        )}

        {currentUid && isOffline && (
          <EmptyState
            icon={<WifiOff className="h-6 w-6" />}
            title="Offline"
            description="Connect to the internet to load the opt-in community leaderboard."
          />
        )}

        {currentUid && !isOffline && boardLoading && (
          <LoadingState label="Loading opt-in runners..." />
        )}

        {currentUid && !isOffline && boardError && (
          <EmptyState
            icon={<AlertCircle className="h-6 w-6 text-er-error-fg" />}
            title="Leaderboard unavailable"
            description={boardError}
          />
        )}

        {currentUid && !isOffline && !boardLoading && !boardError && realBoard.length === 0 && (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No opted-in runners yet"
            description="Unlock rankings and enable Community Leaderboard Opt-In in Profile settings to appear here."
          />
        )}

        {currentUid && !isOffline && !boardLoading && !boardError && realBoard.length > 0 && (
          <div className="divide-y divide-er-divider rounded-er-md border border-er-border bg-er-surface">
            {realBoard.map((entry, idx) => (
              <div
                key={entry.uid}
                className={`flex min-h-[56px] items-center justify-between gap-3 px-4 py-2.5 ${
                  entry.isSelf ? 'bg-er-brand-soft/45' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-6 shrink-0 text-center font-mono text-xs font-bold tabular-nums text-er-muted">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-er-primary">
                        {entry.displayName}
                      </span>
                      {entry.isSelf && <StatusBadge tone="brand">You</StatusBadge>}
                    </div>
                    <div className="er-caption flex items-center gap-2">
                      <span>{entry.rankTier}</span>
                      <span className="inline-flex items-center gap-0.5 tabular-nums">
                        <Flame className="h-3 w-3 text-er-warning-fg" aria-hidden="true" />
                        {entry.currentStreak}d
                      </span>
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-mono text-sm font-bold tabular-nums text-er-primary">
                    {entry.weeklyPoints} pts
                  </div>
                  <div className="er-caption tabular-nums">{entry.totalPoints} total</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {sharePayload && (
        <AchievementShareModal
          payload={sharePayload}
          onClose={() => setSharePayload(null)}
        />
      )}
    </div>
  );
}
