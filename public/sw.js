const CACHE_NAME = 'exactrun-static-v6';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json?v=4',
  '/brand-mark-light.png',
  '/brand-mark-dark.png',
  '/favicon.ico?v=4',
  '/favicon.png?v=4',
  '/pwa-192x192.png?v=4',
  '/pwa-512x512.png?v=4',
  '/pwa-maskable-192x192.png?v=4',
  '/pwa-maskable-512x512.png?v=4',
  '/apple-touch-icon.png?v=4',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(
          PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' }))
        )
      )
      .catch(() => {
        // Keep install resilient if an optional asset is temporarily unreachable
      })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle standard GET requests
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept or cache live OpenStreetMap tile requests or external APIs
  if (
    url.origin !== self.location.origin ||
    url.hostname.includes('openstreetmap.org')
  ) {
    return;
  }

  // Never intercept Vite dev HMR / client scripts or live version check
  if (
    url.pathname === '/version.json' ||
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/@react-refresh') ||
    url.pathname.startsWith('/@id') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules')
  ) {
    return;
  }

  // Navigation requests, HTML shell, manifest.json, and ads.txt: network-first (no-store) with offline fallback
  if (
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/ads.txt'
  ) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((hit) => hit || caches.match('/index.html'))
        )
    );
    return;
  }

  // Hashed Vite assets & static icons: stale-while-revalidate with offline fallback
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
