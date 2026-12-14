import { useEffect, useRef, useState } from 'react';

export const NATIVE_AD_KEY = '780bb0c39759ad07c4eed500124f2726';
export const NATIVE_AD_CONTAINER_ID = `container-${NATIVE_AD_KEY}`;
export const NATIVE_AD_SCRIPT_SRC = `https://bauval.org/21/${NATIVE_AD_KEY}`;

interface NativeAdBannerProps {
  enabled?: boolean;
  /**
   * When true (inside the rewarded ad modal), reserves a clean slot from mount
   * for zero layout shift and displays a status notice if offline or blocked.
   */
  reserveSlot?: boolean;
  className?: string;
}

type BannerStatus = 'loading' | 'loaded' | 'failed';

function hasRenderedNativeContent(container: HTMLDivElement): boolean {
  if (
    container.querySelector(
      'iframe, img, ins, a, object, embed, video, canvas'
    )
  ) {
    return true;
  }

  if ((container.textContent?.trim().length ?? 0) > 0) {
    // Ignore pure CSS text inside injected <style> tags
    const nonStyleText = Array.from(container.childNodes)
      .filter((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return true;
        const tag = (node as Element).tagName.toLowerCase();
        return tag !== 'style' && tag !== 'script';
      })
      .map((node) => node.textContent?.trim() ?? '')
      .join('');
    if (nonStyleText.length > 0) {
      return true;
    }
  }

  return Array.from(container.children).some((child) => {
    const tag = child.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style') return false;
    return (
      child.childElementCount > 0 ||
      (child.textContent?.trim().length ?? 0) > 0
    );
  });
}

export default function NativeAdBanner({
  enabled = true,
  reserveSlot = false,
  className = '',
}: NativeAdBannerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scriptHostRef = useRef<HTMLDivElement | null>(null);

  const [status, setStatus] = useState<BannerStatus>(() => {
    if (!enabled) return 'failed';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'failed';
    }
    return 'loading';
  });

  useEffect(() => {
    const el = containerRef.current;
    const scriptHost = scriptHostRef.current;

    if (!enabled) {
      setStatus('failed');
      if (el) el.innerHTML = '';
      if (scriptHost) scriptHost.innerHTML = '';
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('failed');
      return;
    }

    if (!el || !scriptHost) return;

    let cancelled = false;
    setStatus('loading');
    el.innerHTML = '';
    scriptHost.innerHTML = '';

    // Remove any leftover script tags from prior screens so reloading is clean
    document
      .querySelectorAll(
        `script[data-exactrun-native-ad="true"], script[src="${NATIVE_AD_SCRIPT_SRC}"]`
      )
      .forEach((node) => node.remove());

    const markLoadedIfPresent = () => {
      if (cancelled || !containerRef.current) return false;
      if (hasRenderedNativeContent(containerRef.current)) {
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
    observer.observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    const script = document.createElement('script');
    script.src = NATIVE_AD_SCRIPT_SRC;
    script.async = true;
    script.setAttribute('fetchpriority', 'high');
    script.setAttribute('data-cfasync', 'false');
    script.setAttribute('data-exactrun-native-ad', 'true');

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
          }, 1800);
        }
      }, 350);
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
    }, 7000);

    try {
      scriptHost.appendChild(script);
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
      script.remove();
      scriptHost.innerHTML = '';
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
      <div className={`w-full max-w-full overflow-hidden ${className}`}>
        <div className="relative flex min-h-[220px] w-full max-w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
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
          <div ref={scriptHostRef} className="hidden" aria-hidden="true" />
          <div
            id={NATIVE_AD_CONTAINER_ID}
            ref={containerRef}
            className="relative z-[1] w-full max-w-full overflow-x-hidden [&_*]:max-w-full [&_iframe]:max-w-full [&_img]:h-auto [&_img]:max-w-full"
          />
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label="Sponsored content"
      aria-hidden={status !== 'loaded'}
      className={
        status === 'loaded'
          ? `w-full max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs sm:p-4 dark:border-slate-800 dark:bg-slate-900 ${className}`
          : 'pointer-events-none h-0 w-full max-w-full overflow-hidden opacity-0'
      }
    >
      {status === 'loaded' && (
        <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Sponsored
        </div>
      )}
      <div ref={scriptHostRef} className="hidden" aria-hidden="true" />
      <div
        id={NATIVE_AD_CONTAINER_ID}
        ref={containerRef}
        className="w-full max-w-full overflow-x-hidden rounded-xl [&_*]:max-w-full [&_iframe]:max-w-full [&_img]:h-auto [&_img]:max-w-full"
      />
    </section>
  );
}
