import { SignalQuality } from '../types/run';

interface SignalIndicatorProps {
  quality: SignalQuality;
  accuracyMeters: number | null;
  compact?: boolean;
  isStale?: boolean;
}

export function SignalIndicator({
  quality,
  accuracyMeters,
  compact = false,
  isStale = false,
}: SignalIndicatorProps) {
  const config: Record<
    SignalQuality,
    {
      label: string;
      detail: string;
      bars: number;
      accentClass: string;
      textClass: string;
      badgeClass: string;
    }
  > = {
    strong: {
      label: 'Excellent GPS',
      detail: 'Sub-8m precision lock',
      bars: 4,
      accentClass: 'bg-emerald-600 dark:bg-emerald-400',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      badgeClass:
        'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300',
    },
    good: {
      label: 'Good GPS',
      detail: '8–15m locked',
      bars: 3,
      accentClass: 'bg-teal-600 dark:bg-teal-400',
      textClass: 'text-teal-700 dark:text-teal-400',
      badgeClass:
        'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-950/60 dark:text-teal-300',
    },
    weak: {
      label: 'Weak GPS',
      detail: '>15m · distance paused',
      bars: 1,
      accentClass: 'bg-amber-500',
      textClass: 'text-amber-700 dark:text-amber-400',
      badgeClass:
        'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-300',
    },
    acquiring: {
      label: 'Searching GPS',
      detail: 'Searching for satellites',
      bars: 0,
      accentClass: 'bg-slate-400 dark:bg-slate-600',
      textClass: 'text-slate-600 dark:text-slate-400',
      badgeClass:
        'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    },
    denied: {
      label: 'Location Blocked',
      detail: 'Enable GPS permission',
      bars: 0,
      accentClass: 'bg-rose-500',
      textClass: 'text-rose-600 dark:text-rose-400',
      badgeClass:
        'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/60 dark:text-rose-300',
    },
    unavailable: {
      label: 'GPS Unavailable',
      detail: 'Geolocation unsupported',
      bars: 0,
      accentClass: 'bg-rose-500',
      textClass: 'text-rose-600 dark:text-rose-400',
      badgeClass:
        'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/60 dark:text-rose-300',
    },
  };

  const base = config[quality];
  const isReconnecting =
    isStale && quality !== 'denied' && quality !== 'unavailable';
  const current = isReconnecting
    ? {
        label: 'Reconnecting GPS',
        detail: 'Syncing live satellite fix…',
        bars: 1,
        accentClass: 'bg-amber-500',
        textClass: 'text-amber-700 dark:text-amber-400',
        badgeClass:
          'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-300',
      }
    : base;
  const accuracyText =
    accuracyMeters !== null && Number.isFinite(accuracyMeters) && accuracyMeters > 0
      ? `±${accuracyMeters.toFixed(1)} m`
      : '--- m';

  if (compact) {
    return (
      <div className="flex items-center gap-2.5">
        <div className="flex items-end gap-0.5" aria-hidden="true">
          {[1, 2, 3, 4].map((bar) => (
            <span
              key={bar}
              className={`w-1 rounded-xs transition-colors ${
                bar <= current.bars ? current.accentClass : 'bg-slate-200 dark:bg-slate-700'
              }`}
              style={{ height: `${6 + bar * 3}px` }}
            />
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className={`font-semibold whitespace-nowrap ${current.textClass}`}>
            {current.label}
          </span>
          <span
            className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap ${current.badgeClass}`}
          >
            {accuracyText}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/70">
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="flex shrink-0 items-end gap-1" aria-hidden="true">
          {[1, 2, 3, 4].map((bar) => (
            <span
              key={bar}
              className={`w-1.5 rounded-xs transition-colors ${
                bar <= current.bars ? current.accentClass : 'bg-slate-200 dark:bg-slate-700'
              }`}
              style={{ height: `${7 + bar * 4}px` }}
            />
          ))}
        </div>
        <div className="min-w-0">
          <div className={`text-sm font-semibold ${current.textClass}`}>
            {current.label}
          </div>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">{current.detail}</p>
        </div>
      </div>

      <div className="shrink-0 text-right">
        <span
          className={`inline-flex items-center rounded-lg border px-2.5 py-1 font-mono text-sm font-semibold tabular-nums ${current.badgeClass}`}
        >
          {accuracyText}
        </span>
        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Accuracy</div>
      </div>
    </div>
  );
}
