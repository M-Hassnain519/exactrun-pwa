import { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  List,
  Pencil,
  RotateCcw,
  Route,
  Sparkles,
} from 'lucide-react';
import type { CoachPlanPeriod, CoachSessionStatus } from '../types/coach';
import type {
  ScheduleDayPlan,
  ScheduledWorkoutType,
  WeekDayKey,
  WeeklySchedule,
} from '../types/run';
import { getWorkoutTypeLabel } from '../utils/weeklySchedule';
import {
  buildLocalWeekDays,
  formatLocalDateHeading,
  getDayKeyForLocalDateKey,
  getEffectiveDayStatus,
  getScheduleDayByKey,
  parseScheduleDistanceKm,
  parseScheduleDurationMin,
  PROFILE_CUSTOM_PLAN_ID,
  WEEK_4_PRESET_PLAN_ID,
} from '../utils/unifiedSchedule';
import {
  BadgeTone,
  Button,
  Card,
  Divider,
  InfoChip,
  StatusBadge,
} from './ui';

interface TodayWorkoutCardProps {
  schedule: WeeklySchedule | null;
  activePlanPeriod?: CoachPlanPeriod;
  todayDateKey: string;
  onToggleWorkoutCompletion: (params: {
    day: WeekDayKey;
    sessionId?: string | null;
    dateKey: string;
    nextStatus: CoachSessionStatus;
  }) => void;
  onOpenWeeklySchedule: () => void;
  onOpenCoach: () => void;
}

function getWorkoutBadgeTone(type: ScheduledWorkoutType): BadgeTone {
  if (type === 'intervals' || type === 'assessment') return 'warning';
  if (type === 'tempo' || type === 'long') return 'brand';
  if (type === 'recovery') return 'info';
  if (type === 'rest') return 'neutral';
  return 'info';
}

function getSourceBadgeText(schedule: WeeklySchedule): string {
  if (schedule.sourcePlanId === WEEK_4_PRESET_PLAN_ID || schedule.presetName === 'Week 4 Preset') {
    return 'Week 4 Preset';
  }
  if (schedule.sourcePlanId === PROFILE_CUSTOM_PLAN_ID || !schedule.sourcePlanId) {
    return 'Custom Schedule';
  }
  return schedule.sourceWeekNumber
    ? `AI Coach · W${schedule.sourceWeekNumber}`
    : 'AI Coach Plan';
}

function hasExtraInstructions(day: ScheduleDayPlan): boolean {
  return Boolean(
    day.roundsSummary?.trim() ||
      day.warmup?.trim() ||
      day.mainSet?.trim() ||
      day.cooldown?.trim() ||
      day.effortGuidance?.trim()
  );
}

