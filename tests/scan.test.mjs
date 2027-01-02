import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createScanner, normalize } from '../supabase/functions/scan-document/scanner.ts'
import { printedDate } from '../src/extract.mjs'

const config = { url: 'https://demo.supabase.co', anonKey: 'public-test', groqKey: 'test-secret' }
const origin = 'https://gethealthfile.vercel.app'
const jpeg = new Uint8Array([255, 216, 255, 224, 1, 255, 217])
function scanRequest(body = jpeg, headers = {}) {
  return new Request(config.url + '/functions/v1/scan-document', {
    method: 'POST',
    body,
    headers: { origin, 'Content-Type': 'image/jpeg', authorization: 'Bearer test-user', ...headers },
  })
}

test('Edge scan validates sign-in and inputs before any inference', async () => {
  let authCalls = 0
  const scan = createScanner(config, async (url, opts) => {
    if (url === config.url + '/rest/v1/rpc/healthfile_email_ready') return Response.json(true)
    authCalls++
    assert.equal(url, config.url + '/auth/v1/user')
    assert.equal(opts.headers.apikey, config.anonKey)
    if (opts.headers.authorization !== 'Bearer test-user') return new Response(null, { status: 401 })
    return Response.json({ id: 'abc', role: 'authenticated' })
  })
  const preflight = await scan(new Request(config.url, { method: 'OPTIONS', headers: { origin } }))
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin)
  assert.equal((await scan(scanRequest(jpeg, { origin: 'https://other.example' }))).status, 403)
  assert.equal((await scan(scanRequest(jpeg, { authorization: '' }))).status, 401)
  assert.equal((await scan(scanRequest(jpeg, { 'Content-Type': 'application/pdf' }))).status, 415)
  assert.equal(authCalls, 0)
  assert.equal((await scan(scanRequest(jpeg, { authorization: 'Bearer expired' }))).status, 401)
  assert.equal((await scan(scanRequest(new Uint8Array(10)))).status, 400)
  assert.equal((await scan(scanRequest(new Uint8Array(2 * 1024 * 1024 + 1)))).status, 400)
  assert.equal(authCalls, 3)
  const anon = createScanner(config, async () =>
    Response.json({ id: 'anon', role: 'authenticated', is_anonymous: true }),
  )
  assert.equal((await anon(scanRequest())).status, 403)
  const pending = createScanner(config, async (url) => {
    if (url === config.url + '/auth/v1/user') return Response.json({ id: 'abc', role: 'authenticated' })
    assert.equal(url, config.url + '/rest/v1/rpc/healthfile_email_ready')
    return Response.json(false)
  })
  assert.equal((await pending(scanRequest())).status, 403)
  assert.equal((await createScanner({})(scanRequest())).status, 503)
})

test('Only the rendered page and fixed prompt go to Groq. Errors expose no raw data', async () => {
  let calls = 0
  const scan = createScanner(config, async (url, opts) => {
    if (url === config.url + '/auth/v1/user') return Response.json({ id: 'u', role: 'authenticated' })
    if (url === config.url + '/rest/v1/rpc/healthfile_email_ready') return Response.json(true)
    calls++
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions')
    assert.equal(opts.headers.Authorization, 'Bearer ' + config.groqKey)
    assert(!opts.body.includes('test-user'))
    assert.equal(JSON.parse(opts.body).model, 'qwen/qwen3.8-27b')
    return Response.json({ error: 'sensitive context' }, { status: 429 })
  })
  const result = await scan(scanRequest())
  assert.equal(result.status, 429)
  assert.equal(result.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await result.json(), { error: 'Scan unavailable' })
  assert.equal((await scan(scanRequest())).status, 429)
  assert.equal(calls, 1)
})

test('Ignore extra model fields, duplicate doctors, malformed phone numbers and unknown types', () => {
  const data = normalize({
    patient: 'secret',
    doctor: 'invented',
    document_type: 'invalid',
    clinic_name: 'null',
    doctors: [
      { name: 'Dr. One', phone_numbers: ['00000011', 'not a number'] },
      { name: 'DR. ONE' },
      null,
      { name: 'Dr. Two' },
    ],
  })
  assert.deepEqual(
    data.doctors.map((x) => x.name),
    ['Dr. One', 'Dr. Two'],
  )
  assert.deepEqual(data.doctors[0].phones, ['00000011'])
  assert.equal(data.kind, '')
  assert.equal(data.clinic, '')
  assert(!JSON.stringify(data).includes('secret'))
  assert(!('doctor' in data))
  assert.throws(() => normalize({ doctors: 'bad' }))
})

test('transcriptions keep printed units, decimal places and signs without copying extra fields', () => {
  const result = normalize({
    doctors: [],
    medicines: [
      {
        name: 'DemoMed',
        dosage: '1 tablet',
        timing: '0-1-0',
        food: '30 min before lunch',
        duration: null,
        advice: 'secret',
      },
      { name: null, dosage: '5 mg' },
    ],
    labs: [
      { name: 'Demo marker', value: '<0.50', unit: 'U/L', range: '0.20–1.00', patient: 'secret' },
      { name: 'Missing result', range: '1–3' },
      { name: 'Unclear', value: 3.4 },
      null,
    ],
  })
  assert.deepEqual(result.entries, [
    {
      kind: 'medicine',
      name: 'DemoMed',
      dosage: '1 tablet',
      timing: '0-1-0',
      food: '30 min before lunch',
      duration: '',
    },
    { kind: 'lab', name: 'Demo marker', value: '<0.50', unit: 'U/L', range: '0.20–1.00' },
  ])
  assert.equal(
    normalize({ doctors: [], medicines: Array(20).fill({ name: 'Demo' }) }).entries.length,
    12,
  )
})

test('missing and invalid food instructions stay blank for each medicine', () => {
  const result = normalize({
    doctors: [],
    medicines: [
      { name: 'Sample A', food: 'After food' },
      { name: 'Sample B', timing: 'Morning' },
      { name: 'Sample C', food: 'unknown' },
      { name: 'Sample D', food: 1 },
    ],
  })
  assert.deepEqual(
    result.entries.map((e) => e.food),
    ['After food', '', '', ''],
  )
})

test('AI dates require an unambiguous, valid calendar date with a full year', () => {
  for (const value of [
    '12-2-26',
    '12-2-2026',
    '2026-02-29',
    'DOB: 1 May 2025',
    '2026-10-01 / 2026-09-30',
  ])
    assert.equal(printedDate(value), '')
  assert.equal(printedDate('24/03/2026'), '2026-03-24')
  assert.equal(printedDate('12 February 2026'), '2026-02-12')
  assert.equal(printedDate('2026-02-12'), '2026-02-12')
})
