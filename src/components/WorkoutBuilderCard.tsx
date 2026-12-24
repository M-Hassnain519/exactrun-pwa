import { useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Pencil,
  Play,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  CustomWorkout,
  CustomWorkoutCategory,
  IntervalUnit,
  SchedulePlacementConfirmation,
} from '../types/community';
import type { WeekDayKey, WeeklySchedule } from '../types/run';
import {
  buildWorkoutPreview,
  formatIntervalValue,
  RACE_PREP_TEMPLATES,
  validateCustomWorkout,
} from '../utils/workoutBuilder';
import {
  Button,
  Card,
  Dialog,
  Divider,
  EmptyState,
  InfoChip,
  Input,
  SectionHeader,
  SegmentedControl,
  StatusBadge,
} from './ui';

const WEEKDAYS: Array<{ key: WeekDayKey; label: string }> = [
  { key: 'mon', label: 'Mon' },
  { key: 'tue', label: 'Tue' },
  { key: 'wed', label: 'Wed' },
  { key: 'thu', label: 'Thu' },
  { key: 'fri', label: 'Fri' },
  { key: 'sat', label: 'Sat' },
  { key: 'sun', label: 'Sun' },
];

const CATEGORY_OPTIONS: Array<{ value: CustomWorkoutCategory; label: string }> = [
  { value: 'intervals', label: 'Intervals' },
  { value: 'run_walk', label: 'Run/Walk' },
  { value: 'tempo', label: 'Tempo' },
  { value: 'race_prep', label: 'Race Prep' },
];

interface WorkoutBuilderCardProps {
  workouts: CustomWorkout[];
  profileAge: number | null;
  weeklySchedule: WeeklySchedule | null;
  onSaveWorkout: (workout: CustomWorkout) => void;
  onDeleteWorkout: (workoutId: string) => void;
  onStartWorkout: (workout: CustomWorkout) => void;
  onConfirmScheduleDay: (workout: CustomWorkout, day: WeekDayKey) => void;
}

function makeBlankDraft(): Partial<CustomWorkout> {
  return {
    title: '',
    category: 'intervals',
    rounds: 4,
    workValue: 400,
    workUnit: 'meters',
    recoveryValue: 90,
    recoveryUnit: 'seconds',
    targetPaceSecPerKm: null,
    warmupMin: 6,
    cooldownMin: 5,
    notes: '',
  };
}

