// Service worker: lets the installed app open without a signal, and shows
// "your session is ready" notices (web push).
//
// Pages always come from the network first, so the app is never stale; the last
// copy is kept only to open the app when there's no connection. Nothing else
// is cached.
const SHELL = 'pk-shell-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET' || req.mode !== 'navigate') return
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          event.waitUntil(caches.open(SHELL).then((c) => c.put('./', copy)))
        }
        return res
      })
      .catch(() => caches.open(SHELL).then((c) => c.match('./')).then((hit) => hit || Response.error())),
  )
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Your session is ready', {
      body: data.body || 'Every game, rally and shot is ready to watch.',
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: data.session ? `session-${data.session}` : 'session',
      data: { session: data.session },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL('./', self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => w.url.startsWith(url))
      return open ? open.focus() : self.clients.openWindow(url)
    }),
  )
})
