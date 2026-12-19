import { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    atOptions?: {
      key: string;
      format: string;
      height: number;
      width: number;
      params: Record<string, unknown>;
    };
  }
}

export type BannerStatus = 'loading' | 'loaded' | 'failed';
export type BannerFailureReason =
  | 'offline'
  | 'network_or_blocked'
  | 'no_fill_timeout'
  | null;

interface AdsterraBanner300x250Props {
  enabled?: boolean;
  /**
   * When true (inside the rewarded ad modal), reserves an exact 300x250 container
   * from mount so loading the iframe causes zero layout shift, and renders a clean
   * status notice distinguishing offline, blocked/network, and no-fill/no-SDK states.
   */
  reserveSlot?: boolean;
  /** Increment to trigger a fresh ad load attempt without remounting the modal. */
  retryAttempt?: number;
  /** Indicates whether live rewarded ad SDK credentials/bridge are configured. */
  isLiveSdkConfigured?: boolean;
  /** Optional callback reporting status and failure cause to parent (stored in ref). */
  onStatusChange?: (status: BannerStatus, reason: BannerFailureReason) => void;
}

const ADSTERRA_KEY = '9e1d00a9b43c657c1dfe85d6c050720b';
const ADSTERRA_SCRIPT_SRC = `https://bauval.org/22/${ADSTERRA_KEY}`;

function hasRenderedAdNode(container: HTMLDivElement): boolean {
  const adElement = container.querySelector('iframe, ins, img, a, object, embed');
  if (adElement) return true;
  return Array.from(container.children).some(
    (child) => child.tagName.toLowerCase() !== 'script'
  );
}

function getFailureCopy(
  reason: BannerFailureReason,
  isLiveSdkConfigured: boolean
): { title: string; detail: string } {
  if (reason === 'offline') {
    return {
      title: 'Offline — Ad Network Unreachable',
      detail:
        'No internet connection detected. Complete the 15s fallback timer below to claim your bonus.',
    };
  }
  if (reason === 'network_or_blocked') {
    return {
      title: 'Ad Blocked or Network Error',
      detail:
        'An ad blocker, DNS filter, or network error blocked the ad script. Complete the 15s fallback timer below to claim your bonus.',
    };
  }
  if (!isLiveSdkConfigured) {
    return {
      title: 'No Live Rewarded SDK Configured',
      detail:
        'Using the built-in 15s fallback timer flow (display banner returned no fill). Finish the timer below to claim your bonus.',
    };
  }
  return {
    title: 'No Ad Inventory Available',
    detail:
      'No sponsored ad filled right now. Complete the 15s fallback timer below to claim your bonus.',
  };
}

