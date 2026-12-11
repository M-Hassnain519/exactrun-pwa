import { AppTheme } from '../utils/theme';

interface BrandLogoProps {
  theme: AppTheme;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { mark: string; text: string; gap: string }> = {
  sm: {
    mark: 'h-5 w-auto',
    text: 'text-lg',
    gap: 'gap-1.5',
  },
  md: {
    mark: 'h-6 w-auto sm:h-7',
    text: 'text-xl sm:text-2xl',
    gap: 'gap-2',
  },
  lg: {
    mark: 'h-7 w-auto sm:h-8',
    text: 'text-2xl sm:text-[26px]',
    gap: 'gap-2.5',
  },
};

export function BrandLogo({
  theme,
  size = 'md',
  className = '',
}: BrandLogoProps) {
  const styles = SIZE_CLASSES[size];
  const markSrc =
    theme === 'dark' ? '/brand-mark-dark.png' : '/brand-mark-light.png';

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap shrink-0 select-none ${styles.gap} ${className}`}
    >
      <img
        src={markSrc}
        alt=""
        aria-hidden="true"
        className={`object-contain shrink-0 ${styles.mark}`}
      />
      <span
        className={`font-display font-bold tracking-tight leading-none ${styles.text}`}
      >
        <span className="text-[#0B1829] dark:text-white">Exact</span>
        <span className="text-[#08AC78] dark:text-[#2AD699]">Run</span>
      </span>
    </span>
  );
}
