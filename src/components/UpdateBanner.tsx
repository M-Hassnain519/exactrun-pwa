import { RefreshCw } from 'lucide-react';
import { AppUpdateInfo } from '../utils/versionCheck';
import { Button } from './ui';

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
      className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-er-lg border border-er-brand-border bg-er-brand-soft px-4 py-3 shadow-er-card"
      role="status"
      aria-live="polite"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md bg-er-brand/15 text-er-brand-soft-fg">
          <RefreshCw
            className={`h-4 w-4 ${isUpdating ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-er-primary">
            Update This App
          </div>
          <div className="text-xs text-er-secondary">
            Version {updateInfo.version} available
            {updateInfo.notes ? ` · ${updateInfo.notes}` : ''}
          </div>
        </div>
      </div>

      <Button
        variant="primary"
        size="sm"
        onClick={onUpdateNow}
        disabled={isUpdating}
        className={isUpdating ? 'cursor-wait opacity-75' : ''}
      >
        <RefreshCw
          className={`h-3.5 w-3.5 ${isUpdating ? 'animate-spin' : ''}`}
          aria-hidden="true"
        />
        <span>{isUpdating ? 'Updating...' : 'Update Now'}</span>
      </Button>
    </div>
  );
}
