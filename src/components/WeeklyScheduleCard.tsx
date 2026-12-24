import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Check, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import {
  ScheduleDayPlan,
  ScheduledWorkoutType,
  WeekDayKey,
  WeeklySchedule,
} from '../types/run';
import type { CoachPlanPeriod } from '../types/coach';
import {
  buildWeek4PresetSchedule,
  countRestDays,
  createDefaultScheduleDays,
  getDayMeta,
  getWorkoutTypeLabel,
  MAX_REST_DAYS_PER_WEEK,
  validateWeeklySchedule,
  WORKOUT_TYPE_OPTIONS,
} from '../utils/weeklySchedule';
import { getLocalDateKey } from '../utils/gamification';
import {
  buildLocalWeekDays,
  getDayKeyForLocalDateKey,
  getEffectiveDayStatus,
  PROFILE_CUSTOM_PLAN_ID,
  WEEK_4_PRESET_PLAN_ID,
} from '../utils/unifiedSchedule';
import {
  BadgeTone,
  Button,
  Card,
  InfoChip,
  SectionHeader,
  StatusBadge,
} from './ui';

interface WeeklyScheduleCardProps {
  schedule: WeeklySchedule | null;
  activePlanPeriod?: CoachPlanPeriod;
  todayDateKey?: string;
  onSaveSchedule: (schedule: WeeklySchedule) => void;
  isSignedIn: boolean;
}

const FORMAT_LABELS: Record<string, string> = {
  continuous: 'Continuous',
  run_walk: 'Run-Walk',
  distance_intervals: 'Distance Intervals',
  time_rounds: 'Time Rounds',
  tempo: 'Tempo',
  speed: 'Speed',
  easy_aerobic: 'Easy Aerobic',
  recovery: 'Recovery',
  assessment: 'Assessment',
  rest: 'Rest',
};

function getWorkoutBadgeTone(type: ScheduledWorkoutType): BadgeTone {
  if (type === 'intervals' || type === 'assessment') return 'warning';
  if (type === 'tempo' || type === 'long') return 'brand';
  if (type === 'recovery') return 'info';
  if (type === 'rest') return 'neutral';
  return 'info';
}

function hasStructuredDetails(day: ScheduleDayPlan): boolean {
  return Boolean(
    day.roundsSummary?.trim() ||
      day.warmup?.trim() ||
      day.mainSet?.trim() ||
      day.cooldown?.trim() ||
      day.effortGuidance?.trim() ||
      day.workoutFormat?.trim()
  );
}

