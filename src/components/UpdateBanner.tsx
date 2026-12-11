import { RefreshCw } from 'lucide-react';
import { AppUpdateInfo } from '../utils/versionCheck';

interface UpdateBannerProps {
  updateInfo: AppUpdateInfo;
  isUpdating: boolean;
  onUpdateNow: () => void;
}

export function UpdateBanner({
  updateInfo,
  isUpdating,
  onUpdateNow,
}: UpdateBannerProps) {
  return (
    <div
      className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-50/90 px-4 py-3 shadow-2xs dark:border-emerald-500/30 dark:bg-emerald-950/45"
      role="status"
      aria-live="polite"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
          <RefreshCw
            className={`h-4 w-4 ${isUpdating ? 'animate-spin' : ''}`}
          />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Update This App
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300">
            Version {updateInfo.version} available
            {updateInfo.notes ? ` · ${updateInfo.notes}` : ''}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onUpdateNow}
        disabled={isUpdating}
        className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-70 whitespace-nowrap"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
        <span>{isUpdating ? 'Updating...' : 'Update Now'}</span>
      </button>
    </div>
  );
}
