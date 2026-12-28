import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { reminders } from '../supabase/functions/medicine-reminders/worker.ts'
import { validateTimes } from '../src/reminders.ts'

test('Only distinct daily times and future schedules can be confirmed', () => {
  const validate = (times, end) => validateTimes(times, '2026-10-05', end, '2026-10-05', '10:00')
  assert.match(validate([''], ' '), /Choose a time/)
  assert.match(validate(['25:00'], ''), /Choose a time/)
  assert.match(validate(['13:00', '13:00'], ''), /different/)
  assert.match(validate(['13:00'], '2026-10-04'), /dates/)
  assert.match(validate(['09:59', '10:00'], '2026-10-05'), /passed/)
  assert.equal(validate(['09:00', '11:00'], '2026-10-05'), '')
  assert.equal(validate(['09:00'], '2026-10-06'), '')
  assert.equal(validate(['00:00'], ''), '')
})

test('Scheduler requires a one-time ticket, ignores body and sends no health data or service credentials', async () => {
  const url = 'https://healthfile.example.test'
  const endpoint = 'https://web.push.apple.com/fictional'
  const requests = []
  const mock = async (target, init) => {
    requests.push({ target, init })
    if (target.endsWith('/healthfile_claim_reminders')) return Response.json([{ push_url: endpoint }])
    return new Response(null, { status: target === endpoint ? 410 : 204 })
  }
  const worker = reminders(url, 'private', async (origin) => 'vapid ' + origin, mock)
  const call = (ticket) =>
    worker(
      new Request(url, {
        method: 'POST',
        headers: { 'X-Reminder-Ticket': ticket },
        body: '{"endpoint":"https://unexpected.example/"}',
      }),
    )
  assert.equal((await call('bad')).status, 403)
  assert.equal(requests.length, 0)
  const id = '11111111-1111-4111-8111-111111111111'
  assert.equal((await call(id)).status, 204)
  assert.equal(requests.length, 3)
  assert.deepEqual(JSON.parse(requests[0].init.body), { batch_ticket: id })
  const { target, init } = requests[1]
  assert.equal(target, endpoint)
  assert.equal(init.body.byteLength, 0)
  assert.equal(init.headers.Authorization, 'vapid https://web.push.apple.com')
  assert.equal(init.headers.apikey, undefined)
  assert.equal(init.redirect, 'error')
  assert.equal(requests[2].target, url + '/rest/v1/rpc/healthfile_retire_endpoint')
})
test('Unknown push hosts and empty batches are never contacted', async () => {
  for (const destinations of [[], [{ push_url: 'https://web.push.apple.com.evil.test/hi' }]]) {
    let calls = 0
    const worker = reminders(
      'https://test.invalid',
      'service',
      async () => '',
      async () => {
        calls++
        return Response.json(destinations)
      },
    )
    const reply = await worker(
      new Request('https://test.invalid', {
        method: 'POST',
        headers: { 'X-Reminder-Ticket': '11111111-1111-4111-8111-111111111111' },
      }),
    )
    assert.equal(calls, 1)
    assert.equal(reply.status, destinations.length ? 502 : 403)
  }
})
test('Worker ignores incoming data and opens My Medicines without exposing identifiers', async () => {
  const handlers = {}
  let notification, opened
  const self = {
    addEventListener: (name, method) => (handlers[name] = method),
    registration: { showNotification: (title, options) => (notification = { title, ...options }) },
    clients: { matchAll: async () => [], openWindow: (url) => (opened = url) },
  }
  runInNewContext(readFileSync('public/reminders.js', 'utf8'), { self })
  let task
  const waitUntil = (p) => (task = p)
  handlers.push({ waitUntil, data: 'Patient or medication' })
  await task
  assert.equal(notification.title, 'HealthFile')
  assert.doesNotMatch(JSON.stringify(notification), /Patient or medication/)
  handlers.notificationclick({ waitUntil, notification: { close() {} } })
  await task
  assert.equal(opened, '/#medicines')
})
