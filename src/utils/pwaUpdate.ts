import { ACTIVE_SESSION_KEY, RUN_ENDED_EVENT } from './activeSession';

const UPDATE_CHECK_MIN_INTERVAL_MS = 10_000;
const PERIODIC_UPDATE_CHECK_MS = 20 * 60 * 1000;

function hasActiveLiveRun(): boolean {
  try {
    return Boolean(localStorage.getItem(ACTIVE_SESSION_KEY));
  } catch {
    return false;
  }
}

export function registerAutoUpdateServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  let registrationRef: ServiceWorkerRegistration | null = null;
  let lastUpdateCheckMs = 0;
  let reloading = false;
  let pendingReloadAfterRun = false;
  const hadControllerOnLoad = Boolean(navigator.serviceWorker.controller);

  const performCleanReload = () => {
    if (reloading) return;
    if (hasActiveLiveRun()) {
      pendingReloadAfterRun = true;
      return;
    }
    reloading = true;
    window.location.reload();
  };

  const triggerUpdateCheck = () => {
    if (!registrationRef) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const now = Date.now();
    if (now - lastUpdateCheckMs < UPDATE_CHECK_MIN_INTERVAL_MS) return;
    lastUpdateCheckMs = now;

    void registrationRef.update().catch(() => {
      // Ignore transient network failures during background update checks
    });
  };

  const promoteWaitingWorker = (reg: ServiceWorkerRegistration) => {
    if (reg.waiting && navigator.serviceWorker.controller) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only reload automatically when upgrading an existing SW controller
    if (!hadControllerOnLoad) return;
    performCleanReload();
  });

  window.addEventListener(RUN_ENDED_EVENT, () => {
    if (pendingReloadAfterRun) {
      pendingReloadAfterRun = false;
      performCleanReload();
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((reg) => {
        registrationRef = reg;
        promoteWaitingWorker(reg);

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              installing.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });

        triggerUpdateCheck();
      })
      .catch(() => {
        // Service worker registration failed or blocked by host environment
      });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      triggerUpdateCheck();
    }
  });

  window.addEventListener('focus', triggerUpdateCheck);
  window.addEventListener('online', triggerUpdateCheck);
  window.setInterval(triggerUpdateCheck, PERIODIC_UPDATE_CHECK_MS);
}
