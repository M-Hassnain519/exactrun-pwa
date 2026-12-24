import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Lock,
  Save,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { AthletePrivacySettings } from '../types/community';
import {
  DEFAULT_ATHLETE_PRIVACY,
  normalizeUsername,
  validateUsername,
} from '../utils/community';
import { checkUsernameAvailable } from '../utils/communityCloud';
import { AthleteProfileView } from './AthleteProfileView';
import {
  Button,
  Card,
  Divider,
  Input,
  SectionHeader,
  StatusBadge,
  ToggleButton,
} from './ui';

interface PublicProfilePrivacyCardProps {
  settings: AthletePrivacySettings;
  currentUid: string | null;
  isSignedIn: boolean;
  isSaving?: boolean;
  onSave: (next: AthletePrivacySettings) => Promise<void> | void;
}

export function PublicProfilePrivacyCard({
  settings,
  currentUid,
  isSignedIn,
  isSaving = false,
  onSave,
}: PublicProfilePrivacyCardProps) {
  const [draft, setDraft] = useState<AthletePrivacySettings>(settings || DEFAULT_ATHLETE_PRIVACY);
  const [usernameInput, setUsernameInput] = useState<string>(settings?.username || '');
  const [availabilityMsg, setAvailabilityMsg] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    setDraft(settings || DEFAULT_ATHLETE_PRIVACY);
    setUsernameInput(settings?.username || '');
  }, [settings]);

  const handleCheckUsername = async () => {
    setAvailabilityMsg(null);
    const check = validateUsername(usernameInput);
    if (!check.valid) {
      setAvailabilityMsg({ tone: 'err', text: check.error });
      return;
    }
    if (!isSignedIn) {
      setAvailabilityMsg({
        tone: 'err',
        text: 'Sign in with Google to reserve your unique username in the cloud.',
      });
      return;
    }
    setChecking(true);
    try {
      const res = await checkUsernameAvailable(check.normalized, currentUid);
      setUsernameInput(res.normalized);
      if (res.available) {
        setAvailabilityMsg({ tone: 'ok', text: `@${res.normalized} is available.` });
      } else {
        setAvailabilityMsg({ tone: 'err', text: res.reason || 'Username already taken.' });
      }
    } catch {
      setAvailabilityMsg({ tone: 'err', text: 'Could not check username right now.' });
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSavedNotice(false);

    let cleanUsername: string | null = null;
    if (usernameInput.trim()) {
      const res = validateUsername(usernameInput);
      if (!res.valid) {
        setSaveError(res.error);
        return;
      }
      cleanUsername = res.normalized;
    } else if (draft.isPublic) {
      setSaveError('Claim a unique username before turning on Public Profile.');
      return;
    }

    try {
      await onSave({
        ...draft,
        username: cleanUsername,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save privacy settings.');
    }
  };

  const toggleField = (
    key:
      | 'isPublic'
      | 'showDistance'
      | 'showRuns'
      | 'showPBs'
      | 'showSummaries'
      | 'showAchievements'
      | 'optInLeaderboard'
  ) => {
    setDraft((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <>
      <Card as="section" aria-label="Public athlete profile and privacy controls" padding="md" className="space-y-4 sm:p-6">
        <SectionHeader
          title="Public Athlete Profile & Privacy"
          description="Private by default. Control exactly what other runners can see."
          action={
            <StatusBadge tone={draft.isPublic ? 'success' : 'neutral'}>
              {draft.isPublic ? 'Public' : 'Private'}
            </StatusBadge>
          }
        />

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  id="athlete-username"
                  label="Unique Username"
                  placeholder="e.g. maya_runs"
                  value={usernameInput}
                  onChange={(e) => {
                    setUsernameInput(normalizeUsername(e.target.value));
                    setAvailabilityMsg(null);
                  }}
                  maxLength={20}
                  helperText="3–20 lowercase letters, numbers, or _"
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                className="mb-5 min-h-[44px]"
                disabled={checking || !usernameInput.trim()}
                onClick={() => void handleCheckUsername()}
              >
                {checking ? 'Checking...' : 'Check'}
              </Button>
            </div>

            <Input
              id="athlete-display-name"
              label="Public Display Name"
              placeholder="Runner"
              value={draft.displayName}
              onChange={(e) => setDraft((prev) => ({ ...prev, displayName: e.target.value }))}
              maxLength={40}
              helperText="Avoid putting email or phone numbers here."
            />
          </div>

          {availabilityMsg && (
            <p
              className={`text-xs font-medium ${
                availabilityMsg.tone === 'ok' ? 'text-er-brand-soft-fg' : 'text-er-error-fg'
              }`}
              role="status"
            >
              {availabilityMsg.text}
            </p>
          )}

          <div>
            <label htmlFor="athlete-bio" className="mb-1.5 block text-xs font-semibold text-er-secondary">
              Short Bio (optional)
            </label>
            <textarea
              id="athlete-bio"
              rows={2}
              maxLength={160}
              value={draft.bio}
              onChange={(e) => setDraft((prev) => ({ ...prev, bio: e.target.value }))}
              placeholder="e.g. Building toward my first sub-25 min 5K."
              className="w-full rounded-er-md border border-er-border bg-er-surface px-3.5 py-2.5 text-sm text-er-primary placeholder:text-er-disabled focus:border-er-brand"
            />
            <div className="er-caption mt-1 text-right tabular-nums">{draft.bio.length}/160</div>
          </div>

          <Divider />

          {/* Master visibility & opt-in leaderboard */}
          <div className="space-y-2.5">
            <div className="flex flex-col gap-2 rounded-er-md border border-er-border bg-er-surface-alt p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-er-primary">
                  {draft.isPublic ? (
                    <UserCheck className="h-4 w-4 text-er-brand-soft-fg" aria-hidden="true" />
                  ) : (
                    <Lock className="h-4 w-4 text-er-muted" aria-hidden="true" />
                  )}
                  Public Profile Visibility
                </div>
                <p className="er-caption">
                  When OFF, nobody can find your username or view your stats.
                </p>
              </div>
              <ToggleButton
                pressed={draft.isPublic}
                onToggle={() => toggleField('isPublic')}
                className="w-full sm:w-auto"
              >
                {draft.isPublic ? 'Public On' : 'Private'}
              </ToggleButton>
            </div>

            <div className="flex flex-col gap-2 rounded-er-md border border-er-border bg-er-surface-alt p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-er-primary">
                  Community Leaderboard Opt-In
                </div>
                <p className="er-caption">
                  Show only your display name, points, streak, and tier in the real community board.
                </p>
              </div>
              <ToggleButton
                pressed={draft.optInLeaderboard}
                onToggle={() => toggleField('optInLeaderboard')}
                className="w-full sm:w-auto"
              >
                {draft.optInLeaderboard ? 'Opted In' : 'Hidden'}
              </ToggleButton>
            </div>
          </div>

          {/* Granular per-stat toggles */}
          <div className="space-y-2">
            <div className="er-label text-er-muted">Visible Stats (when Public)</div>
            <div className="flex flex-wrap gap-2">
              <ToggleButton pressed={draft.showDistance} onToggle={() => toggleField('showDistance')}>
                Distance
              </ToggleButton>
              <ToggleButton pressed={draft.showRuns} onToggle={() => toggleField('showRuns')}>
                Runs &amp; Streak
              </ToggleButton>
              <ToggleButton pressed={draft.showPBs} onToggle={() => toggleField('showPBs')}>
                Personal Bests
              </ToggleButton>
              <ToggleButton pressed={draft.showSummaries} onToggle={() => toggleField('showSummaries')}>
                Weekly/Monthly
              </ToggleButton>
              <ToggleButton
                pressed={draft.showAchievements}
                onToggle={() => toggleField('showAchievements')}
              >
                Badges &amp; Tier
              </ToggleButton>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-er-sm border border-er-brand-border bg-er-brand-soft/60 px-3 py-2 text-xs text-er-brand-soft-fg">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Email, phone, account IDs, live GPS, home locations, and precise route histories are
              never exposed on public profiles.
            </span>
          </div>

          {saveError && (
            <p className="text-xs font-medium text-er-error-fg" role="alert">
              {saveError}
            </p>
          )}

          {savedNotice && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-er-brand-soft-fg" role="status">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Privacy settings saved{isSignedIn ? ' and synced.' : ' locally.'}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {settings.username && isSignedIn && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPreviewOpen(true)}
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
                Preview My Profile
              </Button>
            )}
            <Button type="submit" variant="primary" size="sm" disabled={isSaving}>
              <Save className="h-4 w-4" aria-hidden="true" />
              {isSaving ? 'Saving...' : 'Save Privacy Settings'}
            </Button>
          </div>
        </form>
      </Card>

      {previewOpen && settings.username && (
        <AthleteProfileView
          username={settings.username}
          currentUid={currentUid}
          myUsername={settings.username}
          myDisplayName={settings.displayName}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </>
  );
}