export function WeeklyScheduleCard({
  schedule,
  activePlanPeriod = 'weekly',
  todayDateKey,
  onSaveSchedule,
  isSignedIn,
}: WeeklyScheduleCardProps) {
  const effectiveTodayKey = todayDateKey || getLocalDateKey();
  const [isCreatingDraft, setIsCreatingDraft] = useState(false);
  const [draftDays, setDraftDays] = useState<ScheduleDayPlan[]>(
    () => schedule?.days ?? createDefaultScheduleDays()
  );
  const [presetName, setPresetName] = useState<string | null>(
    schedule?.presetName ?? null
  );
  const [sourcePlanId, setSourcePlanId] = useState<string | null>(
    schedule?.sourcePlanId ?? null
  );
  const [sourcePlanTitle, setSourcePlanTitle] = useState<string | null>(
    schedule?.sourcePlanTitle ?? null
  );
  const [sourceWeekNumber, setSourceWeekNumber] = useState<number | null>(
    schedule?.sourceWeekNumber ?? null
  );
  const [expandedDays, setExpandedDays] = useState<Partial<Record<WeekDayKey, boolean>>>({});
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (schedule) {
      setDraftDays(schedule.days);
      setPresetName(schedule.presetName ?? null);
      setSourcePlanId(schedule.sourcePlanId ?? null);
      setSourcePlanTitle(schedule.sourcePlanTitle ?? null);
      setSourceWeekNumber(schedule.sourceWeekNumber ?? null);
      setIsCreatingDraft(false);
    } else {
      setPresetName(null);
      setSourcePlanId(null);
      setSourcePlanTitle(null);
      setSourceWeekNumber(null);
    }
  }, [schedule]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const weekEntries = buildLocalWeekDays(effectiveTodayKey);
  const todayKey = getDayKeyForLocalDateKey(effectiveTodayKey);
  const restCount = countRestDays(draftDays);
  const isAiSchedule = Boolean(
    sourcePlanId &&
      sourcePlanId !== PROFILE_CUSTOM_PLAN_ID &&
      sourcePlanId !== WEEK_4_PRESET_PLAN_ID
  );

  const toggleDayDetails = (day: WeekDayKey) => {
    setExpandedDays((prev) => ({ ...prev, [day]: !prev[day] }));
  };

  const handleTypeChange = (day: WeekDayKey, nextType: ScheduledWorkoutType) => {
    const currentDay = draftDays.find((d) => d.day === day);
    if (!currentDay || currentDay.type === nextType) return;

    if (!isAiSchedule && nextType === 'rest' && restCount >= MAX_REST_DAYS_PER_WEEK) {
      setError(
        `Maximum ${MAX_REST_DAYS_PER_WEEK} rest days per week allowed. Change another rest day first.`
      );
      setSavedNotice(false);
      return;
    }

    if (isAiSchedule && nextType === 'rest' && restCount >= 6) {
      setError('At least 1 active training day is required per week.');
      setSavedNotice(false);
      return;
    }

    setError(null);
    setSavedNotice(false);
    if (!isAiSchedule) {
      setPresetName(null);
    }
    setDraftDays((prev) =>
      prev.map((item) => {
        if (item.day !== day) return item;
        const shouldReplaceTitle =
          item.title.trim() === '' ||
          item.title === 'Rest Day' ||
          item.title === getWorkoutTypeLabel(item.type);
        return {
          ...item,
          type: nextType,
          title: shouldReplaceTitle
            ? nextType === 'rest'
              ? 'Rest Day'
              : getWorkoutTypeLabel(nextType)
            : item.title,
        };
      })
    );
  };

  const handleFieldChange = (
    day: WeekDayKey,
    field: 'title' | 'details',
    value: string
  ) => {
    setError(null);
    setSavedNotice(false);
    if (!isAiSchedule) {
      setPresetName(null);
    }
    setDraftDays((prev) =>
      prev.map((item) =>
        item.day === day ? { ...item, [field]: value } : item
      )
    );
  };

  const handleLoadWeek4Preset = () => {
    const preset = buildWeek4PresetSchedule();
    setDraftDays(preset.days);
    setPresetName(preset.presetName ?? 'Week 4 Preset');
    setSourcePlanId(WEEK_4_PRESET_PLAN_ID);
    setSourcePlanTitle('Week 4 Preset');
    setSourceWeekNumber(1);
    setExpandedDays({});
    setIsCreatingDraft(true);
    setError(null);
    setSavedNotice(false);
  };

  const handleStartCustomSchedule = () => {
    setDraftDays(createDefaultScheduleDays());
    setPresetName(null);
    setSourcePlanId(PROFILE_CUSTOM_PLAN_ID);
    setSourcePlanTitle('Custom Weekly Schedule');
    setSourceWeekNumber(1);
    setExpandedDays({});
    setIsCreatingDraft(true);
    setError(null);
    setSavedNotice(false);
  };

  const handleSave = () => {
    const validation = validateWeeklySchedule(draftDays, {
      allowExtraRestDays: isAiSchedule,
    });
    if (!validation.valid) {
      setError(validation.error);
      setSavedNotice(false);
      return;
    }

    setError(null);
    const nextSchedule: WeeklySchedule = {
      days: draftDays.map((d) => {
        const cleaned: ScheduleDayPlan = {
          day: d.day,
          type: d.type,
          title: d.title.trim().slice(0, 60),
          details: d.details.trim().slice(0, 140),
        };
        if (d.workoutFormat !== undefined) cleaned.workoutFormat = d.workoutFormat;
        if (d.roundsSummary !== undefined) cleaned.roundsSummary = d.roundsSummary;
        if (d.durationMin !== undefined) cleaned.durationMin = d.durationMin;
        if (d.distanceKm !== undefined) cleaned.distanceKm = d.distanceKm;
        if (d.warmup !== undefined) cleaned.warmup = d.warmup;
        if (d.mainSet !== undefined) cleaned.mainSet = d.mainSet;
        if (d.cooldown !== undefined) cleaned.cooldown = d.cooldown;
        if (d.effortGuidance !== undefined) cleaned.effortGuidance = d.effortGuidance;
        if (d.sourcePlanId !== undefined) cleaned.sourcePlanId = d.sourcePlanId;
        if (d.sourceSessionId !== undefined) cleaned.sourceSessionId = d.sourceSessionId;
        if (d.weekNumber !== undefined) cleaned.weekNumber = d.weekNumber;
        if (d.status !== undefined) cleaned.status = d.status;
        if (d.completedAtIso !== undefined) cleaned.completedAtIso = d.completedAtIso;
        if (d.completedDateKey !== undefined) cleaned.completedDateKey = d.completedDateKey;
        if (d.perceivedDifficulty !== undefined) cleaned.perceivedDifficulty = d.perceivedDifficulty;
        if (d.feedbackNote !== undefined) cleaned.feedbackNote = d.feedbackNote;
        return cleaned;
      }),
      updatedAtIso: new Date().toISOString(),
      presetName,
      sourcePlanId,
      sourcePlanTitle,
      sourceWeekNumber,
    };
    onSaveSchedule(nextSchedule);
    setIsCreatingDraft(false);
    setSavedNotice(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedNotice(false);
    }, 2400);
  };

  if (!schedule && !isCreatingDraft) {
    return (
      <Card
        as="section"
        aria-label="Weekly running schedule"
        padding="md"
        className="space-y-4 sm:p-6"
      >
        <SectionHeader
          title="Weekly Schedule"
          description="No active schedule yet. Start a custom 7-day plan or load the Week 4 Preset."
          icon={<CalendarDays className="h-4.5 w-4.5" />}
        />
        <div className="flex flex-wrap gap-2.5">
          <Button variant="primary" size="md" onClick={handleStartCustomSchedule}>
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            <span>Create Custom Schedule</span>
          </Button>
          <Button variant="outline" size="md" onClick={handleLoadWeek4Preset}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Load Week 4 Preset</span>
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card
      as="section"
      aria-label="Weekly running schedule"
      padding="md"
      className="space-y-4 sm:p-6"
    >
      <SectionHeader
        title="Weekly Schedule"
        description={
          isAiSchedule
            ? 'Synced from your approved AI Coach plan. Tap Details on any day to view warm-up, intervals, and recovery.'
            : 'Customize your 7-day plan (strictly max 2 rest days per week).'
        }
        icon={<CalendarDays className="h-4.5 w-4.5" />}
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={handleLoadWeek4Preset}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Load Week 4 Preset</span>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <InfoChip
          tone={
            isAiSchedule
              ? 'neutral'
              : restCount > MAX_REST_DAYS_PER_WEEK
                ? 'error'
                : restCount === MAX_REST_DAYS_PER_WEEK
                  ? 'warning'
                  : 'neutral'
          }
          tabular
        >
          {isAiSchedule
            ? `${restCount} rest ${restCount === 1 ? 'day' : 'days'} (AI plan)`
            : `${restCount}/${MAX_REST_DAYS_PER_WEEK} rest days`}
        </InfoChip>
        {sourcePlanTitle && (
          <StatusBadge tone="brand">
            AI Coach Plan{sourceWeekNumber ? ` · W${sourceWeekNumber}` : ''}
          </StatusBadge>
        )}
        {!sourcePlanTitle && presetName && (
          <StatusBadge tone="brand">{presetName}</StatusBadge>
        )}
        <span className="er-caption">
          {isSignedIn
            ? 'Saved on device & synced to account'
            : 'Saved locally on this device'}
        </span>
      </div>

      {sourcePlanTitle && (
        <p
          dir="auto"
          className="rounded-er-sm border border-er-brand-border bg-er-brand-soft/40 px-3 py-2 text-xs text-er-secondary"
        >
          Active plan: <span className="font-semibold text-er-primary">{sourcePlanTitle}</span>
          {sourceWeekNumber ? ` (Week ${sourceWeekNumber})` : ''}
        </p>
      )}

      <div className="divide-y divide-er-divider overflow-hidden rounded-er-md border border-er-border bg-er-surface-alt">
        {draftDays.map((item) => {
          const meta = getDayMeta(item.day);
          const isToday = item.day === todayKey;
          const dateEntry = weekEntries.find((w) => w.dayKey === item.day);
          const dayStatus = dateEntry
            ? getEffectiveDayStatus(item, dateEntry.dateKey, activePlanPeriod)
            : (item.status ?? 'upcoming');
          const canExpand = hasStructuredDetails(item);
          const isExpanded = Boolean(expandedDays[item.day]);
          const formatLabel = item.workoutFormat
            ? FORMAT_LABELS[item.workoutFormat] ?? item.workoutFormat
            : null;

          return (
            <div
              key={item.day}
              className={`space-y-2.5 p-3 sm:p-3.5 ${
                isToday ? 'bg-er-brand-soft/45' : 'bg-er-surface'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold uppercase tracking-wide text-er-primary">
                    {meta.shortLabel}
                  </span>
                  <StatusBadge tone={getWorkoutBadgeTone(item.type)}>
                    {getWorkoutTypeLabel(item.type)}
                  </StatusBadge>
                  {formatLabel && item.workoutFormat !== item.type && (
                    <InfoChip tone="neutral">{formatLabel}</InfoChip>
                  )}
                  {dayStatus === 'completed' && (
                    <StatusBadge tone="success" icon={<Check className="h-3 w-3" />}>
                      Done
                    </StatusBadge>
                  )}
                  {dayStatus === 'skipped' && (
                    <StatusBadge tone="neutral">Skipped</StatusBadge>
                  )}
                  {isToday && <InfoChip tone="brand">Today</InfoChip>}
                </div>

                <div className="flex items-center gap-1.5">
                  {canExpand && (
                    <button
                      type="button"
                      onClick={() => toggleDayDetails(item.day)}
                      aria-expanded={isExpanded}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-er-sm border border-er-border bg-er-surface px-2.5 text-[11px] font-semibold text-er-brand-soft-fg transition-colors hover:border-er-brand-border"
                    >
                      <span>{isExpanded ? 'Hide' : 'Details'}</span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <select
                    aria-label={`${meta.fullLabel} workout type`}
                    value={item.type}
                    onChange={(e) =>
                      handleTypeChange(
                        item.day,
                        e.target.value as ScheduledWorkoutType
                      )
                    }
                    className="min-h-[36px] rounded-er-sm border border-er-border bg-er-surface px-2.5 py-1 text-xs font-semibold text-er-primary transition-colors hover:border-er-border-strong focus:border-er-brand"
                  >
                    {WORKOUT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  maxLength={60}
                  dir="auto"
                  aria-label={`${meta.fullLabel} workout title`}
                  placeholder="Workout title"
                  value={item.title}
                  onChange={(e) =>
                    handleFieldChange(item.day, 'title', e.target.value)
                  }
                  className="min-h-[38px] w-full rounded-er-sm border border-er-border bg-er-surface px-3 py-1.5 text-xs font-semibold text-er-primary placeholder:text-er-muted focus:border-er-brand"
                />
                <input
                  type="text"
                  maxLength={140}
                  dir="auto"
                  aria-label={`${meta.fullLabel} workout details`}
                  placeholder="Distance, pacing, or recovery note"
                  value={item.details}
                  onChange={(e) =>
                    handleFieldChange(item.day, 'details', e.target.value)
                  }
                  className="min-h-[38px] w-full rounded-er-sm border border-er-border bg-er-surface px-3 py-1.5 text-xs text-er-secondary placeholder:text-er-muted focus:border-er-brand"
                />
              </div>

              {canExpand && isExpanded && (
                <div
                  dir="auto"
                  className="space-y-2 rounded-er-sm border border-er-border bg-er-surface-alt p-3 text-xs text-er-secondary"
                >
                  {(item.durationMin && item.durationMin > 0) ||
                  (item.distanceKm !== null && item.distanceKm !== undefined && item.distanceKm > 0) ||
                  formatLabel ? (
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-er-muted">
                      {formatLabel && <span>{formatLabel}</span>}
                      {item.durationMin && item.durationMin > 0 && (
                        <span>· {item.durationMin} min</span>
                      )}
                      {item.distanceKm !== null &&
                        item.distanceKm !== undefined &&
                        item.distanceKm > 0 && (
                          <span>· {item.distanceKm.toFixed(1)} km</span>
                        )}
                    </div>
                  ) : null}

                  {item.roundsSummary && (
                    <p className="rounded-er-sm border border-er-brand-border bg-er-brand-soft/50 px-2.5 py-1.5 font-semibold text-er-brand-soft-fg">
                      Structure: {item.roundsSummary}
                    </p>
                  )}

                  {item.effortGuidance && (
                    <p>
                      <span className="font-semibold text-er-primary">Effort: </span>
                      {item.effortGuidance}
                    </p>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {item.warmup && (
                      <div>
                        <span className="block font-semibold text-er-brand-soft-fg">
                          Warm-up
                        </span>
                        <span>{item.warmup}</span>
                      </div>
                    )}
                    {item.mainSet && (
                      <div>
                        <span className="block font-semibold text-er-brand-soft-fg">
                          Main Set
                        </span>
                        <span>{item.mainSet}</span>
                      </div>
                    )}
                    {item.cooldown && (
                      <div>
                        <span className="block font-semibold text-er-brand-soft-fg">
                          Cool-down
                        </span>
                        <span>{item.cooldown}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <p
          className="rounded-er-sm border border-er-error-border bg-er-error-bg px-3 py-2 text-xs font-medium text-er-error-fg"
          role="alert"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-0.5">
        <Button
          variant="primary"
          size="md"
          onClick={handleSave}
          className="w-full sm:w-auto"
        >
          {savedNotice && <Check className="h-4 w-4" aria-hidden="true" />}
          <span>{savedNotice ? 'Schedule Saved' : 'Save Schedule'}</span>
        </Button>

        {savedNotice && (
          <span
            className="text-xs font-semibold text-er-success-fg"
            role="status"
          >
            Today&apos;s Run strip updated.
          </span>
        )}
      </div>
    </Card>
  );
}
