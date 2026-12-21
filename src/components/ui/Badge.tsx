import { ReactNode } from 'react';

export type BadgeTone =
  | 'neutral'
  | 'brand'
  | 'success'
  | 'warning'
  | 'error'
  | 'info';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'border-er-border bg-er-surface-muted text-er-secondary',
  brand: 'border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg',
  success: 'border-er-success-border bg-er-success-bg text-er-success-fg',
  warning: 'border-er-warning-border bg-er-warning-bg text-er-warning-fg',
  error: 'border-er-error-border bg-er-error-bg text-er-error-fg',
  info: 'border-er-info-border bg-er-info-bg text-er-info-fg',
};

export interface StatusBadgeProps {
  tone?: BadgeTone;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function StatusBadge({
  tone = 'neutral',
  icon,
  children,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {icon && (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </span>
  );
}

export interface InfoChipProps {
  tone?: BadgeTone;
  tabular?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function InfoChip({
  tone = 'neutral',
  tabular = false,
  icon,
  children,
  className = '',
}: InfoChipProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-er-sm border px-2 py-0.5 text-[11px] font-semibold leading-tight whitespace-nowrap ${TONE_CLASSES[tone]} ${tabular ? 'font-mono tabular-nums' : ''} ${className}`}
    >
      {icon && (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </span>
  );
}
