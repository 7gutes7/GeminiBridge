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
