import { Flame, Route, Timer } from 'lucide-react';
import {
  formatPersonalBestDistance,
  formatPersonalBestTime,
  PersonalBestSummary,
} from '../utils/personalBests';
import { Card, SectionHeader } from './ui';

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
      kind: 'Time',
      value: formatPersonalBestTime(summary.best1kmSec),
      sub: summary.best1kmSec !== null ? 'Fastest 1k' : 'Run 1.0+ km',
      isSet: summary.best1kmSec !== null,
      icon: Timer,
      accent: 'text-er-brand-soft-fg',
      spanClass: '',
    },
    {
      label: 'Best 2 km',
      kind: 'Time',
      value: formatPersonalBestTime(summary.best2kmSec),
      sub: summary.best2kmSec !== null ? 'Fastest 2k' : 'Run 2.0+ km',
      isSet: summary.best2kmSec !== null,
      icon: Timer,
      accent: 'text-er-brand-soft-fg',
      spanClass: '',
    },
    {
      label: 'Best 5 km',
      kind: 'Time',
      value: formatPersonalBestTime(summary.best5kmSec),
      sub: summary.best5kmSec !== null ? 'Fastest 5k' : 'Run 5.0+ km',
      isSet: summary.best5kmSec !== null,
      icon: Timer,
      accent: 'text-er-brand-soft-fg',
      spanClass: '',
    },
    {
      label: 'Longest Run',
      kind: 'Distance',
      value: formatPersonalBestDistance(summary.longestRunKm),
      sub: summary.longestRunKm !== null ? 'Single session' : 'No saved run',
      isSet: summary.longestRunKm !== null,
      icon: Route,
      accent: 'text-er-primary',
      spanClass: '',
    },
    {
      label: 'Longest Streak',
      kind: 'Streak',
      value: summary.longestStreakDays > 0 ? `${summary.longestStreakDays}d` : '--',
      sub: summary.longestStreakDays > 0 ? '2.0+ km/day' : 'Start 2.0+ km streak',
      isSet: summary.longestStreakDays > 0,
      icon: Flame,
      accent: 'text-er-warning-fg',
      spanClass: 'col-span-2 sm:col-span-1',
    },
  ];

  return (
    <Card as="section" aria-label="Personal Bests" padding="md">
      <SectionHeader
        title="Personal Bests"
        description={
          compact
            ? 'Time, distance, and streak records from your saved runs.'
            : 'Automatically tracked across all recorded runs.'
        }
        className="mb-3"
      />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className={`min-w-0 rounded-er-md border p-3 transition-colors ${
                item.isSet
                  ? 'border-er-border bg-er-surface-alt'
                  : 'border-dashed border-er-border bg-er-surface-alt/60'
              } ${item.spanClass}`}
            >
              <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-er-secondary">
                <span className="truncate">{item.label}</span>
                <Icon
                  className="h-3.5 w-3.5 shrink-0 text-er-muted"
                  aria-hidden="true"
                />
              </div>

              <div
                className={`mt-1 font-mono text-lg leading-tight font-bold tabular-nums whitespace-nowrap sm:text-xl ${
                  item.isSet ? item.accent : 'text-er-disabled'
                }`}
              >
                {item.value}
              </div>

              <div className="er-caption mt-1 flex items-center gap-1.5 truncate">
                <span className="font-semibold text-er-secondary">{item.kind}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{item.sub}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
