// Ordi service worker: makes the web app installable and usable offline.
// It also shows the reminders that the user's Ordi server sends (see server/push.js).

const CACHE = 'ordi-cache-v2';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache the sync API: its answers are private and always have to be fresh.
  if (url.pathname.includes('/api/')) return;

  // Pages: prefer the network so updates arrive, fall back to the cached shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  // Assets have hashed file names, so a cached copy never goes stale.
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // Browsers require a notification for every message, so show a plain one.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Ordi', {
      body: message.body,
      tag: message.tag,
      icon: './icons/icon-192.png',
      data: { entry: message.entry },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { entry } = event.notification.data ?? {};
  const url = new URL(entry ? `./#/overview/edit/${encodeURIComponent(entry)}` : './#/overview', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async ([open]) => {
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      return open.navigate(url);
    }),
  );
});
