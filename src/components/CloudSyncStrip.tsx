import { User } from 'firebase/auth';
import { Cloud, LogIn, LogOut, RefreshCw } from 'lucide-react';

interface CloudSyncStripProps {
  authReady: boolean;
  user: User | null;
  isSyncing: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function CloudSyncStrip({
  authReady,
  user,
  isSyncing,
  authError,
  onSignIn,
  onSignOut,
}: CloudSyncStripProps) {
  const displayLabel = user
    ? user.displayName || user.email || 'Google Account'
    : null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2.5 text-xs">
          <Cloud
            className={`h-4 w-4 shrink-0 ${
              user ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
            }`}
          />
          {!authReady ? (
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              <span>Checking sync...</span>
            </span>
          ) : user ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                {displayLabel}
              </span>
              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                {isSyncing ? 'Syncing...' : 'Auto-saved'}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="font-medium text-slate-800 dark:text-slate-100">Guest Mode</span>
              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-500 dark:text-slate-400">Saved on device</span>
            </div>
          )}
        </div>

        {authReady && (
          <div className="shrink-0">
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

      {authError && (
        <p className="px-1 text-xs text-rose-600 dark:text-rose-400" role="alert">
          {authError}
        </p>
      )}
    </div>
  );
}
