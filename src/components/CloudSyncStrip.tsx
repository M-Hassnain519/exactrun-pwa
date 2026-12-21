import { useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  Clock,
  Cloud,
  Download,
  HardDrive,
  LogIn,
  LogOut,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Button, StatusBadge } from './ui';

export interface SyncNotice {
  tone: 'success' | 'error';
  message: string;
}

interface CloudSyncStripProps {
  authReady: boolean;
  user: User | null;
  isSyncing: boolean;
  pendingSyncCount?: number;
  quarantinedSyncCount?: number;
  authError: string | null;
  syncNotice?: SyncNotice | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow?: () => void;
  onExportBackup?: () => void;
  onDiscardFailedSyncItems?: () => void;
}

export function CloudSyncStrip({
  authReady,
  user,
  isSyncing,
  pendingSyncCount = 0,
  quarantinedSyncCount = 0,
  authError,
  syncNotice = null,
  onSignIn,
  onSignOut,
  onSyncNow,
  onExportBackup,
  onDiscardFailedSyncItems,
}: CloudSyncStripProps) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const displayLabel = user
    ? user.displayName || user.email || 'Google Account'
    : null;

  const hasPending = pendingSyncCount > 0;

  const isSyncPausedMessage =
    authError !== null &&
    (authError.startsWith('Cloud sync paused temporarily') ||
      authError.startsWith('Offline right now') ||
      authError.includes('Cloud backup will retry automatically'));

  const showErrorBanner =
    Boolean(authError) &&
    (!isSyncPausedMessage || (Boolean(user) && !isSyncing && hasPending));

  const showRecoveryActions =
    Boolean(user) &&
    !isSyncing &&
    quarantinedSyncCount > 0 &&
    Boolean(onExportBackup || onDiscardFailedSyncItems);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-er-md border border-er-border bg-er-surface px-4 py-2.5 shadow-er-card">
        <div className="flex min-w-0 items-center gap-2.5 text-xs">
          <Cloud
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 ${
              user
                ? hasPending
                  ? 'text-er-warning-fg'
                  : 'text-er-brand-soft-fg'
                : 'text-er-muted'
            }`}
          />
          {!authReady ? (
            <span className="inline-flex items-center gap-1.5 text-er-muted">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Checking sync...</span>
            </span>
          ) : user ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="truncate font-medium text-er-primary">
                {displayLabel}
              </span>
              {isSyncing ? (
                <StatusBadge
                  tone="brand"
                  icon={<RefreshCw className="h-3 w-3 animate-spin" />}
                >
                  Syncing...
                </StatusBadge>
              ) : hasPending ? (
                <StatusBadge tone="warning" icon={<Clock className="h-3 w-3" />}>
                  Pending Sync ({pendingSyncCount})
                </StatusBadge>
              ) : (
                <StatusBadge
                  tone="success"
                  icon={<CheckCircle2 className="h-3 w-3" />}
                >
                  Synced
                </StatusBadge>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-er-secondary">
              <span className="font-medium text-er-primary">Guest Mode</span>
              <StatusBadge tone="neutral" icon={<HardDrive className="h-3 w-3" />}>
                Local Only
              </StatusBadge>
            </div>
          )}
        </div>

        {authReady && (
          <div className="flex shrink-0 items-center gap-1.5">
            {user && hasPending && onSyncNow && !isSyncing && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setConfirmDiscard(false);
                  onSyncNow();
                }}
                className="border-er-warning-border bg-er-warning-bg text-er-warning-fg hover:opacity-90"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Retry Sync</span>
              </Button>
            )}
            {user ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={onSignOut}
                disabled={isSyncing}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={onSignIn}
                disabled={isSyncing}
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSyncing ? 'Signing in...' : 'Sign In'}</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {showErrorBanner && (
        <p className="px-1 text-xs text-er-error-fg" role="alert">
          {authError}
        </p>
      )}
      {!showErrorBanner && !isSyncing && syncNotice && (
        <p
          className={`px-1 text-xs ${
            syncNotice.tone === 'success'
              ? 'text-er-success-fg'
              : 'text-er-error-fg'
          }`}
          role={syncNotice.tone === 'error' ? 'alert' : 'status'}
        >
          {syncNotice.message}
        </p>
      )}
      {showRecoveryActions && (
        <div className="flex flex-wrap items-center gap-2 px-1 pt-0.5 text-[11px]">
          {onExportBackup && (
            <Button variant="outline" size="sm" onClick={onExportBackup}>
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>Export Backup</span>
            </Button>
          )}
          {onDiscardFailedSyncItems && !confirmDiscard && (
            <Button
              variant="destructiveSoft"
              size="sm"
              onClick={() => setConfirmDiscard(true)}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>
                {quarantinedSyncCount === 1
                  ? 'Discard Failed Item'
                  : `Discard Failed Items (${quarantinedSyncCount})`}
              </span>
            </Button>
          )}
          {onDiscardFailedSyncItems && confirmDiscard && (
            <span className="inline-flex flex-wrap items-center gap-1.5 text-er-secondary">
              <span>Keep local run as Local Only?</span>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  setConfirmDiscard(false);
                  onDiscardFailedSyncItems();
                }}
              >
                Confirm
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmDiscard(false)}
              >
                Cancel
              </Button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