export function WorkoutBuilderCard({
  workouts,
  profileAge,
  weeklySchedule,
  onSaveWorkout,
  onDeleteWorkout,
  onStartWorkout,
  onConfirmScheduleDay,
}: WorkoutBuilderCardProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<CustomWorkout>>(makeBlankDraft());
  const [paceInput, setPaceInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [pendingSchedule, setPendingSchedule] = useState<SchedulePlacementConfirmation | null>(
    null
  );
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);

  const openNewEditor = (template?: CustomWorkout) => {
    setFormError(null);
    if (template) {
      setDraft({
        ...template,
        id: undefined,
        isTemplate: false,
      });
      setPaceInput(
        template.targetPaceSecPerKm
          ? `${Math.floor(template.targetPaceSecPerKm / 60)}:${String(
              Math.round(template.targetPaceSecPerKm % 60)
            ).padStart(2, '0')}`
          : ''
      );
    } else {
      setDraft(makeBlankDraft());
      setPaceInput('');
    }
    setEditorOpen(true);
  };

  const openEditEditor = (workout: CustomWorkout) => {
    setFormError(null);
    setDraft({ ...workout });
    setPaceInput(
      workout.targetPaceSecPerKm
        ? `${Math.floor(workout.targetPaceSecPerKm / 60)}:${String(
            Math.round(workout.targetPaceSecPerKm % 60)
          ).padStart(2, '0')}`
        : ''
    );
    setEditorOpen(true);
  };

  const parsedPaceSec = useMemo<number | null | 'invalid'>(() => {
    const clean = paceInput.trim();
    if (!clean) return null;
    const parts = clean.split(':');
    if (parts.length !== 2) return 'invalid';
    const min = Number(parts[0]);
    const sec = Number(parts[1]);
    if (!Number.isInteger(min) || !Number.isInteger(sec) || sec < 0 || sec >= 60) {
      return 'invalid';
    }
    return min * 60 + sec;
  }, [paceInput]);

  const livePreview = useMemo(() => {
    const safeDraft: CustomWorkout = {
      id: draft.id || 'preview',
      title: draft.title || 'Custom Workout',
      category: draft.category || 'intervals',
      rounds: Math.min(20, Math.max(1, Number(draft.rounds) || 1)),
      workValue: Math.max(15, Number(draft.workValue) || 400),
      workUnit: draft.workUnit === 'seconds' ? 'seconds' : 'meters',
      recoveryValue: Math.max(15, Number(draft.recoveryValue) || 60),
      recoveryUnit: draft.recoveryUnit === 'meters' ? 'meters' : 'seconds',
      targetPaceSecPerKm: typeof parsedPaceSec === 'number' ? parsedPaceSec : null,
      warmupMin: Math.min(30, Math.max(0, Number(draft.warmupMin ?? 5))),
      cooldownMin: Math.min(30, Math.max(0, Number(draft.cooldownMin ?? 5))),
      notes: draft.notes || '',
      createdAtIso: draft.createdAtIso || new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    };
    return buildWorkoutPreview(safeDraft, profileAge);
  }, [draft, parsedPaceSec, profileAge]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (parsedPaceSec === 'invalid') {
      setFormError('Enter target pace as M:SS (e.g. 5:30), or leave blank.');
      return;
    }
    const result = validateCustomWorkout({
      ...draft,
      targetPaceSecPerKm: parsedPaceSec,
    });
    if (!result.valid) {
      setFormError(result.error);
      return;
    }
    onSaveWorkout(result.workout);
    setEditorOpen(false);
  };

  const existingDayPlan = useMemo(() => {
    if (!pendingSchedule || !weeklySchedule) return null;
    return weeklySchedule.days.find((d) => d.day === pendingSchedule.day) ?? null;
  }, [pendingSchedule, weeklySchedule]);

  return (
    <Card as="section" aria-label="Custom workout builder" padding="md" className="space-y-4 sm:p-6">
      <SectionHeader
        title="Custom Workouts & Race Prep"
        description="Build interval or run/walk sessions, preview age-appropriate recovery, launch Live Run, or add to your schedule."
        action={
          <Button variant="primary" size="sm" onClick={() => openNewEditor()}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Workout
          </Button>
        }
      />

      {scheduleNotice && (
        <div className="flex items-center gap-2 rounded-er-sm border border-er-brand-border bg-er-brand-soft/60 px-3 py-2 text-xs font-semibold text-er-brand-soft-fg">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{scheduleNotice}</span>
        </div>
      )}

      {/* Race Prep Templates */}
      <div className="space-y-2">
        <div className="er-label text-er-muted">Quick Race-Prep Templates</div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {RACE_PREP_TEMPLATES.map((tpl) => {
            const preview = buildWorkoutPreview(tpl, profileAge);
            return (
              <Card key={tpl.id} variant="muted" padding="sm" className="flex flex-col justify-between gap-2.5 p-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-er-primary">{tpl.title}</span>
                    <InfoChip tone="neutral">{preview.estimatedMinutes}m</InfoChip>
                  </div>
                  <p className="er-caption font-mono tabular-nums">
                    {tpl.rounds}×{formatIntervalValue(tpl.workValue, tpl.workUnit)} ·{' '}
                    {formatIntervalValue(tpl.recoveryValue, tpl.recoveryUnit)} rec
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="outline" size="sm" onClick={() => openNewEditor(tpl)}>
                    Customize
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => onStartWorkout(tpl)}>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Start
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      <Divider />

      {/* Saved Custom Workouts */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="er-label text-er-muted">Your Saved Workouts ({workouts.length})</div>
        </div>

        {workouts.length === 0 ? (
          <EmptyState
            icon={<Plus className="h-5 w-5" />}
            title="No custom workouts saved"
            description="Create a workout from scratch or customize any race-prep template above."
          />
        ) : (
          <div className="space-y-2.5">
            {workouts.map((wk) => {
              const preview = buildWorkoutPreview(wk, profileAge);
              return (
                <Card key={wk.id} variant="muted" padding="sm" className="space-y-2.5 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-er-primary">{wk.title}</span>
                        <StatusBadge tone="brand">{wk.category.replace('_', ' ')}</StatusBadge>
                      </div>
                      <p className="er-caption mt-0.5 font-mono tabular-nums">
                        {wk.rounds}×{formatIntervalValue(wk.workValue, wk.workUnit)} /{' '}
                        {formatIntervalValue(wk.recoveryValue, wk.recoveryUnit)} rec · ~
                        {preview.estimatedMinutes} min
                      </p>
                      <p className="mt-1 text-xs text-er-secondary">{preview.ageGuidance}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <Button variant="primary" size="sm" onClick={() => onStartWorkout(wk)}>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Start
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setPendingSchedule({ workout: wk, day: 'tue' })}
                    >
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add to Schedule
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => openEditEditor(wk)}>
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      variant="destructiveSoft"
                      size="sm"
                      aria-label={`Delete ${wk.title}`}
                      onClick={() => onDeleteWorkout(wk.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Workout Dialog */}
      {editorOpen && (
        <Dialog
          title={draft.id ? 'Edit Custom Workout' : 'Build Custom Workout'}
          subtitle="Live preview includes age-appropriate progressive recovery guidance."
          maxWidth="lg"
          onClose={() => setEditorOpen(false)}
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setEditorOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" form="custom-workout-form" variant="primary" size="sm">
                Save Workout
              </Button>
            </>
          }
        >
          <form id="custom-workout-form" onSubmit={handleSave} className="space-y-4">
            <Input
              id="wk-title"
              label="Workout Title"
              placeholder="e.g. Tuesday 400m Repeats"
              value={draft.title || ''}
              onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
              maxLength={60}
            />

            <div>
              <div className="mb-1.5 text-xs font-semibold text-er-secondary">Workout Type</div>
              <SegmentedControl<CustomWorkoutCategory>
                ariaLabel="Workout category"
                value={draft.category || 'intervals'}
                onChange={(val) => setDraft((p) => ({ ...p, category: val }))}
                options={CATEGORY_OPTIONS}
                fullWidth
                size="sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input
                id="wk-rounds"
                label="Reps / Rounds"
                type="number"
                min={1}
                max={20}
                tabular
                value={String(draft.rounds ?? 4)}
                onChange={(e) => setDraft((p) => ({ ...p, rounds: Number(e.target.value) }))}
              />
              <Input
                id="wk-work-val"
                label={`Work (${draft.workUnit || 'meters'})`}
                type="number"
                min={draft.workUnit === 'seconds' ? 15 : 50}
                max={draft.workUnit === 'seconds' ? 3600 : 5000}
                tabular
                value={String(draft.workValue ?? 400)}
                onChange={(e) => setDraft((p) => ({ ...p, workValue: Number(e.target.value) }))}
              />
              <div className="flex flex-col justify-end">
                <SegmentedControl<IntervalUnit>
                  ariaLabel="Work unit"
                  value={draft.workUnit || 'meters'}
                  onChange={(u) =>
                    setDraft((p) => ({
                      ...p,
                      workUnit: u,
                      workValue: u === 'seconds' ? 120 : 400,
                    }))
                  }
                  options={[
                    { value: 'meters', label: 'Meters' },
                    { value: 'seconds', label: 'Seconds' },
                  ]}
                  fullWidth
                  size="sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input
                id="wk-rec-val"
                label={`Recovery (${draft.recoveryUnit || 'seconds'})`}
                type="number"
                min={draft.recoveryUnit === 'seconds' ? 15 : 50}
                max={draft.recoveryUnit === 'seconds' ? 900 : 2000}
                tabular
                value={String(draft.recoveryValue ?? 90)}
                onChange={(e) => setDraft((p) => ({ ...p, recoveryValue: Number(e.target.value) }))}
              />
              <div className="flex flex-col justify-end">
                <SegmentedControl<IntervalUnit>
                  ariaLabel="Recovery unit"
                  value={draft.recoveryUnit || 'seconds'}
                  onChange={(u) =>
                    setDraft((p) => ({
                      ...p,
                      recoveryUnit: u,
                      recoveryValue: u === 'seconds' ? 90 : 200,
                    }))
                  }
                  options={[
                    { value: 'seconds', label: 'Seconds' },
                    { value: 'meters', label: 'Meters' },
                  ]}
                  fullWidth
                  size="sm"
                />
              </div>
              <Input
                id="wk-pace"
                label="Target Pace (optional)"
                placeholder="5:30"
                suffix="/km"
                tabular
                value={paceInput}
                onChange={(e) => setPaceInput(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                id="wk-warmup"
                label="Warm-Up"
                type="number"
                min={0}
                max={30}
                suffix="min"
                tabular
                value={String(draft.warmupMin ?? 6)}
                onChange={(e) => setDraft((p) => ({ ...p, warmupMin: Number(e.target.value) }))}
              />
              <Input
                id="wk-cooldown"
                label="Cool-Down"
                type="number"
                min={0}
                max={30}
                suffix="min"
                tabular
                value={String(draft.cooldownMin ?? 5)}
                onChange={(e) => setDraft((p) => ({ ...p, cooldownMin: Number(e.target.value) }))}
              />
            </div>

            <div>
              <label htmlFor="wk-notes" className="mb-1.5 block text-xs font-semibold text-er-secondary">
                Coaching Notes (optional)
              </label>
              <textarea
                id="wk-notes"
                rows={2}
                maxLength={240}
                value={draft.notes || ''}
                onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
                placeholder="e.g. Stay relaxed through shoulders on final two reps."
                className="w-full rounded-er-md border border-er-border bg-er-surface px-3.5 py-2 text-sm text-er-primary placeholder:text-er-disabled focus:border-er-brand"
              />
            </div>

            {/* Live Preview + Age-Appropriate Guidance */}
            <Card variant="muted" padding="sm" className="space-y-2.5 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="er-label text-er-muted">Live Session Preview</span>
                <InfoChip tone="brand" tabular>
                  ~{livePreview.estimatedMinutes} min · {livePreview.recommendedDaysPerWeek}
                </InfoChip>
              </div>
              <ul className="space-y-1.5 text-xs">
                {livePreview.steps.map((step, i) => (
                  <li key={`${step.kind}-${i}`} className="flex gap-2">
                    <span className="font-semibold text-er-primary">{step.label}:</span>
                    <span className="text-er-secondary">{step.detail}</span>
                  </li>
                ))}
              </ul>
              <div className="flex items-start gap-2 rounded-er-sm border border-er-warning-border bg-er-warning-bg px-2.5 py-2 text-[11px] text-er-warning-fg">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{livePreview.ageGuidance}</span>
              </div>
            </Card>

            {formError && (
              <p className="text-xs font-medium text-er-error-fg" role="alert">
                {formError}
              </p>
            )}
          </form>
        </Dialog>
      )}

      {/* Explicit Schedule Placement Confirmation Dialog */}
      {pendingSchedule && (
        <Dialog
          title="Confirm Schedule Update"
          subtitle={`Place "${pendingSchedule.workout.title}" into your unified weekly schedule`}
          icon={<CalendarPlus className="h-5 w-5" />}
          maxWidth="md"
          onClose={() => setPendingSchedule(null)}
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setPendingSchedule(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  onConfirmScheduleDay(pendingSchedule.workout, pendingSchedule.day);
                  setScheduleNotice(
                    `Added "${pendingSchedule.workout.title}" to ${pendingSchedule.day.toUpperCase()} in your unified schedule.`
                  );
                  setPendingSchedule(null);
                  setTimeout(() => setScheduleNotice(null), 4000);
                }}
              >
                Confirm &amp; Update Day
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 text-xs font-semibold text-er-secondary">Select Day</div>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAYS.map((d) => {
                  const selected = pendingSchedule.day === d.key;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => setPendingSchedule({ ...pendingSchedule, day: d.key })}
                      className={`min-h-[40px] rounded-er-sm border text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-er-brand bg-er-brand text-er-brand-fg'
                          : 'border-er-border bg-er-surface-alt text-er-secondary hover:bg-er-surface-muted'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {existingDayPlan && (
              <Card variant="muted" padding="sm" className="space-y-1 text-xs">
                <div className="font-semibold text-er-primary">
                  Current {pendingSchedule.day.toUpperCase()} workout (will be replaced):
                </div>
                <div className="text-er-secondary">
                  {existingDayPlan.title} — {existingDayPlan.details}
                </div>
              </Card>
            )}

            <p className="er-caption">
              Nothing in your active schedule changes until you press Confirm &amp; Update Day.
            </p>
          </div>
        </Dialog>
      )}
    </Card>
  );
}
