import { ButtonHTMLAttributes, forwardRef } from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'destructive'
  | 'destructiveSoft';

export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-er-brand text-er-brand-fg shadow-er-brand hover:bg-er-brand-hover active:bg-er-brand-active disabled:bg-er-surface-muted disabled:text-er-disabled disabled:shadow-none',
  secondary:
    'border border-er-brand-border bg-er-brand-soft text-er-brand-soft-fg hover:bg-er-brand-soft-hover disabled:opacity-50',
  outline:
    'border border-er-border bg-er-surface text-er-primary hover:border-er-border-strong hover:bg-er-surface-muted disabled:opacity-50',
  ghost:
    'bg-transparent text-er-secondary hover:bg-er-surface-muted hover:text-er-primary disabled:opacity-50',
  destructive:
    'bg-er-error-solid text-white hover:bg-er-error-solid-hover disabled:opacity-50',
  destructiveSoft:
    'border border-er-error-border bg-er-error-bg text-er-error-fg hover:opacity-90 disabled:opacity-50',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[38px] px-3 py-1.5 text-xs gap-1.5 rounded-er-sm',
  md: 'min-h-[44px] px-4 py-2.5 text-sm gap-2 rounded-er-md',
  lg: 'min-h-[48px] px-5 py-3 text-sm gap-2 rounded-er-md',
  icon: 'min-h-[44px] min-w-[44px] p-2 rounded-er-md',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'primary',
      size = 'md',
      fullWidth = false,
      type = 'button',
      className = '',
      children,
      ...rest
    },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={`inline-flex shrink-0 items-center justify-center font-semibold transition-all duration-150 ease-[var(--er-ease-standard)] active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 whitespace-nowrap select-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
        {...rest}
      >
        {children}
      </button>
    );
  }
);
