import { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

export interface LoadingStateProps {
  label?: string;
  compact?: boolean;
  className?: string;
}

export function LoadingState({
  label = 'Loading...',
  compact = false,
  className = '',
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-2.5 text-center text-er-muted ${
        compact ? 'py-4' : 'py-10 px-4'
      } ${className}`}
    >
      <RefreshCw
        className={`${compact ? 'h-4 w-4' : 'h-6 w-6'} animate-spin text-er-brand`}
        aria-hidden="true"
      />
      <span className={compact ? 'text-xs font-medium' : 'text-sm font-medium'}>
        {label}
      </span>
    </div>
  );
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-2.5 rounded-er-lg border border-dashed border-er-border-strong bg-er-surface-alt px-5 py-8 text-center ${className}`}
    >
      {icon && (
        <span
          className="flex h-11 w-11 items-center justify-center rounded-er-md bg-er-surface-muted text-er-muted"
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
      <h3 className="text-sm font-semibold text-er-primary">{title}</h3>
      {description && (
        <p className="max-w-sm text-xs leading-relaxed text-er-muted">
          {description}
        </p>
      )}
      {action && <div className="pt-1.5">{action}</div>}
    </div>
  );
}
