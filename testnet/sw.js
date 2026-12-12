const cacheName = self.registration.scope.endsWith('/testnet/') ? 'alphabot-testnet-v1' : 'alphabot-mobile-v2';
const root = new URL('./', self.location.href).href;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll([root, './manifest.webmanifest', './icon-192.png', './icon-512.png'])));
});
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(root)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const key = request.mode === 'navigate' ? root : request;
    try {
      const response = await fetch(request);
      if (response.ok && request.url === root) await cache.put(root, response.clone());
      return response;
    } catch {
      return await cache.match(key) || Response.error();
    }
  })());
});
