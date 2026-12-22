import { ChevronRight, Sparkles, Target } from 'lucide-react';

interface ActiveCoachPlanSummary {
  title: string;
  completedCount: number;
  activeSessions: number;
}

interface CoachHomeCardProps {
  onOpenCoach: () => void;
  activePlanSummary?: ActiveCoachPlanSummary | null;
}

export function CoachHomeCard({
  onOpenCoach,
  activePlanSummary = null,
}: CoachHomeCardProps) {
  const progressPct =
    activePlanSummary && activePlanSummary.activeSessions > 0
      ? Math.min(
          100,
          Math.round(
            (activePlanSummary.completedCount / activePlanSummary.activeSessions) * 100
          )
        )
      : 0;

  return (
    <button
      type="button"
      onClick={onOpenCoach}
      aria-label="Open ExactRun AI Running Coach"
      className="group relative w-full overflow-hidden rounded-er-lg border border-er-brand-border bg-er-surface p-4 text-left text-er-primary shadow-er-card transition-all duration-150 hover:border-er-brand hover:bg-er-surface-elevated active:scale-[0.99] sm:p-5"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full bg-er-brand-soft blur-2xl transition-opacity duration-200 group-hover:opacity-100"
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-er-md border border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg">
            <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-base font-bold tracking-tight text-er-primary sm:text-lg">
                ExactRun AI Coach
              </span>
              <span className="rounded-sm border border-er-brand-border bg-er-brand-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-er-brand-soft-fg">
                Beta
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-er-secondary sm:text-[13px]">
              Personalised plans, pacing advice &amp; feedback based on your runs.
            </p>
          </div>
        </div>

        <span className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-er-border bg-er-surface-muted text-er-brand-soft-fg transition-transform duration-150 group-hover:translate-x-0.5 group-hover:border-er-brand-border">
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>

      {activePlanSummary ? (
        <div className="relative mt-4 rounded-er-md border border-er-border bg-er-surface-alt px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="flex min-w-0 items-center gap-1.5 font-semibold text-er-primary">
              <Target className="h-3.5 w-3.5 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
              <span className="truncate">{activePlanSummary.title}</span>
            </span>
            <span className="shrink-0 font-mono font-semibold tabular-nums text-er-brand-soft-fg">
              {activePlanSummary.completedCount}/{activePlanSummary.activeSessions}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-er-surface-muted">
            <div
              className="h-full rounded-full bg-er-brand transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="relative mt-3.5 flex items-center justify-between border-t border-er-divider pt-3 text-xs">
          <span className="text-er-muted">
            Ask about pacing, recovery, or build a custom plan
          </span>
          <span className="shrink-0 font-semibold text-er-brand-soft-fg whitespace-nowrap">
            Open Coach
          </span>
        </div>
      )}
    </button>
  );
}
