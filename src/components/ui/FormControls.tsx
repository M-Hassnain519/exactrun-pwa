import { forwardRef, InputHTMLAttributes, ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  labelIcon?: ReactNode;
  suffix?: string;
  helperText?: string;
  error?: string | null;
  tabular?: boolean;
  compactLabel?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    labelIcon,
    suffix,
    helperText,
    error,
    tabular = false,
    compactLabel = false,
    className = '',
    ...rest
  },
  ref
) {
  return (
    <div className="min-w-0">
      {label && (
        <label
          htmlFor={id}
          className={`mb-1.5 flex items-center gap-1 font-semibold text-er-secondary ${
            compactLabel ? 'text-[11px] leading-tight' : 'text-xs'
          }`}
        >
          {labelIcon && (
            <span className="shrink-0 text-er-brand-soft-fg" aria-hidden="true">
              {labelIcon}
            </span>
          )}
          <span className="truncate">{label}</span>
        </label>
      )}
      <div className="relative">
        <input
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          className={`min-h-[44px] w-full rounded-er-md border bg-er-surface px-3.5 text-sm font-semibold text-er-primary placeholder:font-sans placeholder:font-normal placeholder:text-er-disabled transition-colors focus:border-er-brand ${
            error ? 'border-er-error-fg' : 'border-er-border hover:border-er-border-strong'
          } ${suffix ? 'pr-12' : ''} ${tabular ? 'font-mono tabular-nums' : ''} ${className}`}
          {...rest}
        />
        {suffix && (
          <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 font-mono text-xs font-semibold text-er-muted">
            {suffix}
          </span>
        )}
      </div>
      {error && (
        <p className="mt-1 text-xs font-medium text-er-error-fg" role="alert">
          {error}
        </p>
      )}
      {!error && helperText && (
        <p className="er-caption mt-1">{helperText}</p>
      )}
    </div>
  );
});

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string | number> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  fullWidth = false,
  className = '',
}: SegmentedControlProps<T>) {
  const heightCls = size === 'sm' ? 'min-h-[34px] px-2.5 text-xs' : 'min-h-[40px] px-3 text-xs';

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`rounded-er-md border border-er-border bg-er-surface-alt p-1 ${
        fullWidth ? 'flex w-full gap-1' : 'inline-flex gap-1'
      } ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`${fullWidth ? 'flex-1 min-w-0' : ''} inline-flex items-center justify-center rounded-er-sm font-semibold transition-colors whitespace-nowrap truncate ${heightCls} ${
              active
                ? 'bg-er-brand text-er-brand-fg shadow-er-card'
                : 'text-er-secondary hover:bg-er-surface-muted hover:text-er-primary'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface ToggleButtonProps {
  pressed: boolean;
  onToggle: () => void;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function ToggleButton({
  pressed,
  onToggle,
  icon,
  children,
  className = '',
}: ToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={pressed}
      className={`inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-er-md border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
        pressed
          ? 'border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg hover:bg-er-brand-soft-hover'
          : 'border-er-border bg-er-surface-alt text-er-secondary hover:border-er-border-strong hover:text-er-primary'
      } ${className}`}
    >
      {icon && (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </button>
  );
}
