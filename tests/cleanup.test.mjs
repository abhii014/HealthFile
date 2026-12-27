import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { cleanup } from '../supabase/functions/clean-bin/worker.ts'

test('Cleanup ignores caller paths and rejects missing, expired and malformed batches', async () => {
  const url = 'https://example.test'
  const path = randomUUID() + '/' + randomUUID() + '/0'
  const ticket = randomUUID()
  const request = (value) =>
    new Request(url, {
      method: 'POST',
      headers: { 'X-Cleanup-Ticket': value },
      body: '{"prefixes":["other"]}',
    })
  let paths = null
  let deletes = 0
  const worker = cleanup(url, 'test', async (address, options) => {
    if (address.endsWith('/rpc/healthfile_take_batch')) {
      assert.deepEqual(JSON.parse(options.body), { batch_ticket: ticket })
      return Response.json(paths)
    }
    assert.equal(address, url + '/storage/v1/object/healthfile-originals')
    assert.equal(options.method, 'DELETE')
    assert.deepEqual(JSON.parse(options.body), { prefixes: [path] })
    deletes++
    return new Response()
  })
  assert.equal((await worker(request(''))).status, 403)
  assert.equal((await worker(request(ticket))).status, 403)
  paths = ['../other']
  assert.equal((await worker(request(ticket))).status, 503)
  paths = [path]
  assert.equal((await worker(request(ticket))).status, 204)
  assert.equal(deletes, 1)
})
