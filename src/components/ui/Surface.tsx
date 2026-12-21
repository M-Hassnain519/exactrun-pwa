import { HTMLAttributes, ReactNode } from 'react';

export type CardVariant = 'default' | 'muted' | 'elevated';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
  as?: 'div' | 'section' | 'article' | 'main';
}

const CARD_VARIANT_CLASSES: Record<CardVariant, string> = {
  default: 'border border-er-border bg-er-surface shadow-er-card',
  muted: 'border border-er-border bg-er-surface-alt',
  elevated: 'border border-er-border bg-er-surface-elevated shadow-er-elevated',
};

const CARD_PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-3 sm:p-4',
  md: 'p-4 sm:p-5',
  lg: 'p-5 sm:p-6',
};

export function Card({
  variant = 'default',
  padding = 'md',
  as = 'div',
  className = '',
  children,
  ...rest
}: CardProps) {
  const Component = as;
  return (
    <Component
      className={`rounded-er-lg text-er-primary ${CARD_VARIANT_CLASSES[variant]} ${CARD_PADDING_CLASSES[padding]} ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}

export interface SectionHeaderProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  description,
  icon,
  action,
  className = '',
}: SectionHeaderProps) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 ${className}`}>
      <div className="flex min-w-0 items-start gap-2.5">
        {icon && (
          <span className="mt-0.5 shrink-0 text-er-brand-soft-fg" aria-hidden="true">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="er-section-title">{title}</h2>
          {description && <p className="er-caption mt-0.5">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export interface DividerProps {
  className?: string;
}

export function Divider({ className = '' }: DividerProps) {
  return <hr className={`border-0 border-t border-er-divider ${className}`} />;
}
