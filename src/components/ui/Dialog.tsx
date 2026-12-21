import { ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type DialogMaxWidth = 'sm' | 'md' | 'lg' | 'xl' | '2xl';

const MAX_WIDTH_CLASSES: Record<DialogMaxWidth, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
};

export interface DialogProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  ariaLabel?: string;
  titleId?: string;
  closeLabel?: string;
  maxWidth?: DialogMaxWidth;
  zIndexClass?: string;
  closeOnBackdrop?: boolean;
  onClose: () => void;
  footer?: ReactNode;
  bodyClassName?: string;
  children: ReactNode;
}

export function Dialog({
  title,
  subtitle,
  icon,
  ariaLabel,
  titleId,
  closeLabel = 'Close dialog',
  maxWidth = 'md',
  zIndexClass = 'z-[9999]',
  closeOnBackdrop = true,
  onClose,
  footer,
  bodyClassName = 'space-y-4 px-5 py-5',
  children,
}: DialogProps) {
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const content = (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center overflow-hidden overscroll-contain bg-[var(--er-overlay)] p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xs`}
      role="dialog"
      aria-modal="true"
      aria-label={titleId ? undefined : ariaLabel || title}
      aria-labelledby={titleId}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`relative z-[1] flex max-h-[92vh] w-full ${MAX_WIDTH_CLASSES[maxWidth]} flex-col overflow-hidden rounded-er-lg border border-er-border bg-er-surface text-er-primary shadow-er-modal`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-er-border bg-er-surface px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            {icon && (
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md bg-er-brand-soft text-er-brand-soft-fg"
                aria-hidden="true"
              >
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h2 id={titleId} className="er-dialog-title truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-xs text-er-muted">{subtitle}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-er-md text-er-muted transition-colors hover:bg-er-surface-muted hover:text-er-primary"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className={`flex-1 overflow-y-auto overscroll-contain bg-er-surface ${bodyClassName}`}>
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-er-border bg-er-surface-alt px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(content, document.body)
    : content;
}
