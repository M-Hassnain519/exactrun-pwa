import { User } from 'firebase/auth';
import { CheckCircle2, Clock, Cloud, HardDrive, LogIn, LogOut, RefreshCw } from 'lucide-react';

export interface SyncNotice {
  tone: 'success' | 'error';
  message: string;
}

interface CloudSyncStripProps {
  authReady: boolean;
  user: User | null;
  isSyncing: boolean;
  pendingSyncCount?: number;
  authError: string | null;
  syncNotice?: SyncNotice | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow?: () => void;
}

export function CloudSyncStrip({
  authReady,
  user,
  isSyncing,
  pendingSyncCount = 0,
  authError,
  syncNotice = null,
  onSignIn,
  onSignOut,
  onSyncNow,
}: CloudSyncStripProps) {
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

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE7E2] bg-white px-4 py-2.5 shadow-2xs dark:border-[#1A352C] dark:bg-[#0D1E19]">
        <div className="flex min-w-0 items-center gap-2.5 text-xs">
          <Cloud
            className={`h-4 w-4 shrink-0 ${
              user
                ? hasPending
                  ? 'text-amber-500 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          />
          {!authReady ? (
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              <span>Checking sync...</span>
            </span>
          ) : user ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                {displayLabel}
              </span>
              {isSyncing ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 whitespace-nowrap dark:bg-emerald-950/60 dark:text-emerald-300">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  <span>Syncing...</span>
                </span>
              ) : hasPending ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap dark:bg-amber-950/60 dark:text-amber-300">
                  <Clock className="h-3 w-3" />
                  <span>Pending Sync ({pendingSyncCount})</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 whitespace-nowrap dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Synced</span>
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
              <span className="font-medium text-slate-800 dark:text-slate-100">Guest Mode</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 whitespace-nowrap dark:bg-slate-800 dark:text-slate-300">
                <HardDrive className="h-3 w-3" />
                <span>Local Only</span>
              </span>
            </div>
          )}
        </div>

        {authReady && (
          <div className="flex shrink-0 items-center gap-1.5">
            {user && hasPending && onSyncNow && !isSyncing && (
              <button
                type="button"
                onClick={onSyncNow}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-100 whitespace-nowrap dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/60"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Retry Sync</span>
              </button>
            )}
            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                disabled={isSyncing}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                disabled={isSyncing}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{isSyncing ? 'Signing in...' : 'Sign In'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {showErrorBanner && (
        <p className="px-1 text-xs text-rose-600 dark:text-rose-400" role="alert">
          {authError}
        </p>
      )}
      {!showErrorBanner && !isSyncing && syncNotice && (
        <p
          className={`px-1 text-xs ${
            syncNotice.tone === 'success'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
          role={syncNotice.tone === 'error' ? 'alert' : 'status'}
        >
          {syncNotice.message}
        </p>
      )}
    </div>
  );
}
