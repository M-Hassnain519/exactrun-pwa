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

interface AdsterraBanner300x250Props {
  enabled?: boolean;
  /**
   * When true (inside the rewarded ad modal), reserves an exact 300x250 container
   * from mount so loading the iframe causes zero layout shift, and renders a clean
   * non-blank notice if offline or blocked.
   */
  reserveSlot?: boolean;
}

type BannerStatus = 'loading' | 'loaded' | 'failed';

const ADSTERRA_KEY = '9e1d00a9b43c657c1dfe85d6c050720b';
const ADSTERRA_SCRIPT_SRC = `https://bauval.org/22/${ADSTERRA_KEY}`;

function hasRenderedAdNode(container: HTMLDivElement): boolean {
  const adElement = container.querySelector('iframe, ins, img, a, object, embed');
  if (adElement) return true;
  return Array.from(container.children).some(
    (child) => child.tagName.toLowerCase() !== 'script'
  );
}

export default function AdsterraBanner300x250({
  enabled = true,
  reserveSlot = false,
}: AdsterraBanner300x250Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<BannerStatus>(() => {
    if (!enabled) return 'failed';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'failed';
    }
    return 'loading';
  });

  useEffect(() => {
    if (!enabled) {
      setStatus('failed');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('failed');
      return;
    }

    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    setStatus('loading');
    el.innerHTML = '';

    const markLoadedIfPresent = () => {
      if (cancelled || !containerRef.current) return false;
      if (hasRenderedAdNode(containerRef.current)) {
        setStatus('loaded');
        return true;
      }
      return false;
    };

    const observer = new MutationObserver(() => {
      if (markLoadedIfPresent()) {
        observer.disconnect();
      }
    });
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

    let onloadTimer1: number | null = null;
    let onloadTimer2: number | null = null;

    script.onload = () => {
      onloadTimer1 = window.setTimeout(() => {
        if (cancelled) return;
        if (!markLoadedIfPresent()) {
          onloadTimer2 = window.setTimeout(() => {
            if (cancelled) return;
            if (!markLoadedIfPresent()) {
              setStatus('failed');
            }
          }, 1500);
        }
      }, 300);
    };

    script.onerror = () => {
      if (cancelled) return;
      observer.disconnect();
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
      setStatus('failed');
    };

    const fallbackTimer = window.setTimeout(() => {
      if (cancelled) return;
      if (!markLoadedIfPresent()) {
        observer.disconnect();
        if (containerRef.current) {
          containerRef.current.innerHTML = '';
        }
        setStatus('failed');
      }
    }, 6500);

    try {
      el.appendChild(script);
    } catch {
      observer.disconnect();
      window.clearTimeout(fallbackTimer);
      setStatus('failed');
    }

    return () => {
      cancelled = true;
      observer.disconnect();
      if (onloadTimer1 !== null) window.clearTimeout(onloadTimer1);
      if (onloadTimer2 !== null) window.clearTimeout(onloadTimer2);
      window.clearTimeout(fallbackTimer);
      el.innerHTML = '';
    };
  }, [enabled]);

  if (!enabled) {
    return null;
  }

  if (!reserveSlot && status === 'failed') {
    return null;
  }

  if (reserveSlot) {
    return (
      <div className="flex w-full items-center justify-center">
        <div className="relative flex h-[250px] w-[300px] max-w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
          {status !== 'loaded' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {status === 'loading'
                  ? 'Loading Sponsored Ad...'
                  : 'Sponsored Ad Unavailable'}
              </span>
              <span className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                {status === 'loading'
                  ? 'Keep this window open until the timer completes.'
                  : 'Connection or ad blocker prevented loading. Finish the timer below to claim your bonus.'}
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
