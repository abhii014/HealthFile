// Each short-lived, single-use ticket identifies one server-selected batch.
// Ignore the caller's body entirely. Never accept paths or IDs from the request.
export function cleanup(url?: string, key?: string, send = fetch) {
  return async (req: Request) => {
    const reply = (status: number) => new Response(null, { status })
    if (req.method !== 'POST') return reply(405)
    const ticket = req.headers.get('X-Cleanup-Ticket') || ''
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket)) return reply(403)
    if (!url || !key) return reply(503)
    const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
    try {
      const result = await send(url + '/rest/v1/rpc/healthfile_take_batch', {
        method: 'POST',
        headers,
        body: JSON.stringify({ batch_ticket: ticket }),
      })
      if (!result.ok) return reply(503)
      const paths = await result.json()
      if (!Array.isArray(paths) || !paths.length || paths.length > 100) return reply(403)
      const valid = /^[a-f0-9-]{36}\/[a-f0-9-]{36}\/(?:[0-9]|[a-f0-9-]{36})$/
      if (!paths.every((p) => typeof p === 'string' && valid.test(p))) return reply(503)
      const removed = await send(url + '/storage/v1/object/healthfile-originals', {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ prefixes: paths }),
      })
      return reply(removed.ok ? 204 : 503)
    } catch {
      // The next run rechecks storage and retries any remaining files.
      return reply(503)
    }
  }
}
