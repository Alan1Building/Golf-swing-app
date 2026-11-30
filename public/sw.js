// Service worker for "your session is ready" notices (web push). It does
// nothing else: no caching, so the app always loads fresh.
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
