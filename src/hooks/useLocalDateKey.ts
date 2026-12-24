import { useEffect, useState } from 'react';
import { getLocalDateKey } from '../utils/gamification';

/**
 * Tracks the user's current local calendar date key (YYYY-MM-DD) and automatically
 * rolls over at local midnight or when the app regains focus/visibility.
 */
export function useLocalDateKey(): string {
  const [dateKey, setDateKey] = useState<string>(() => getLocalDateKey(new Date()));

  useEffect(() => {
    let midnightTimer: number | null = null;

    const refresh = () => {
      const next = getLocalDateKey(new Date());
      setDateKey((prev) => (prev === next ? prev : next));
    };

    const scheduleNextMidnight = () => {
      if (midnightTimer !== null) {
        window.clearTimeout(midnightTimer);
      }
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        1,
        0
      );
      const delayMs = Math.max(1000, nextMidnight.getTime() - now.getTime());
      midnightTimer = window.setTimeout(() => {
        refresh();
        scheduleNextMidnight();
      }, delayMs);
    };

    const handleVisibilityOrFocus = () => {
      refresh();
      scheduleNextMidnight();
    };

    scheduleNextMidnight();
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      if (midnightTimer !== null) {
        window.clearTimeout(midnightTimer);
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  return dateKey;
}
