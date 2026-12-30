// Caches the application shell only. API responses are never stored here.
const VERSION = 'hp-shell-__BUILD__'
const SHELL = ['/', '/icon.svg', '/manifest.webmanifest']
// Servers that send "Vary: Origin" would otherwise make cached files look like a different request.
const find = (request) => caches.match(request, { ignoreVary: true })

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION)
      const assets = await fetch('/asset-manifest.json', { cache: 'no-store' }).then((r) => r.json())
      await cache.addAll([...SHELL, ...assets])
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            event.waitUntil(caches.open(VERSION).then((c) => c.put('/', copy)))
          }
          return response
        })
        .catch(() => find('/')),
    )
    return
  }
  event.respondWith(
    find(event.request).then(
      (hit) =>
        hit ||
        fetch(event.request).then((response) => {
          if (response.ok && url.pathname.startsWith('/assets/')) {
            const copy = response.clone()
            event.waitUntil(caches.open(VERSION).then((c) => c.put(event.request, copy)))
          }
          return response
        }),
    ),
  )
})
