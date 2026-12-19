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
    const cls = `h-[22px] w-[22px] transition-transform duration-200 ${
      isActive ? 'scale-105' : ''
    }`;
    const strokeWidth = isActive ? 2.5 : 2.1;
    switch (id) {
      case 'calibration':
        return <Activity className={cls} strokeWidth={strokeWidth} />;
      case 'history':
        return <History className={cls} strokeWidth={strokeWidth} />;
      case 'ranks':
        return <Trophy className={cls} strokeWidth={strokeWidth} />;
      case 'profile':
        return <User className={cls} strokeWidth={strokeWidth} />;
    }
  };

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed right-0 bottom-0 left-0 z-40 border-t border-[#DCE7E2] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg select-none touch-manipulation dark:border-[#1A352C] dark:bg-[#07120F]/95"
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
              className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-2 py-1.5 transition-all duration-150 active:scale-[0.97] whitespace-nowrap touch-manipulation focus-visible:outline-2 focus-visible:outline-emerald-500 ${
                isActive
                  ? 'bg-emerald-600 text-white shadow-[0_6px_18px_-4px_rgba(5,150,105,0.5)] dark:border dark:border-emerald-500/35 dark:bg-emerald-500/18 dark:text-emerald-400 dark:shadow-none'
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-[#8FA89F] dark:hover:bg-[#0D1E19] dark:hover:text-[#F4FAF7]'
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
