// client/public/sw.js
// Service Worker mínimo para habilitar instalación PWA (WebAPK) en Android Chrome
// sin interceptar ni cachear rutas privadas /api/* ni streams SSE.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/')) {
    return;
  }
  event.respondWith(fetch(event.request));
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'Next Bridge', {
      body: data.body,
      tag: data.tag,
      data: { url: data.url || '/' },
      icon: '/icon-192.png',
      badge: '/icon-192.png'
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (list) => {
        const client = list[0];
        if (client) {
          if (typeof client.focus === 'function') {
            await client.focus();
          }
          client.postMessage({ type: 'nb-open', url: targetUrl });
          if (typeof client.navigate === 'function') {
            try {
              await client.navigate(targetUrl);
            } catch {
              // Algunos navegadores restringen navigate() en segundo plano
            }
          }
          return;
        }
        if (typeof self.clients.openWindow === 'function') {
          await self.clients.openWindow(targetUrl);
        }
      })
  );
});
