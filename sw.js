const prefix = `daikokai:${self.registration.scope}:`;
const cacheName = `${prefix}v02.4`;
const files = [
  './', './index.html', './style.css?v=2.4', './world.js?v=2.4', './rules.js?v=2.4', './chart.js?v=2.4', './land.js?v=2.4',
  './app.js?v=2.4', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map((file) => new Request(new URL(file, self.registration.scope), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(prefix) && name !== cacheName).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) return response;
      } catch {
        // Use the installed board when browsing offline.
      }
      const cache = await caches.open(cacheName);
      return await cache.match(new URL('./index.html', self.registration.scope)) || Response.error();
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(request) || fetch(request);
  })());
});