export function TodayWorkoutCard({
  schedule,
  activePlanPeriod = 'weekly',
  todayDateKey,
  onToggleWorkoutCompletion,
  onOpenWeeklySchedule,
  onOpenCoach,
}: TodayWorkoutCardProps) {
  const todayDayKey = useMemo(
    () => getDayKeyForLocalDateKey(todayDateKey),
    [todayDateKey]
  );

  const [selectedDayKey, setSelectedDayKey] = useState<WeekDayKey>(todayDayKey);
  const [followToday, setFollowToday] = useState(true);
  const [showFullWeek, setShowFullWeek] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  // Automatically follow the new calendar date when midnight / timezone rollover occurs
  useEffect(() => {
    if (followToday) {
      setSelectedDayKey(todayDayKey);
    }
  }, [todayDayKey, followToday]);

  // Reset expanded details when switching days
  useEffect(() => {
    setShowInstructions(false);
  }, [selectedDayKey]);

  const weekEntries = useMemo(
    () => buildLocalWeekDays(todayDateKey),
    [todayDateKey]
  );

  const selectedEntry = useMemo(
    () =>
      weekEntries.find((w) => w.dayKey === selectedDayKey) ??
      weekEntries.find((w) => w.isToday) ??
      weekEntries[0],
    [weekEntries, selectedDayKey]
  );

  const handleSelectDay = (dayKey: WeekDayKey) => {
    setSelectedDayKey(dayKey);
    setFollowToday(dayKey === todayDayKey);
  };

  if (!schedule) {
    return (
      <Card
        as="section"
        aria-label="Today's workout"
        padding="md"
        className="space-y-4 sm:p-5"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md border border-er-border bg-er-surface-muted text-er-brand-soft-fg">
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="er-section-title">Today&apos;s Workout</h2>
              <span className="font-mono text-[11px] text-er-muted">
                {formatLocalDateHeading(todayDateKey)}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-er-muted">
              No active schedule yet. Create a custom 7-day plan in Profile or build a personalised plan with ExactRun AI Coach.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={onOpenWeeklySchedule}
            className="flex-1 basis-[140px]"
          >
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Create Schedule</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenCoach}
            className="flex-1 basis-[140px]"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Build with Coach</span>
          </Button>
        </div>
      </Card>
    );
  }

  const activeDay = getScheduleDayByKey(schedule, selectedEntry.dayKey);
  const isRest = activeDay.type === 'rest';
  const effectiveStatus = getEffectiveDayStatus(
    activeDay,
    selectedEntry.dateKey,
    activePlanPeriod
  );
  const isCompleted = effectiveStatus === 'completed';
  const isSkipped = effectiveStatus === 'skipped';
  const durationMin = parseScheduleDurationMin(activeDay);
  const distanceKm = parseScheduleDistanceKm(activeDay);
  const canExpandInstructions = !isRest && hasExtraInstructions(activeDay);

  const completedThisWeek = weekEntries.filter((entry) => {
    const d = getScheduleDayByKey(schedule, entry.dayKey);
    return (
      d.type !== 'rest' &&
      getEffectiveDayStatus(d, entry.dateKey, activePlanPeriod) === 'completed'
    );
  }).length;
  const scheduledWorkoutsThisWeek = schedule.days.filter(
    (d) => d.type !== 'rest'
  ).length;

  return (
    <Card
      as="section"
      aria-label="Today's workout"
      padding="md"
      className="space-y-4 sm:p-5"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md border border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg">
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="er-section-title">
                {selectedEntry.isToday
                  ? "Today's Workout"
                  : `${selectedEntry.fullLabel}'s Workout`}
              </h2>
              <StatusBadge tone="brand">
                {getSourceBadgeText(schedule)}
              </StatusBadge>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-er-muted">
              {formatLocalDateHeading(selectedEntry.dateKey)}
              {schedule.sourcePlanTitle ? ` · ${schedule.sourcePlanTitle}` : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowFullWeek((prev) => !prev)}
            aria-expanded={showFullWeek}
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-er-sm border px-2.5 text-[11px] font-semibold transition-colors ${
              showFullWeek
                ? 'border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg'
                : 'border-er-border bg-er-surface-alt text-er-secondary hover:border-er-brand-border hover:text-er-primary'
            }`}
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showFullWeek ? 'Day View' : 'Full Week'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenWeeklySchedule}
            aria-label="Edit schedule in Profile"
            className="inline-flex min-h-[34px] items-center gap-1 rounded-er-sm border border-er-border bg-er-surface-alt px-2.5 text-[11px] font-semibold text-er-secondary transition-colors hover:border-er-brand-border hover:text-er-primary"
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
            <span>Edit</span>
          </button>
        </div>
      </div>

      {/* 7-Day Local Calendar Navigation Strip */}
      <div
        role="tablist"
        aria-label="Weekly workout days"
        className="grid grid-cols-7 gap-1 sm:gap-1.5"
      >
        {weekEntries.map((entry) => {
          const dayPlan = getScheduleDayByKey(schedule, entry.dayKey);
          const dayStatus = getEffectiveDayStatus(
            dayPlan,
            entry.dateKey,
            activePlanPeriod
          );
          const isSelected = entry.dayKey === selectedEntry.dayKey;
          const isDayRest = dayPlan.type === 'rest';

          return (
            <button
              key={entry.dateKey}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-label={`${entry.fullLabel} ${entry.monthShort} ${entry.dayNumber}: ${dayPlan.title}${
                dayStatus === 'completed' ? ' (completed)' : ''
              }`}
              onClick={() => handleSelectDay(entry.dayKey)}
              className={`relative flex min-h-[58px] min-w-0 flex-col items-center justify-center rounded-er-md border px-1 py-1.5 text-center transition-colors ${
                isSelected
                  ? 'border-er-brand bg-er-brand-soft text-er-primary ring-1 ring-er-brand/20'
                  : entry.isToday
                    ? 'border-er-brand-border bg-er-surface-alt text-er-primary hover:border-er-brand'
                    : 'border-er-border bg-er-surface text-er-secondary hover:border-er-border-strong hover:bg-er-surface-alt'
              }`}
            >
              <span className="text-[10px] font-semibold uppercase tracking-wide text-er-muted">
                {entry.shortLabel.slice(0, 3)}
              </span>
              <span
                className={`mt-0.5 font-mono text-xs font-bold tabular-nums ${
                  isSelected ? 'text-er-brand-soft-fg' : 'text-er-primary'
                }`}
              >
                {entry.dayNumber}
              </span>
              <span className="mt-1 flex h-3 items-center justify-center">
                {dayStatus === 'completed' ? (
                  <Check
                    className="h-3 w-3 text-er-success-fg"
                    strokeWidth={3}
                    aria-hidden="true"
                  />
                ) : dayStatus === 'skipped' ? (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-er-muted"
                    aria-hidden="true"
                  />
                ) : isDayRest ? (
                  <span
                    className="h-1 w-2.5 rounded-full bg-er-border-strong"
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      entry.isToday ? 'bg-er-brand' : 'bg-er-brand-border'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Day Detail View */}
      {!showFullWeek ? (
        <div
          dir="auto"
          className="space-y-3 rounded-er-md border border-er-border bg-er-surface-alt p-3.5 sm:p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge tone={getWorkoutBadgeTone(activeDay.type)}>
                  {getWorkoutTypeLabel(activeDay.type)}
                </StatusBadge>
                {isCompleted && (
                  <StatusBadge
                    tone="success"
                    icon={<Check className="h-3 w-3" />}
                  >
                    Done
                  </StatusBadge>
                )}
                {isSkipped && <StatusBadge tone="neutral">Skipped</StatusBadge>}
                {!isRest && !isCompleted && !isSkipped && (
                  <InfoChip tone="neutral">Upcoming</InfoChip>
                )}
                {!selectedEntry.isToday && (
                  <button
                    type="button"
                    onClick={() => handleSelectDay(todayDayKey)}
                    className="rounded-sm border border-er-brand-border bg-er-brand-soft px-2 py-0.5 text-[10px] font-semibold text-er-brand-soft-fg hover:bg-er-brand-soft-hover"
                  >
                    Jump to Today
                  </button>
                )}
              </div>

              <h3 className="font-display text-lg leading-tight font-bold text-er-primary sm:text-xl">
                {activeDay.title}
              </h3>
            </div>

            {!isRest && (
              <div className="flex shrink-0 items-center gap-1.5">
                {isCompleted ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      onToggleWorkoutCompletion({
                        day: activeDay.day,
                        sessionId: activeDay.sourceSessionId,
                        dateKey: selectedEntry.dateKey,
                        nextStatus: 'upcoming',
                      })
                    }
                    className="min-h-[38px]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Undo</span>
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      onToggleWorkoutCompletion({
                        day: activeDay.day,
                        sessionId: activeDay.sourceSessionId,
                        dateKey: selectedEntry.dateKey,
                        nextStatus: 'completed',
                      })
                    }
                    className="min-h-[38px]"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mark Done</span>
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Duration & Distance metrics */}
          {!isRest && (durationMin !== null || distanceKm !== null) && (
            <div className="flex flex-wrap items-center gap-2">
              {durationMin !== null && durationMin > 0 && (
                <InfoChip tone="neutral" tabular>
                  <Clock className="mr-1 inline h-3 w-3 text-er-brand-soft-fg" aria-hidden="true" />
                  {durationMin} min
                </InfoChip>
              )}
              {distanceKm !== null && distanceKm > 0 && (
                <InfoChip tone="neutral" tabular>
                  <Route className="mr-1 inline h-3 w-3 text-er-brand-soft-fg" aria-hidden="true" />
                  {distanceKm.toFixed(1)} km
                </InfoChip>
              )}
            </div>
          )}

          {/* Workout instructions */}
          {activeDay.details && (
            <p className="text-xs leading-relaxed text-er-secondary sm:text-[13px]">
              {activeDay.details}
            </p>
          )}

          {canExpandInstructions && (
            <div>
              <button
                type="button"
                onClick={() => setShowInstructions((prev) => !prev)}
                aria-expanded={showInstructions}
                className="inline-flex items-center gap-1 text-xs font-semibold text-er-brand-soft-fg hover:opacity-85"
              >
                <span>
                  {showInstructions ? 'Hide instructions' : 'Workout instructions'}
                </span>
                {showInstructions ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {showInstructions && (
                <div className="mt-2.5 space-y-2 rounded-er-sm border border-er-border bg-er-surface p-3 text-xs text-er-secondary">
                  {activeDay.roundsSummary && (
                    <p className="rounded-er-sm border border-er-brand-border bg-er-brand-soft/50 px-2.5 py-1.5 font-semibold text-er-brand-soft-fg">
                      {activeDay.roundsSummary}
                    </p>
                  )}
                  {activeDay.effortGuidance && (
                    <p>
                      <span className="font-semibold text-er-primary">Effort: </span>
                      {activeDay.effortGuidance}
                    </p>
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {activeDay.warmup && (
                      <div>
                        <span className="block font-semibold text-er-brand-soft-fg">
                          Warm-up
                        </span>
                        <span>{activeDay.warmup}</span>
                      </div>
                    )}
                    {activeDay.mainSet && (
                      <div>
                        <span className="block font-semibold text-er-brand-soft-fg">
                          Main Set
                        </span>
                        <span>{activeDay.mainSet}</span>
                      </div>
                    )}
                    {activeDay.cooldown && (
                      <div>
                        <span className="block font-semibold text-er-brand-soft-fg">
                          Cool-down
                        </span>
                        <span>{activeDay.cooldown}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Full Week View */
        <div
          aria-label="Full week schedule"
          className="divide-y divide-er-divider overflow-hidden rounded-er-md border border-er-border bg-er-surface-alt"
        >
          {weekEntries.map((entry) => {
            const d = getScheduleDayByKey(schedule, entry.dayKey);
            const rowStatus = getEffectiveDayStatus(
              d,
              entry.dateKey,
              activePlanPeriod
            );
            const rowDone = rowStatus === 'completed';
            const rowRest = d.type === 'rest';
            const rowDur = parseScheduleDurationMin(d);
            const rowDist = parseScheduleDistanceKm(d);

            return (
              <div
                key={entry.dateKey}
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 ${
                  entry.isToday ? 'bg-er-brand-soft/45' : 'bg-er-surface'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    handleSelectDay(entry.dayKey);
                    setShowFullWeek(false);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <div className="w-11 shrink-0">
                    <div className="font-mono text-[11px] font-bold uppercase text-er-primary">
                      {entry.shortLabel}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-er-muted">
                      {entry.monthShort} {entry.dayNumber}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-er-primary">
                        {d.title}
                      </span>
                      {entry.isToday && (
                        <InfoChip tone="brand" className="px-1.5 py-0 text-[9px]">
                          Today
                        </InfoChip>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-er-muted">
                      <span>{getWorkoutTypeLabel(d.type)}</span>
                      {!rowRest && rowDur !== null && rowDur > 0 && (
                        <span>· {rowDur} min</span>
                      )}
                      {!rowRest && rowDist !== null && rowDist > 0 && (
                        <span>· {rowDist.toFixed(1)} km</span>
                      )}
                    </div>
                  </div>
                </button>

                {!rowRest ? (
                  <button
                    type="button"
                    onClick={() =>
                      onToggleWorkoutCompletion({
                        day: d.day,
                        sessionId: d.sourceSessionId,
                        dateKey: entry.dateKey,
                        nextStatus: rowDone ? 'upcoming' : 'completed',
                      })
                    }
                    aria-label={
                      rowDone
                        ? `Undo completion for ${entry.fullLabel}`
                        : `Mark ${entry.fullLabel} workout done`
                    }
                    className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-er-sm border px-2.5 text-[11px] font-semibold transition-colors ${
                      rowDone
                        ? 'border-er-success-border bg-er-success-bg text-er-success-fg hover:opacity-85'
                        : 'border-er-border bg-er-surface-alt text-er-secondary hover:border-er-brand-border hover:text-er-brand-soft-fg'
                    }`}
                  >
                    {rowDone ? (
                      <>
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Undo</span>
                      </>
                    ) : (
                      <>
                        <Check className="h-3 w-3" aria-hidden="true" />
                        <span>Done</span>
                      </>
                    )}
                  </button>
                ) : (
                  <span className="shrink-0 px-2 text-[11px] font-medium text-er-muted">
                    Rest
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Divider className="my-1" />

      {/* Footer Weekly Progress */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-mono font-semibold tabular-nums text-er-secondary">
          {completedThisWeek}/{scheduledWorkoutsThisWeek} completed this week
        </span>
        <button
          type="button"
          onClick={onOpenCoach}
          className="inline-flex items-center gap-1 font-semibold text-er-brand-soft-fg hover:opacity-85"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open AI Coach</span>
        </button>
      </div>
    </Card>
  );
}
