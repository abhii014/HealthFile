// Dispatch only scheduler-selected destinations. Empty pushes carry no names, times or record IDs.
const allowed =
  /^https:\/\/(fcm\.googleapis\.com\/(fcm\/send|wp)|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com\/wpush\/v[12])\/[A-Za-z0-9_:.=-]+$/
type Authorize = (origin: string) => Promise<string>
export function reminders(url: string, key: string, authorize: Authorize, send = fetch) {
  return async (req: Request) => {
    const reply = (status: number) => new Response(null, { status })
    if (req.method !== 'POST') return reply(405)
    const ticket = req.headers.get('X-Reminder-Ticket') || ''
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket)) return reply(403)
    if (!url || !key) return reply(503)
    const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
    try {
      const claimed = await send(url + '/rest/v1/rpc/healthfile_claim_reminders', {
        method: 'POST',
        headers,
        body: JSON.stringify({ batch_ticket: ticket }),
        redirect: 'error',
      })
      if (!claimed.ok) return reply(503)
      const rows = await claimed.json()
      if (!Array.isArray(rows) || !rows.length) return reply(403)
      const auth = new Map<string, Promise<string>>()
      let failed = false
      async function deliver({ push_url }: { push_url: string }) {
        if (typeof push_url !== 'string' || !allowed.test(push_url) || push_url.length > 2048) {
          failed = true
          return
        }
        try {
          const target = new URL(push_url)
          if (!auth.has(target.origin)) auth.set(target.origin, authorize(target.origin))
          const response = await send(target.href, {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(6000),
            headers: { Authorization: await auth.get(target.origin)!, TTL: '120', Urgency: 'normal' },
            body: new Uint8Array(0),
          })
          await response.body?.cancel()
          if (response.status === 404 || response.status === 410) {
            const retired = await send(url + '/rest/v1/rpc/healthfile_retire_endpoint', {
              method: 'POST',
              headers,
              redirect: 'error',
              body: JSON.stringify({ expired_url: push_url }),
            })
            if (!retired.ok) failed = true
          } else if (!response.ok) failed = true
        } catch {
          failed = true
        }
      }
      for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map(deliver))
      return reply(failed ? 502 : 204)
    } catch {
      return reply(503)
    }
  }
}
