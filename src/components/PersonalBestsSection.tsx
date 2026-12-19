import { Flame, Route, Timer } from 'lucide-react';
import {
  formatPersonalBestDistance,
  formatPersonalBestTime,
  PersonalBestSummary,
} from '../utils/personalBests';

interface PersonalBestsSectionProps {
  summary: PersonalBestSummary;
  compact?: boolean;
}

export function PersonalBestsSection({
  summary,
  compact = false,
}: PersonalBestsSectionProps) {
  const items = [
    {
      label: 'Best 1 km',
      value: formatPersonalBestTime(summary.best1kmSec),
      sub: summary.best1kmSec !== null ? 'Fastest 1k' : 'Run 1.0+ km',
      icon: Timer,
      accent: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      label: 'Best 2 km',
      value: formatPersonalBestTime(summary.best2kmSec),
      sub: summary.best2kmSec !== null ? 'Fastest 2k' : 'Run 2.0+ km',
      icon: Timer,
      accent: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      label: 'Longest Run',
      value: formatPersonalBestDistance(summary.longestRunKm),
      sub: summary.longestRunKm !== null ? 'Single session' : 'No saved run',
      icon: Route,
      accent: 'text-slate-900 dark:text-white',
    },
    {
      label: 'Longest Streak',
      value: summary.longestStreakDays > 0 ? `${summary.longestStreakDays}d` : '--',
      sub: summary.longestStreakDays > 0 ? '2.0+ km/day' : 'Start 2.0+ km streak',
      icon: Flame,
      accent: 'text-amber-600 dark:text-amber-400',
    },
  ];

  return (
    <section
      aria-label="Personal Bests"
      className="rounded-2xl border border-[#DCE7E2] bg-white p-4 shadow-2xs sm:p-5 dark:border-[#1A352C] dark:bg-[#0D1E19]"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 sm:text-base dark:text-[#F4FAF7]">
            Personal Bests
          </h2>
          {!compact && (
            <p className="text-xs text-slate-500 dark:text-[#8FA89F]">
              Automatically tracked across all recorded runs.
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="rounded-xl border border-[#DCE7E2] bg-[#F4F8F6] p-3 dark:border-[#1A352C] dark:bg-[#091612]"
            >
              <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-slate-500 dark:text-[#8FA89F]">
                <span className="truncate">{item.label}</span>
                <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" />
              </div>
              <div
                className={`mt-1 font-mono text-lg font-bold tabular-nums sm:text-xl ${item.accent}`}
              >
                {item.value}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                {item.sub}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
