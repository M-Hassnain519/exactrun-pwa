import { SignalQuality } from '../types/run';

interface SignalIndicatorProps {
  quality: SignalQuality;
  accuracyMeters: number | null;
  compact?: boolean;
}

export function SignalIndicator({
  quality,
  accuracyMeters,
  compact = false,
}: SignalIndicatorProps) {
  const config: Record<
    SignalQuality,
    { label: string; detail: string; bars: number; accentClass: string; textClass: string }
  > = {
    strong: {
      label: 'Strong GPS',
      detail: 'Sub-8m precision lock',
      bars: 4,
      accentClass: 'bg-emerald-600 dark:bg-emerald-400',
      textClass: 'text-emerald-700 dark:text-emerald-400',
    },
    good: {
      label: 'Good GPS',
      detail: '8–15m locked',
      bars: 3,
      accentClass: 'bg-teal-600 dark:bg-teal-400',
      textClass: 'text-teal-700 dark:text-teal-400',
    },
    weak: {
      label: 'Weak Signal',
      detail: '>15m · distance paused',
      bars: 1,
      accentClass: 'bg-amber-500',
      textClass: 'text-amber-700 dark:text-amber-400',
    },
    acquiring: {
      label: 'Acquiring GPS',
      detail: 'Searching for satellites',
      bars: 0,
      accentClass: 'bg-slate-400 dark:bg-slate-600',
      textClass: 'text-slate-600 dark:text-slate-400',
    },
    denied: {
      label: 'Location Blocked',
      detail: 'Enable GPS permission',
      bars: 0,
      accentClass: 'bg-rose-500',
      textClass: 'text-rose-600 dark:text-rose-400',
    },
    unavailable: {
      label: 'GPS Unavailable',
      detail: 'Geolocation unsupported',
      bars: 0,
      accentClass: 'bg-rose-500',
      textClass: 'text-rose-600 dark:text-rose-400',
    },
  };

  const current = config[quality];
  const accuracyText =
    accuracyMeters !== null ? `±${accuracyMeters.toFixed(1)} m` : '--- m';

  if (compact) {
    return (
      <div className="flex items-center gap-3">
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
        <div className="flex items-baseline gap-2 text-xs">
          <span className={`font-semibold whitespace-nowrap ${current.textClass}`}>
            {current.label}
          </span>
          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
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
        <div className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {accuracyText}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400">Accuracy</div>
      </div>
    </div>
  );
}
