export const APP_VERSION = '1.0.0';

export interface AppUpdateInfo {
  version: string;
  notes: string;
}

export async function checkForAppUpdate(): Promise<AppUpdateInfo | null> {
  if (typeof window === 'undefined') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
      },
    });
    if (!response.ok) return null;

    const data = (await response.json()) as {
      version?: unknown;
      notes?: unknown;
    };

    const remoteVersion =
      typeof data?.version === 'string' ? data.version.trim() : '';
    if (!remoteVersion || remoteVersion === APP_VERSION) {
      return null;
    }

    const notes = typeof data?.notes === 'string' ? data.notes.trim() : '';
    return {
      version: remoteVersion,
      notes,
    };
  } catch {
    return null;
  }
}

export async function clearCachesAndReloadApp(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (registration) => {
          try {
            await registration.unregister();
          } catch {
            // Continue clearing remaining registrations
          }
        })
      );
    }

    if ('caches' in window) {
      const cacheKeys = await caches.keys();
      await Promise.all(
        cacheKeys.map(async (key) => {
          try {
            await caches.delete(key);
          } catch {
            // Continue deleting remaining caches
          }
        })
      );
    }
  } finally {
    window.location.reload();
  }
}
