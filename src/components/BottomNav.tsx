import { Activity, History, Trophy, User } from 'lucide-react';

export type PrimaryTab = 'calibration' | 'history' | 'ranks' | 'profile';

export const PRIMARY_TABS: Array<{
  id: PrimaryTab;
  label: string;
}> = [
  { id: 'calibration', label: 'Run' },
  { id: 'history', label: 'History' },
  { id: 'ranks', label: 'Rank' },
  { id: 'profile', label: 'Profile' },
];

interface BottomNavProps {
  activeTab: PrimaryTab;
  onSelectTab: (tab: PrimaryTab) => void;
}

export function BottomNav({ activeTab, onSelectTab }: BottomNavProps) {
  const renderIcon = (id: PrimaryTab, isActive: boolean) => {
    const cls = `h-[22px] w-[22px] transition-transform duration-150 ${
      isActive ? 'scale-105' : ''
    }`;
    const strokeWidth = isActive ? 2.4 : 2;
    switch (id) {
      case 'calibration':
        return <Activity className={cls} strokeWidth={strokeWidth} aria-hidden="true" />;
      case 'history':
        return <History className={cls} strokeWidth={strokeWidth} aria-hidden="true" />;
      case 'ranks':
        return <Trophy className={cls} strokeWidth={strokeWidth} aria-hidden="true" />;
      case 'profile':
        return <User className={cls} strokeWidth={strokeWidth} aria-hidden="true" />;
    }
  };

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed right-0 bottom-0 left-0 z-40 border-t border-er-border bg-er-surface/95 er-safe-bottom backdrop-blur-lg select-none touch-manipulation"
    >
      <div className="mx-auto grid max-w-2xl grid-cols-4 gap-1.5 px-2.5 pt-2 pb-2">
        {PRIMARY_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-er-lg px-2 py-1.5 transition-all duration-150 active:scale-[0.97] whitespace-nowrap touch-manipulation ${
                isActive
                  ? 'bg-emerald-600 text-white shadow-er-brand dark:border dark:border-er-brand-border dark:bg-er-brand-soft dark:text-er-brand-soft-fg dark:shadow-none'
                  : 'text-er-secondary hover:bg-er-surface-muted hover:text-er-primary'
              }`}
            >
              {renderIcon(tab.id, isActive)}
              <span
                className={`text-[11px] leading-none tracking-tight ${
                  isActive ? 'font-bold' : 'font-semibold'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