export default function AdsterraBanner300x250({
  enabled = true,
  reserveSlot = false,
  retryAttempt = 0,
  isLiveSdkConfigured = false,
  onStatusChange,
}: AdsterraBanner300x250Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onStatusChangeRef = useRef(onStatusChange);
  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const [status, setStatus] = useState<BannerStatus>(() => {
    if (!enabled) return 'failed';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'failed';
    }
    return 'loading';
  });
  const [failureReason, setFailureReason] = useState<BannerFailureReason>(() => {
    if (!enabled) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'offline';
    }
    return null;
  });

  useEffect(() => {
    const reportStatus = (nextStatus: BannerStatus, reason: BannerFailureReason) => {
      setStatus(nextStatus);
      setFailureReason(reason);
      onStatusChangeRef.current?.(nextStatus, reason);
    };

    if (!enabled) {
      reportStatus('failed', null);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      reportStatus('failed', 'offline');
      return;
    }

    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    let settled = false;
    let onloadTimer1: number | null = null;
    let onloadTimer2: number | null = null;
    let fallbackTimer: number | null = null;

    const clearTimers = () => {
      if (onloadTimer1 !== null) {
        window.clearTimeout(onloadTimer1);
        onloadTimer1 = null;
      }
      if (onloadTimer2 !== null) {
        window.clearTimeout(onloadTimer2);
        onloadTimer2 = null;
      }
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    reportStatus('loading', null);
    el.innerHTML = '';

    const observer = new MutationObserver(() => {
      if (markLoadedIfPresent()) {
        observer.disconnect();
      }
    });

    const settleLoaded = () => {
      if (cancelled || settled) return;
      settled = true;
      clearTimers();
      observer.disconnect();
      reportStatus('loaded', null);
    };

    const settleFailed = (reason: Exclude<BannerFailureReason, null>) => {
      if (cancelled || settled) return;
      settled = true;
      clearTimers();
      observer.disconnect();
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
      reportStatus('failed', reason);
    };

    const markLoadedIfPresent = () => {
      if (cancelled || settled || !containerRef.current) return false;
      if (hasRenderedAdNode(containerRef.current)) {
        settleLoaded();
        return true;
      }
      return false;
    };

    observer.observe(el, { childList: true, subtree: true });

    window.atOptions = {
      key: ADSTERRA_KEY,
      format: 'iframe',
      height: 250,
      width: 300,
      params: {},
    };

    const script = document.createElement('script');
    script.src = ADSTERRA_SCRIPT_SRC;
    script.async = true;
    script.setAttribute('data-cfasync', 'false');

    script.onload = () => {
      if (cancelled || settled) return;
      onloadTimer1 = window.setTimeout(() => {
        if (cancelled || settled) return;
        if (!markLoadedIfPresent()) {
          onloadTimer2 = window.setTimeout(() => {
            if (cancelled || settled) return;
            if (!markLoadedIfPresent()) {
              settleFailed(
                typeof navigator !== 'undefined' && navigator.onLine === false
                  ? 'offline'
                  : 'no_fill_timeout'
              );
            }
          }, 1500);
        }
      }, 300);
    };

    script.onerror = () => {
      settleFailed(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'offline'
          : 'network_or_blocked'
      );
    };

    fallbackTimer = window.setTimeout(() => {
      if (!markLoadedIfPresent()) {
        settleFailed(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'offline'
            : 'no_fill_timeout'
        );
      }
    }, 6500);

    try {
      el.appendChild(script);
    } catch {
      settleFailed(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'offline'
          : 'network_or_blocked'
      );
    }

    return () => {
      cancelled = true;
      settled = true;
      clearTimers();
      observer.disconnect();
      el.innerHTML = '';
    };
  }, [enabled, retryAttempt]);

  if (!enabled) {
    return null;
  }

  if (!reserveSlot && status === 'failed') {
    return null;
  }

  if (reserveSlot) {
    const failureCopy =
      status === 'failed'
        ? getFailureCopy(failureReason, isLiveSdkConfigured)
        : null;

    return (
      <div className="flex w-full items-center justify-center">
        <div className="relative flex h-[250px] w-[300px] max-w-full items-center justify-center overflow-hidden rounded-xl border border-[#DCE7E2] bg-[#F4F8F6] dark:border-[#1A352C] dark:bg-[#091612]">
          {status !== 'loaded' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {status === 'loading'
                  ? 'Connecting to Ad Slot...'
                  : failureCopy?.title}
              </span>
              <span className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                {status === 'loading'
                  ? 'Checking ad availability. The 15s fallback timer is running below.'
                  : failureCopy?.detail}
              </span>
            </div>
          )}
          <div
            ref={containerRef}
            className="relative z-[1] flex h-[250px] w-[300px] max-w-full items-center justify-center overflow-hidden"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        status === 'loaded'
          ? 'mt-6 mb-2 flex w-full items-center justify-center'
          : 'h-0 w-full overflow-hidden opacity-0 pointer-events-none'
      }
      aria-hidden={status !== 'loaded'}
    >
      <div
        ref={containerRef}
        className={
          status === 'loaded'
            ? 'flex h-[250px] w-[300px] max-w-full items-center justify-center overflow-hidden rounded-lg'
            : 'flex w-[300px] max-w-full items-center justify-center overflow-hidden'
        }
      />
    </div>
  );
}
