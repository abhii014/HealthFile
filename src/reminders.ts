export type Schedule = {
  record_id: string
  slot: number
  start_on: string
  end_on: string | null
  times: string[]
  zone: string
}

// Public VAPID application key. Only the scheduler has the signing key.
const publicKey =
  'BPpNXulAIPwccD2mM3cxjGEhjWBpAwvv603f6Gtxz3Zb2mVDHwoZG-r_w-9WPX6ourNo662b8aU61X3EruNOBPM'

export function validateTimes(times: string[], start: string, end: string, today: string, now: string) {
  if (!times.length || times.length > 6 || times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))
    return 'Choose a time for each reminder.'
  if (new Set(times).size !== times.length) return 'Choose different times for each reminder.'
  if (!start || (end && (end < start || end < today))) return 'Check the start and end dates.'
  if (end === today && !times.some((t) => t > now))
    return 'All selected times have passed. Choose a future time or a later end date.'
  return ''
}

export function pushProblem() {
  if (
    /iPhone|iPad|iPod/.test(navigator.userAgent) &&
    !window.matchMedia('(display-mode: standalone)').matches &&
    !(navigator as Navigator & { standalone?: boolean }).standalone
  )
    return 'On iPhone or iPad, open HealthFile in Safari, use Share → Add to Home Screen, then open it from that icon to enable notifications.'
  if (
    !window.isSecureContext ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  )
    return 'Push alerts are unavailable here. Try opening HealthFile directly in a browser that supports notifications.'
  if (Notification.permission === 'denied')
    return 'Notifications are blocked. Allow them in this browser’s site settings, then reopen HealthFile.'
  return ''
}
export async function subscribe() {
  const problem = pushProblem()
  if (problem) throw Error(problem)
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted')
    throw Error('Notification permission is required. No schedule was saved.')
  try {
    await navigator.serviceWorker.register('/reminders.js', { scope: '/' })
    const registration = await navigator.serviceWorker.ready
    const existing = await registration.pushManager.getSubscription()
    const subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: publicKey,
      }))
    return subscription.endpoint
  } catch {
    throw Error(
      'Could not connect to notifications on this device. Please check your browser permissions and try again.',
    )
  }
}
