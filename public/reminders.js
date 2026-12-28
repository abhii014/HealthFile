// No fetch interception, record cache, or medical information in notifications.
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('HealthFile', {
      body: 'You have a scheduled reminder. Open My Medicines to review it.',
      icon: '/mark.svg?v=hf-fold',
      tag: 'healthfile-' + Math.floor(Date.now() / 60000),
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const tab of windows) {
        if (new URL(tab.url).origin !== self.location.origin) continue
        await tab.focus()
        tab.postMessage('open-medicines')
        return
      }
      return self.clients.openWindow('/#medicines')
    })(),
  )
})
