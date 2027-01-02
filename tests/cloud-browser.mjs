// Exercise the real SDK and browser UI against fictional HTTP responses.
// No live user account, verification mail or cloud documents are created.
import { chromium } from 'playwright'
import jsQR from 'jsqr'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { app } from '../server.mjs'
import { mkdir, readFile } from 'node:fs/promises'
import { preview } from 'vite'
import { cloudConfig } from '../supabase-config.mjs'
import { createScanner } from '../supabase/functions/scan-document/scanner.ts'

const hosted = process.argv.includes('--hosted')
const cloud = hosted
  ? cloudConfig()
  : { url: 'https://healthfile.example.test', key: 'sb_publishable_test' }
async function serve() {
  if (hosted) {
    const config = JSON.parse(await readFile('vercel.json', 'utf8'))
    const headers = Object.fromEntries(config.headers[0].headers.map((h) => [h.key, h.value]))
    const site = await preview({
      build: { outDir: config.outputDirectory },
      preview: { host: '127.0.0.1', port: 0, headers },
    })
    return site.httpServer
  }
  const api = app(':memory:', cloud).listen(0, '127.0.0.1')
  await once(api, 'listening')
  return api
}
const server = await serve()
const url = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
await page.addInitScript(() => {
  Object.defineProperty(navigator, 'deviceMemory', { value: 4 })
  const decode = window.createImageBitmap.bind(window)
  window.photoDecodes = []
  window.createImageBitmap = (blob, options) => {
    window.photoDecodes.push(options?.resizeWidth)
    return decode(blob, options)
  }
  window.testStreams = []
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (window.denyCamera || constraints.audio !== false)
      throw new DOMException('blocked', 'NotAllowedError')
    const canvas = document.createElement('canvas')
    canvas.width = 1920
    canvas.height = 1440
    const ctx = canvas.getContext('2d')
    const stream = canvas.captureStream(5)
    window.testStreams.push(stream)
    const timer = setInterval(() => {
      if (!stream.active) {
        clearInterval(timer)
        return
      }
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 1920, 1440)
      ctx.fillStyle = 'black'
      ctx.fillText('Fictional page', 50, 50)
    }, 100)
    return stream
  }
})
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'sample@example.test',
  user_metadata: { display_name: 'Demo Tester' },
}
const errors = []
let member = null
let scans = 0
let sentImage
let infoRequests = 0
let uploads = 0
const attachments = new Map()
let rejectPhoto = false
let interruptDelete = false
const removedSlots = []
const downloads = []
let resetRequests = 0
let passwordChanges = 0
let libraryRequests = 0
let googleEnabled = false
let googleAttempts = 0
let googleExchanges = 0
const scanner = createScanner(
  { url: cloud.url, anonKey: 'public-test', groqKey: 'test-only' },
  async (endpoint, options) => {
    if (endpoint === cloud.url + '/rest/v1/rpc/healthfile_email_ready')
      return Response.json(!verificationRequired)
    if (endpoint === cloud.url + '/auth/v1/user') {
      if (options.headers.authorization !== 'Bearer fake-for-test-only')
        return new Response(null, { status: 401 })
      return Response.json({ ...user, role: 'authenticated' })
    }
    if (endpoint !== 'https://api.groq.com/openai/v1/chat/completions')
      throw Error('Unexpected endpoint')
    const body = JSON.parse(options.body)
    if (!body.messages[0].content[1].image_url.url.startsWith('data:image/jpeg;base64,/9j/'))
      errors.push('Expected a rendered JPEG')
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              clinic_name: 'Garden Family Clinic',
              postal_address: '28 Maple Road, Fairview',
              document_type: 'Prescription',
              document_date: '12-2-26',
              medicines: [
                {
                  name: 'DemoMed A',
                  dosage: '1 tablet',
                  timing: 'Morning',
                  food: 'After food',
                  duration: '3 days',
                },
              ],
              labs: [
                { name: 'Demo marker', value: '4.2', unit: 'U/L', range: '2.0 – 6.0' },
                { name: 'Not reviewed', value: '9' },
              ],
              doctors: [
                {
                  name: 'Dr. Julia Smith',
                  registration_number: '1234',
                  qualifications: 'MD',
                  phone_numbers: ['00000001'],
                },
                {
                  name: 'Dr. Maya Rao',
                  registration_number: '5678',
                  qualifications: 'MBBS',
                  phone_numbers: ['00000002'],
                },
              ],
            }),
          },
        },
      ],
    })
  },
)
const click = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click()
let reminder = null
let emergency = null
let row = null,
  original = false
let directSignup = true,
  confirmed = false,
  resendCount = 0
let verificationRequired = false
let completions = 0
const session = {
  user,
  expires_in: 3600,
  access_token: 'fake-for-test-only',
  refresh_token: 'test-only',
  token_type: 'bearer',
}
page.setDefaultTimeout(10000)
page.on('pageerror', (e) => errors.push(e.message))
// Deny all other network requests, including any accidental local API fallback.
await page.route('**/*', (route) => {
  const address = route.request().url()
  if (address.startsWith(url + '/') && !(hosted && address.startsWith(url + '/api/')))
    return route.continue()
  errors.push(new URL(address).pathname)
  return route.abort()
})
await page.route(cloud.url + '/**', async (route) => {
  const req = route.request(),
    path = new URL(req.url()).pathname,
    method = req.method()
  const send = (json) => route.fulfill({ json, headers: { 'access-control-allow-origin': url } })
  if (path === '/auth/v1/settings') return send({ external: { email: true, google: googleEnabled } })
  if (path === '/rest/v1/rpc/healthfile_email_ready') return send(!verificationRequired)
  if (path === '/rest/v1/rpc/healthfile_finish_verification') {
    assert.equal(passwordChanges, 1)
    completions++
    verificationRequired = false
    return send(true)
  }
  if (path === '/auth/v1/authorize') {
    const params = new URL(req.url()).searchParams
    if (
      params.get('provider') !== 'google' ||
      params.get('redirect_to') !== url + '/' ||
      !params.has('code_challenge')
    )
      errors.push('Unexpected Google redirect')
    googleAttempts++
    const next = googleAttempts === 1 ? '?error=access_denied' : '?code=fictional-code'
    return route.fulfill({ status: 302, headers: { location: url + '/' + next } })
  }
  if (path === '/auth/v1/token' && new URL(req.url()).searchParams.get('grant_type') === 'pkce') {
    googleExchanges++
    if (req.postDataJSON().auth_code !== 'fictional-code' || !req.postDataJSON().code_verifier)
      errors.push('Missing Google authorization exchange')
    return send({ ...session, user: { ...user, user_metadata: { full_name: 'Demo Tester' } } })
  }
  if (path === '/functions/v1/scan-document') {
    scans++
    sentImage = req.postDataBuffer()
    if (scans === 2)
      return route.fulfill({
        status: 429,
        headers: { 'access-control-allow-origin': url },
        json: { error: 'limit' },
      })
    const result = await scanner(
      new Request(req.url(), {
        method,
        headers: { ...req.headers(), origin: 'https://gethealthfile.vercel.app' },
        body: req.postDataBuffer(),
      }),
    )
    return route.fulfill({
      status: result.status,
      json: await result.json(),
      headers: { 'access-control-allow-origin': url },
    })
  }
  if (path === '/auth/v1/recover') {
    resetRequests++
    if (
      req.postDataJSON().email !== user.email ||
      req.postDataJSON().password ||
      new URL(req.url()).searchParams.get('redirect_to') !== 'https://gethealthfile.vercel.app/'
    )
      errors.push('Unexpected reset request')
    if (resetRequests === 2)
      return route.fulfill({
        status: 429,
        headers: { 'access-control-allow-origin': url, 'x-supabase-api-version': '2024-01-01' },
        json: { error_code: 'over_email_send_rate_limit', msg: 'Rate limited' },
      })
    if (resetRequests === 3)
      return route.fulfill({
        status: 500,
        headers: { 'access-control-allow-origin': url, 'x-supabase-api-version': '2024-01-01' },
        json: { error_code: 'unexpected_failure', msg: 'Error sending recovery email' },
      })
    return send({})
  }
  if (path === '/auth/v1/user' && method === 'PUT') {
    if (req.postDataJSON().password !== 'fictional-new-password')
      errors.push('Unexpected password update')
    passwordChanges++
    return send(user)
  }
  if (path === '/auth/v1/signup') {
    if (req.postDataJSON().email !== user.email)
      return route.fulfill({
        status: 429,
        headers: { 'access-control-allow-origin': url },
        json: { msg: 'Email rate limit exceeded' },
      })
    if (directSignup) {
      if (req.postDataJSON().data.display_name !== user.user_metadata.display_name)
        errors.push('Missing signup display name')
      return send(session)
    }
    return send(user)
  }
  if (path === '/auth/v1/resend') {
    const body = req.postDataJSON()
    if (body.email !== user.email || body.type !== 'signup' || body.password)
      errors.push('Unexpected resend request')
    resendCount++
    if (resendCount === 1)
      return route.fulfill({
        status: 429,
        headers: { 'access-control-allow-origin': url, 'x-supabase-api-version': '2024-01-01' },
        json: { error_code: 'over_email_send_rate_limit', msg: 'Rate limited' },
      })
    return send({})
  }
  if (path === '/auth/v1/token' && !confirmed) {
    return route.fulfill({
      status: 400,
      headers: { 'access-control-allow-origin': url, 'x-supabase-api-version': '2024-01-01' },
      json: { error_code: 'email_not_confirmed', msg: 'Email not confirmed' },
    })
  }
  if (path === '/auth/v1/token') return send(session)
  if (path === '/auth/v1/user') return send(user)
  if (path === '/auth/v1/logout') return send({})
  if (path === '/rest/v1/healthfile_reminders') {
    if (method === 'DELETE') {
      assert.equal(new URL(req.url()).searchParams.get('record_id'), 'eq.' + row.id)
      assert.equal(new URL(req.url()).searchParams.get('slot'), 'eq.0')
      reminder = null
    }
    return send(reminder ? [reminder] : [])
  }
  if (path === '/rest/v1/rpc/healthfile_save_reminder') {
    const d = req.postDataJSON()
    assert.equal(d.record_key, row.id)
    assert.equal(d.person_key, member.id)
    assert.equal(d.entry_index, 0)
    assert.equal(d.push_url, 'https://fcm.googleapis.com/fcm/send/fixture')
    assert.deepEqual(d.expected, row.entries[0])
    reminder = {
      record_id: d.record_key,
      slot: d.entry_index,
      zone: d.timezone_name,
      start_on: d.first_day,
      end_on: d.last_day,
      times: d.clock_times,
    }
    return send(null)
  }
  if (path === '/rest/v1/healthfile_emergency_cards') {
    const params = new URL(req.url()).searchParams
    if (method === 'POST') {
      emergency = { ...req.postDataJSON(), updated_at: '2026-01-01T12:00:00Z' }
      return send(emergency)
    }
    const match =
      params.get('owner_id') === 'eq.' + user.id &&
      params.get('member_id') === (emergency?.member_id ? 'eq.' + emergency.member_id : 'is.null')
    if (method === 'GET') return send(emergency && match ? [emergency] : [])
    if (!match || params.get('updated_at') !== 'eq.' + emergency.updated_at) return send(null)
    if (method === 'PATCH') {
      emergency = { ...emergency, ...req.postDataJSON(), updated_at: '2026-02-01T12:00:00Z' }
      return send(emergency)
    }
    if (method === 'DELETE') {
      emergency = null
      return send({ updated_at: '2026-02-01T12:00:00Z' })
    }
  }
  if (path === '/rest/v1/healthfile_members') {
    if (method === 'POST') {
      member = { id: '55555555-5555-4555-8555-555555555555', ...req.postDataJSON() }
      return send(member)
    }
    if (method === 'PATCH') {
      Object.assign(member, req.postDataJSON())
      return send(member)
    }
    if (method === 'DELETE') {
      const id = member.id
      member = null
      return send({ id })
    }
    return send(member ? [member] : [])
  }
  if (path === '/rest/v1/healthfile_records') {
    libraryRequests++
    if (method === 'POST') {
      row = {
        owner_id: user.id,
        created_at: new Date().toISOString(),
        kind: '',
        starred: false,
        title: '',
        doctor: '',
        clinic: '',
        address: '',
        document_date: null,
        review: true,
        tags: '',
        ...req.postDataJSON(),
      }
      return send(row)
    }
    if (method === 'PATCH') {
      Object.assign(row, req.postDataJSON())
      return send(row)
    }
    if (method === 'DELETE') {
      const id = row.id
      row = null
      return send({ id })
    }
    const filter = new URL(req.url()).searchParams.get('trashed_at')
    if (filter === 'is.null' && row?.trashed_at) return send([])
    if (filter === 'not.is.null') return send(row?.trashed_at && !row.purge_requested ? [row] : [])
    return send(req.headers().accept?.includes('vnd.pgrst.object') ? row : row ? [row] : [])
  }
  if (path.includes('/storage/v1/object/')) {
    if (path.includes('/object/info/')) {
      infoRequests++
      return send({ size: original.length })
    }
    if (method === 'DELETE') {
      const paths = req.postDataJSON().prefixes
      if (interruptDelete)
        return route.fulfill({
          status: 400,
          json: { message: 'interrupted' },
          headers: { 'access-control-allow-origin': url },
        })
      for (const object of paths) {
        const key = object.split('/').at(-1)
        removedSlots.push(key)
        if (key === '0') original = false
        else attachments.delete(key)
      }
      return send([])
    }
    if (method === 'GET') {
      downloads.push(path.split('/').at(-1))
      if (rejectPhoto)
        return route.fulfill({
          status: 404,
          json: { message: 'missing' },
          headers: { 'access-control-allow-origin': url },
        })
      return route.fulfill({
        body: path.endsWith('/0') ? original : attachments.get(path.split('/').at(-1)),
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': url },
      })
    }
    if (method === 'POST') {
      uploads++
      if (rejectPhoto)
        return route.fulfill({
          status: 400,
          json: { message: 'failed' },
          headers: { 'access-control-allow-origin': url },
        })
      const data = await new Response(req.postDataBuffer(), {
        headers: { 'content-type': req.headers()['content-type'] },
      }).formData()
      const bytes = Buffer.from(await data.get('').arrayBuffer())
      if (path.endsWith('/0')) original = bytes
      else {
        assert.notEqual(req.headers()['x-upsert'], 'true')
        attachments.set(path.split('/').at(-1), bytes)
      }
      return send({ Key: path })
    }
  }
  errors.push(method + ' ' + path)
  return route.abort()
})
try {
  await mkdir('test-results', { recursive: true })
  await page.goto(url)
  await page.getByText('Sign in to HealthFile Cloud').waitFor()
  assert.equal(await page.getByText(/Resend confirmation/).count(), 0)
  await page.screenshot({ path: 'test-results/cloud.png' })
  assert.equal(await page.getByText('Continue with Google').count(), 0)
  await page.getByLabel('Email', { exact: true }).fill(user.email)
  await click('Forgot password?')
  assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), user.email)
  await click('Send reset link')
  await page.getByText('Reset link requested').waitFor()
  await page.screenshot({ path: 'test-results/reset-request.png' })
  await click('Back to sign in')
  await click('Forgot password?')
  await click('Send reset link')
  await page.getByText(/Too many email requests/).waitFor()
  await click('Send reset link')
  await page.getByText(/HealthFile could not send the reset email/).waitFor()
  assert.equal(await page.getByText(/project team addresses/).count(), 0)
  assert.equal(resetRequests, 3)
  await page.goto(url + '/?test=expired#error=access_denied&error_code=otp_expired')
  await page.getByText('This link is no longer valid').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  await click('Request a new link')
  await click('Back to sign in')
  await page.goto(
    url +
      '/?test=reset#' +
      new URLSearchParams({
        type: 'recovery',
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        token_type: 'bearer',
        expires_in: '3600',
      }),
  )
  await page.getByText('Choose a new password').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  await page.screenshot({ path: 'test-results/reset-form.png' })
  await page.getByLabel('New password', { exact: true }).fill('fictional-new-password')
  await page.getByLabel('Confirm new password').fill('fictional-other-password')
  await click('Update password')
  await page.getByText(/passwords do not match/).waitFor()
  assert.equal(passwordChanges, 0)
  await page.getByLabel('Confirm new password').fill('fictional-new-password')
  await click('Update password')
  await page.getByText('Password updated').waitFor()
  assert.equal(passwordChanges, 1)
  assert.equal(completions, 1)
  assert.equal(libraryRequests, 0)
  await click('Sign in')
  await page.reload()
  await page.getByText('Sign in to HealthFile Cloud').waitFor()
  await click('Create a cloud account')
  await page.getByLabel('Display name').fill('Demo Tester')
  async function fill() {
    await page.getByLabel('Email', { exact: true }).fill(user.email)
    await page.getByLabel('Password', { exact: true }).fill('fictional-only')
  }
  await fill()
  await click('Create account')
  await page.getByText('Your archive is ready').waitFor()
  assert.equal(resendCount, 0)
  verificationRequired = true
  const readsBeforeReload = libraryRequests
  await page.reload()
  await page.getByText('Verify your email', { exact: true }).waitFor()
  assert.equal(resetRequests, 3)
  assert.equal(libraryRequests, readsBeforeReload)
  await click('Back to sign in')
  verificationRequired = false
  confirmed = true
  await fill()
  await click('Sign in')
  await page.getByText('Your archive is ready').waitFor()
  await click('Profile menu')
  await click('Sign out')
  await click('Sign out', page.getByRole('dialog'))
  // Auto-confirmed trial accounts never load an archive while waiting for inbox proof.
  verificationRequired = true
  const readsBefore = libraryRequests
  await fill()
  await click('Sign in')
  await page.getByText('Verify your email', { exact: true }).waitFor()
  assert.equal(resetRequests, 3)
  assert.equal(libraryRequests, readsBefore)
  await click('Send verification link')
  await page.getByText('Reset link requested').waitFor()
  assert.equal(resetRequests, 4)
  assert.equal(libraryRequests, readsBefore)
  await click('Back to sign in')
  verificationRequired = false
  // New accounts rely on Supabase confirmation before the first login.
  directSignup = false
  confirmed = false
  await click('Create a cloud account')
  await page.getByLabel('Display name').fill('Demo Tester')
  await fill()
  await click('Create account')
  await page.getByText(/Check your email/).waitFor()
  assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), user.email)
  assert.equal(await page.getByLabel('Password', { exact: true }).inputValue(), '')
  assert(await page.getByRole('button', { name: /Resend confirmation in/ }).isDisabled())
  await page.reload()
  await click('Create a cloud account')
  await page.getByLabel('Display name').fill('Another tester')
  await fill()
  await page.getByLabel('Email', { exact: true }).fill('other@example.test')
  await click('Create account')
  await page.getByText(/The email limit was reached/).waitFor()
  await click('Already registered? Sign in')
  await fill()
  await click('Sign in')
  await page.getByText(/Check your email/).waitFor()
  await click('Resend confirmation email')
  await page.getByText(/No new email was sent/).waitFor()
  assert(await page.getByRole('button', { name: 'Sign in', exact: true }).isEnabled())
  await click('Resend confirmation email')
  await page.getByText(/A new link was requested/).waitFor()
  await page.screenshot({ path: 'test-results/confirmation.png' })
  assert.equal(resendCount, 2)
  confirmed = true
  await fill()
  await click('Sign in')
  const back = async () => {
    await page.waitForFunction(() => history.state?.healthFileLayer)
    await page.evaluate(() => history.back())
  }
  await click('Emergency Health Card')
  const cardDialog = page.getByRole('dialog')
  const cardField = (name) => cardDialog.getByLabel(name, { exact: true })
  await cardField('Name on card').fill('Demo Person')
  await cardField('Blood group').selectOption('O+')
  await cardField('Known allergies').fill('Demo pollen')
  await cardField('Medical conditions').fill('Sample condition')
  await cardField('Current medications').fill('Sample medicine')
  await cardField('Contact name').fill('Demo parent')
  await cardField('Phone number').fill('+91 00000 00000')
  await cardField('Insurer').fill('Demo insurance')
  await cardField('Policy number').fill('PRIVATE-123')
  await click('Save card')
  await click('Edit', cardDialog)
  await cardField('Known allergies').fill('Pollen • पराग')
  await click('Save card')
  await cardDialog.getByText('Pollen • पराग').waitFor()
  await page.screenshot({ path: 'test-results/sos-card.png' })
  await click('Close')
  await click('Emergency Health Card')
  await click('Create QR')
  assert(await page.getByRole('button', { name: 'Preview QR' }).isDisabled())
  for (const label of ['Blood group', 'Known allergies', 'Emergency contact'])
    await cardField(label).check()
  await click('Preview QR')
  const summary = await cardDialog.locator('pre').textContent()
  assert.equal(
    summary,
    'HealthFile • Emergency card\nSelf-reported • 2026-02-01 UTC\nBlood group — O+\nKnown allergies — Pollen • पराग\nEmergency contact — Demo parent · +91 00000 00000',
  )
  await click('Generate QR')
  const [download] = await Promise.all([page.waitForEvent('download'), click('Save QR')])
  const png = await readFile(await download.path())
  const decoded = await page.evaluate(async (b64) => {
    const pic = new Image()
    pic.src = 'data:image/png;base64,' + b64
    await pic.decode()
    const c = document.createElement('canvas')
    c.width = pic.width
    c.height = pic.height
    const ctx = c.getContext('2d')
    ctx.drawImage(pic, 0, 0)
    const bytes = ctx.getImageData(0, 0, c.width, c.height).data
    let encoded = ''
    for (let i = 0; i < bytes.length; i += 16384)
      encoded += String.fromCharCode(...bytes.subarray(i, i + 16384))
    return { pixels: btoa(encoded), w: c.width, h: c.height }
  }, png.toString('base64'))
  const result = jsQR(new Uint8ClampedArray(Buffer.from(decoded.pixels, 'base64')), decoded.w, decoded.h)
  assert.equal(result?.data, summary)
  await page.setViewportSize({ width: 320, height: 640 })
  assert(await cardDialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.screenshot({ path: 'test-results/sos-qr.png' })
  await back()
  await click('Create QR')
  assert.equal(await cardDialog.locator('input:checked').count(), 0)
  await click('Back', cardDialog)
  await click('Close')
  await page.setViewportSize({ width: 390, height: 844 })
  console.log(
    'Passed emergency card save, edit, opt-in, preview and independent decoding of the downloaded multilingual QR.',
  )
  await click('Doctors')
  await back()
  await page.getByRole('button', { name: 'Scan document', exact: true }).waitFor()
  await click('Scan document')
  await click('Take photo')
  await click('Capture page')
  await click('Retake')
  await click('Capture page')
  await click('Use photo')
  const privacy = page.getByRole('dialog', { name: 'Hide personal details' })
  await privacy.locator('canvas').waitFor()
  await back()
  await page.getByRole('button', { name: 'Save now' }).waitFor()
  // Simulate a phone that cannot start OCR. Never fall back to an automatic cloud scan.
  await page.evaluate(() => {
    window.originalWorker = window.Worker
    window.Worker = class {
      constructor() {
        throw Error('No worker available')
      }
    }
  })
  await click('Review page 1 for Groq')
  await page.getByText(/Automatic check unavailable/).waitFor()
  await page.evaluate(() => {
    window.Worker = window.originalWorker
  })
  await click('Continue without AI')
  await page.getByRole('button', { name: 'Save now' }).waitFor()
  assert(
    await page.evaluate(
      () => window.testStreams.length === 2 && window.testStreams.every((s) => !s.active),
    ),
  )
  assert.equal(uploads, 0)
  assert.equal(scans, 0)
  await back()
  await page.getByText('Discard unsaved changes?').waitFor()
  await click('Discard')
  await click('Scan document')
  await click('Take photo')
  await page.waitForFunction(() => window.testStreams.length === 3)
  await back()
  await page.getByRole('button', { name: 'Take photo' }).waitFor()
  await page.waitForFunction(() => window.testStreams.every((s) => !s.active))
  await page.evaluate(() => {
    window.denyCamera = true
  })
  await click('Take photo')
  await page.getByText(/Camera access is off/).waitFor()
  const picker = page.waitForEvent('filechooser')
  await click('Choose files')
  await picker
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 4096
    canvas.height = 3072
    const ctx = canvas.getContext('2d')
    const files = []
    for (const color of ['red', 'green']) {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 4096, 3072)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg'))
      files.push(new File([blob], color + '.jpg', { type: blob.type }))
    }
    canvas.width = canvas.height = 0
    window.photoDecodes = []
    const input = document.querySelector('dialog input[type=file]')
    const transfer = new DataTransfer()
    for (const photo of files) transfer.items.add(photo)
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.locator('canvas').waitFor()
  assert.deepEqual(await page.evaluate(() => window.photoDecodes), [1080])
  assert.equal(await page.locator('canvas').evaluate((c) => Math.max(c.width, c.height)), 1080)
  await click('Next page')
  await page.waitForFunction(
    () => document.querySelector('canvas')?.getContext('2d').getImageData(1, 1, 1, 1).data[1] > 100,
  )
  assert.deepEqual(await page.evaluate(() => window.photoDecodes), [1080, 1080])
  await click('Close')
  await click('Discard')
  console.log('Passed simulated 4 GB camera, Back, denied access, and two 12 MP gallery pages.')
  await click('Scan document')
  await click('Try a sample scan')
  await page.getByRole('button', { name: 'Accept Doctor' }).waitFor({ timeout: 30000 })
  assert.equal(scans, 0)
  await click('Accept Doctor')
  await page.getByLabel('Record title').fill('Cloud sample')
  await click('Save details')
  await click('Close')
  assert.equal(row.doctor, 'Dr. Julia Smith')
  assert(original.length > 0)
  row.kind = 'Prescription'
  row.files.push({ ...row.files[0], angle: 90 })
  attachments.set('1', Buffer.from(original))
  await page.reload()
  await page.getByRole('button', { name: 'Home', exact: true }).waitFor()
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByText('Recent records').waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'test-results/quick-home.png' })
  await page.getByRole('region', { name: 'Quick access' }).waitFor()
  await click('Upload')
  await click('Close')
  await click('Starred')
  await page.getByText('No starred records').waitFor()
  await click('Home')
  await click('View all')
  await click('Starred')
  await page.getByText('No starred records').waitFor()
  await click('Home')
  await click('Scan')
  await click('Close')
  const openSample = async () => {
    await click('Cloud sample')
    const record = page.getByRole('dialog', { name: 'Record details' })
    await record.getByRole('heading', { name: 'Cloud sample' }).waitFor()
    await record.locator('canvas').waitFor()
    await page.screenshot({ path: 'test-results/record-details.png' })
    await record.getByRole('button', { name: 'Open page full screen' }).click()
  }
  await openSample()
  const preview = page.getByRole('dialog', { name: 'Full page preview' })
  const checkFullPage = async () => {
    await preview.locator('canvas').waitFor()
    await page.waitForFunction(() => !!document.querySelector('dialog canvas')?.width)
    const layout = await preview.evaluate((dialog) => {
      const canvas = dialog.querySelector('canvas')
      const box = canvas.getBoundingClientRect()
      const bar = dialog.querySelector('.tools').getBoundingClientRect()
      if (Math.abs(box.width - innerWidth) >= 2 || Math.abs(box.height + bar.height - innerHeight) >= 2)
        console.log(
          'Viewer bounds',
          JSON.stringify({
            width: innerWidth,
            height: innerHeight,
            bar: bar.toJSON(),
            canvas: box.toJSON(),
            transform: canvas.style.transform,
            pixels: canvas.width,
          }),
        )
      return {
        fit: getComputedStyle(canvas).objectFit,
        onePage: dialog.querySelectorAll('canvas').length === 1,
        visible:
          box.width > 0 &&
          box.height > 0 &&
          box.left >= 0 &&
          box.top >= bar.bottom &&
          box.bottom <= innerHeight &&
          box.right <= innerWidth,
        fillsScreen:
          Math.abs(box.width - innerWidth) < 2 && Math.abs(box.height + bar.height - innerHeight) < 2,
        noScroll: [dialog, canvas.closest('.viewport')].every(
          (el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth,
        ),
      }
    })
    assert.deepEqual(layout, {
      fit: 'contain',
      onePage: true,
      visible: true,
      fillsScreen: true,
      noScroll: true,
    })
  }
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [1280, 800],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await checkFullPage()
  }
  assert.deepEqual(downloads, ['0'])
  const screen = await page.context().newCDPSession(page)
  await screen.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  const touch = (type, ...xs) =>
    screen.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: xs.map((x, id) => ({ x, y: 350, id })),
    })
  const swipe = async (a, b) => {
    await touch('touchStart', a)
    await touch('touchMove', b)
    await touch('touchEnd')
  }
  await touch('touchStart', 150, 230)
  await touch('touchMove', 85, 295)
  await touch('touchEnd')
  await page.getByRole('button', { name: 'Fit page' }).waitFor()
  assert(
    await preview.locator('canvas').evaluate((c) => c.getBoundingClientRect().width > innerWidth * 1.6),
  )
  await swipe(300, 80)
  await preview.getByText('1 / 2').waitFor()
  await click('Fit page')
  await page.getByRole('button', { name: 'Fit page' }).waitFor({ state: 'hidden' })
  await checkFullPage()
  await swipe(310, 80)
  await preview.getByText('2 / 2').waitFor()
  await checkFullPage()
  await swipe(80, 310)
  await preview.getByText('1 / 2').waitFor()
  await checkFullPage()
  await screen.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  console.log('Passed two-finger zoom, pan, fit and swipes in both directions.')
  await click('Next page')
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas')
    return c && c.width > c.height
  })
  assert.deepEqual(downloads, ['0', '1'])
  await checkFullPage()
  await back()
  const details = page.getByRole('dialog', { name: 'Record details' })
  await details.locator('canvas').waitFor()
  assert(
    await details
      .locator('.viewport')
      .evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth),
  )
  await click('Open page full screen')
  await checkFullPage()
  assert(await preview.getByRole('button', { name: 'Next page' }).isDisabled())
  await click('Record details')
  await click('Full screen')
  await checkFullPage()
  await page.keyboard.press('Escape')
  await details.waitFor()
  assert.deepEqual(downloads, ['0', '1'])
  console.log('Passed full-page fit, rotation, multi-page viewing, tap, Back and Escape.')
  console.log('Passed loading saved photos only when opened.')
  const oldFile = original
  const oldRecord = structuredClone(row)
  await click('Add photos')
  const input = page.locator('dialog input[type=file]')
  await input.setInputFiles({ name: 'copy.png', mimeType: 'image/png', buffer: original })
  await click('Save 1 photo')
  await page.getByText('This photo is already included.').waitFor()
  await click('Remove')
  await page.evaluate(async () => {
    const input = document.querySelector('dialog input[type=file]')
    const transfer = new DataTransfer()
    const c = document.createElement('canvas')
    for (const color of ['orange', 'cyan']) {
      c.getContext('2d').fillStyle = color
      c.getContext('2d').fillRect(0, 0, c.width, c.height)
      transfer.items.add(
        new File([await new Promise((resolve) => c.toBlob(resolve))], color + '.png', {
          type: 'image/png',
        }),
      )
    }
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await click('Next photo')
  rejectPhoto = true
  await click('Save 2 photos')
  await page.getByText(/Could not add the photo/).waitFor()
  assert.deepEqual(row, oldRecord)
  rejectPhoto = false
  await click('Save 2 photos')
  await details.getByText('3 / 4').waitFor()
  assert.equal(original, oldFile)
  assert.deepEqual({ ...row, files: row.files.slice(0, 2) }, oldRecord)
  assert.equal(row.files.length, 4)
  assert.equal(attachments.size, 3)
  await click('Close')
  await page.reload()
  await openSample()
  await checkFullPage()
  for (let i = 2; i <= 4; i++) {
    await click('Next page')
    await preview.getByText(i + ' / 4').waitFor()
    await checkFullPage()
  }
  console.log('Passed duplicate prevention, attachment retry, original preservation and reopening.')
  const prior = structuredClone(row)
  const countBefore = removedSlots.length
  const medicinePhoto = attachments.get('2')
  await click('Previous page')
  await checkFullPage()
  await click('Delete photo')
  await page.getByRole('dialog', { name: 'Delete photo?' }).locator('canvas').waitFor()
  await page.getByText(/Page 3 of 4/).waitFor()
  await click('Cancel')
  await checkFullPage()
  assert.deepEqual(row, prior)
  assert.equal(removedSlots.length, countBefore)
  await click('Delete photo')
  interruptDelete = true
  await click('Delete this photo')
  await page.getByText(/Photo removal interrupted/).waitFor()
  assert.equal(removedSlots.length, countBefore)
  interruptDelete = false
  await click('Delete this photo')
  await preview.getByText('3 / 3').waitFor()
  await checkFullPage()
  assert.deepEqual(removedSlots.slice(countBefore), ['2'])
  assert.deepEqual({ ...row, files: prior.files }, prior)
  assert.deepEqual(
    row.files.map((f) => f.slot),
    ['0', '1', '3'],
  )
  assert.equal(downloads.at(-1), '3')
  await click('Record details')
  await click('Add photos')
  await input.setInputFiles({ name: 'medicine.png', mimeType: 'image/png', buffer: medicinePhoto })
  await click('Save 1 photo')
  await details.getByText('4 / 4').waitFor()
  const newKey = row.files[3].slot
  assert.match(newKey, /^[0-9a-f-]{36}$/)
  await click('Close')
  await page.reload()
  await openSample()
  await checkFullPage()
  await click('Record details')
  for (const n of [3, 2, 1]) {
    await click('Delete photo')
    await click('Delete this photo')
    await details.locator('canvas').waitFor()
    await page.waitForFunction(() => !document.querySelector('dialog .photo-delete'))
    assert.equal(row.files.length, n)
  }
  assert.deepEqual(removedSlots.slice(countBefore), ['2', '0', '1', '3'])
  assert.equal(downloads.at(-1), newKey)
  assert.equal(await details.getByRole('button', { name: 'Delete photo', exact: true }).count(), 0)
  assert.equal(row.files[0].slot, newKey)
  assert.equal(row.title, prior.title)
  console.log(
    'Passed cancel, interrupted removal, stable file keys, re-attach, reload and last photo protection.',
  )
  await click('Delete record')
  await click('Move to bin')
  await page.getByText('Your archive is ready').waitFor()
  assert(row.trashed_at)
  assert.equal(attachments.size, 1)
  await page.reload()
  await page.getByText('Your archive is ready').waitFor()
  await click('Profile menu')
  await click('Recycle Bin')
  await page.getByText(/30 days left/).waitFor()
  const binDialog = page.getByRole('dialog', { name: 'Recycle Bin' })
  await page.setViewportSize({ width: 320, height: 640 })
  assert(await binDialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.screenshot({ path: 'test-results/recycle-bin.png' })
  await click('Delete forever')
  await click('Cancel')
  await click('Restore')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Cloud sample')
  await details.locator('canvas').waitFor()
  assert.equal(downloads.at(-1), newKey)
  assert.equal(row.trashed_at, null)
  await click('Close')
  await click('Actions for Cloud sample')
  await click('Delete')
  await click('Move to bin')
  await page.getByText('Your archive is ready').waitFor()
  await click('Profile menu')
  await click('Recycle Bin')
  await click('Delete forever')
  await click('Delete forever')
  await page.getByText('Recycle Bin is empty').waitFor()
  assert(row.purge_requested)
  await click('Close')
  console.log('Passed soft deletion, reload, restore, stable original file, and confirmed purge.')
  // Simulate the background worker for the next fixture.
  row = null
  attachments.clear()
  await click('Family profiles')
  await click('Add family member')
  await page.getByLabel('Member name').fill('Mira')
  await page.getByLabel('Relationship (optional)').fill('Sister')
  await click('Create profile')
  await page.getByRole('heading', { name: 'Family records' }).waitFor()
  await click('Emergency Health Card')
  assert.equal(await cardField('Name on card').inputValue(), '')
  await click('Cancel')
  await click('Scan document')
  const optIn = page.getByRole('checkbox', { name: /Auto-fill with Groq AI/ })
  assert.equal(await optIn.isChecked(), false)
  await optIn.check()
  await click('Try a sample scan')
  await privacy.getByRole('button', { name: 'Remove box 1' }).waitFor({ timeout: 32000 })
  assert.equal(scans, 0)
  assert.equal(await privacy.locator('.mask-cover').count(), 1)
  await page.screenshot({ path: 'test-results/privacy-suggestions.png' })
  await page.setViewportSize({ width: 320, height: 640 })
  assert(await privacy.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await click('Enlarge page')
  await click('Fit width')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Remove box 1')
  await click('Preview AI copy')
  assert(await page.getByRole('button', { name: 'Send to Groq' }).isDisabled())
  await click('Edit boxes')
  await click('Undo')
  await click('Draw box')
  const canvasBounds = await privacy.locator('canvas').boundingBox()
  await page.mouse.move(canvasBounds.x + 12, canvasBounds.y + 12)
  await page.mouse.down()
  await page.mouse.move(canvasBounds.x + 60, canvasBounds.y + 30)
  await page.mouse.up()
  assert.equal(await privacy.locator('.mask-cover').count(), 2)
  await click('Undo')
  await click('Preview AI copy')
  await click('Edit boxes')
  assert.equal(scans, 0)
  await click('Preview AI copy')
  const outgoing = page.getByAltText('Exact page prepared for Groq')
  const previewBytes = await outgoing.evaluate(async (img) => {
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    // Blank spaces between characters must also be black, unlike the original.
    for (let x = 90; x < 410; x += 5)
      if (ctx.getImageData(x, 660, 1, 1).data[0] > 20) throw Error('Patient name not fully covered')
    if (ctx.getImageData(95, 320, 1, 1).data[0] < 220) throw Error('Doctor row covered')
    return Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer()))
  })
  assert.equal(scans, 0)
  await click('Send to Groq')
  await page.getByText('Which doctor did you see?').waitFor()
  assert.deepEqual(sentImage, Buffer.from(previewBytes))
  console.log('Passed on-device detection, editing, cancellation and exact reviewed JPEG upload.')
  assert.equal(scans, 1)
  assert.equal(await page.getByLabel('Doctor', { exact: true }).inputValue(), '')
  assert.equal(await page.getByLabel('Document date').inputValue(), '')
  await page.getByText(/Confirm the date manually/).waitFor()
  assert.equal(await page.getByLabel('Clinic or lab').inputValue(), 'Garden Family Clinic')
  assert.equal(await page.getByLabel('Address').inputValue(), '28 Maple Road, Fairview')
  assert.equal(
    await page.getByRole('combobox', { name: 'Type', exact: true }).inputValue(),
    'Prescription',
  )
  assert(!row && !original)
  await page.getByRole('button', { name: /Dr. Maya Rao/ }).click()
  assert.equal(await page.getByLabel('Doctor', { exact: true }).inputValue(), 'Dr. Maya Rao')
  await page.getByLabel('Clinic or lab').fill('User correction')
  const meal = page.getByLabel('Food instructions', { exact: true })
  assert.equal(await meal.inputValue(), 'After food')
  await meal.fill('After breakfast')
  await page.getByLabel('Duration', { exact: true }).fill('2 days')
  await page.screenshot({ path: 'test-results/entry-review.png' })
  await click('Confirm medicine')
  await page.getByRole('button', { name: 'Confirm result' }).first().click()
  await page.screenshot({ path: 'test-results/ai-review.png' })
  await click('Review page 1 for Groq')
  await privacy.getByRole('button', { name: 'Preview AI copy' }).click({ timeout: 32000 })
  assert.equal(scans, 1)
  await click('Send to Groq')
  await page.getByText(/Groq scan limit reached.*save memory/).waitFor()
  await click('Read text')
  await page.getByRole('button', { name: 'Accept Document date' }).waitFor({ timeout: 30000 })
  assert.equal(scans, 2)
  assert.equal(await page.getByLabel('Clinic or lab').inputValue(), 'User correction')
  await click('Accept Document date')
  await click('Save details')
  await click('Close')
  assert.equal(row.doctor, 'Dr. Maya Rao')
  assert.deepEqual(row.entries, [
    {
      kind: 'medicine',
      name: 'DemoMed A',
      dosage: '1 tablet',
      timing: 'Morning',
      food: 'After breakfast',
      duration: '2 days',
    },
    { kind: 'lab', name: 'Demo marker', value: '4.2', unit: 'U/L', range: '2.0 – 6.0' },
  ])
  assert.equal(row.clinic, 'User correction')
  assert.equal(row.document_date, '2026-05-14')
  assert.equal(row.member_id, member.id)
  assert.match(row.files[0].sha256, /^[a-f0-9]{64}$/)
  const beforeDuplicates = uploads
  assert(!JSON.stringify(row).includes('5678'))
  const reupload = () =>
    page.locator('input[multiple]').setInputFiles({
      name: 'renamed.png',
      mimeType: 'image/png',
      buffer: original,
    })
  await page.reload()
  await page.getByText('Your archive is ready').waitFor()
  await click('Upload')
  await reupload()
  await page.getByRole('button', { name: 'Save now' }).waitFor()
  await click('Close')
  await click('Discard')
  await click('My Medicines')
  await page.getByText('No saved medicines yet').waitFor()
  const profile = page.getByRole('combobox', { name: 'Records for' })
  await profile.selectOption(member.id)
  const medicine = page.locator('.medicine-card')
  assert.equal(await medicine.count(), 1)
  assert.match(await medicine.innerText(), /After breakfast/)
  assert.doesNotMatch(await medicine.innerText(), /Demo marker/)
  assert.equal(reminder, null)
  await page.evaluate(() => {
    Object.defineProperty(Notification, 'permission', {
      configurable: true,
      get: () => (window.allowed ? 'granted' : 'default'),
    })
    Notification.requestPermission = async () => (window.allowed ? 'granted' : 'denied')
    ServiceWorkerRegistration.prototype.showNotification = async (title, options) => {
      window.testNotice = { title, ...options }
    }
    PushManager.prototype.getSubscription = async () => null
    PushManager.prototype.subscribe = async (options) => {
      if (!options.userVisibleOnly || !options.applicationServerKey) throw new Error('Bad push settings')
      return { endpoint: 'https://fcm.googleapis.com/fcm/send/fixture' }
    }
  })
  await click('Set reminder')
  const reminderDialog = page.getByRole('dialog', { name: 'Set reminder' })
  await reminderDialog.getByText('DemoMed A').waitFor()
  const confirmSchedule = page.getByLabel(/I checked the prescription/)
  assert(await page.getByRole('button', { name: 'Enable reminders' }).isDisabled())
  await page.getByLabel('Reminder time 1').fill('09:00')
  await page.getByLabel('Until I stop').check()
  await confirmSchedule.check()
  await click('Add time')
  assert(!(await confirmSchedule.isChecked()))
  await page.getByLabel('Reminder time 2').fill('09:00')
  await confirmSchedule.check()
  await click('Enable reminders')
  await page.getByText('Choose different times for each reminder.').waitFor()
  await page.getByLabel('Reminder time 2').fill('19:30')
  await confirmSchedule.check()
  await page.setViewportSize({ width: 320, height: 640 })
  assert(await reminderDialog.evaluate((d) => d.scrollWidth <= d.clientWidth))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'test-results/schedule.png' })
  await click('Enable reminders')
  await page.getByText(/Notification permission is required/).waitFor()
  assert.equal(reminder, null)
  await page.evaluate(() => (window.allowed = true))
  await click('Enable reminders')
  await page.getByText(/Reminder saved for this device/).waitFor()
  assert.deepEqual(reminder.times, ['09:00', '19:30'])
  await page.screenshot({ path: 'test-results/reminder-saved.png' })
  await click('Test notification')
  await page.getByText(/Test notification requested/).waitFor()
  assert.doesNotMatch(JSON.stringify(await page.evaluate(() => window.testNotice)), /DemoMed|Mira/)
  await profile.selectOption('')
  await page.getByText('No saved medicines yet').waitFor()
  await page.getByText('Other profiles with reminders').waitFor()
  await click(member.name)
  await click('Edit reminder')
  await click('Remove time 2')
  await confirmSchedule.check()
  await click('Save changes')
  await page.getByText(/Reminder saved for this device/).waitFor()
  assert.deepEqual(reminder.times, ['09:00'])
  await click('Edit reminder')
  await click('Stop reminders')
  await click('Confirm stop')
  await page.getByText('Reminders stopped for this medicine.').waitFor()
  assert.equal(reminder, null)
  console.log(
    'Passed opt-in, duplicate times, denial, device registration, edit, profile switch and stop.',
  )
  await page.getByLabel('Search medicines').fill('Unknown')
  await page.getByText('No matching medicines').waitFor()
  await click('Clear search')
  await click('View record')
  await page.getByRole('dialog').getByText('After breakfast').waitFor()
  await click('Full screen')
  await checkFullPage()
  assert.equal(await preview.getByRole('button', { name: 'Next page' }).count(), 0)
  await click('Record details')
  await click('Close')
  await profile.selectOption('')
  await page.getByText('No saved medicines yet').waitFor()
  await click('Doctors')
  await page.getByText('No doctors yet').waitFor()
  await page.getByRole('combobox', { name: 'Records for' }).selectOption(member.id)
  const cards = page.locator('.doctor-card')
  assert.equal(await cards.count(), 1)
  assert.match(await cards.innerText(), /Dr. Maya Rao/)
  assert.match(await cards.innerText(), /User correction/)
  await click('Records')
  await page.locator('article').waitFor()
  const search = page.getByLabel('Search records')
  await search.fill('DemoMed')
  assert.equal(await page.locator('article').count(), 1)
  await search.fill('Demo marker')
  assert.equal(await page.locator('article').count(), 1)
  await search.fill('Not reviewed')
  assert.equal(await page.locator('article').count(), 0)
  await search.fill('')
  await click('Scan document')
  await optIn.check()
  await reupload()
  await page.getByText('Already in this profile').waitFor()
  assert.equal(scans, 2)
  assert.equal(uploads, beforeDuplicates)
  assert.equal(infoRequests, 0)
  await page.screenshot({ path: 'test-results/duplicate-mobile.png' })
  await click('Cancel upload')
  await click('Close')
  delete row.files[0].sha256
  await page.reload()
  await page.getByRole('combobox', { name: 'Records for' }).selectOption(member.id)
  await click('Upload')
  await reupload()
  await click('Open saved record')
  await page.getByRole('button', { name: 'Edit details' }).waitFor()
  await page.getByText('2 days', { exact: true }).waitFor()
  await page.getByText('4.2', { exact: true }).waitFor()
  await page.locator('.record-entries').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/saved-entries.png' })
  await click('Close')
  assert.equal(infoRequests, 1)
  assert.equal(uploads, beforeDuplicates)
  await click('Family profiles')
  await page.screenshot({ path: 'test-results/family-mobile.png' })
  await click('Edit profile for Mira')
  assert.equal(await page.getByRole('button', { name: 'Remove profile' }).count(), 0)
  await page.getByLabel('Member name').fill('Mira K')
  await click('Save changes')
  await page.getByRole('button', { name: /Actions for/ }).click()
  await click('Move record')
  await page.getByRole('combobox', { name: 'Move to' }).selectOption('')
  await click('Move record', page.getByRole('dialog'))
  await page.getByText('Your archive is ready').waitFor()
  assert.equal(row.member_id, null)
  assert.equal(member.name, 'Mira K')
  await click('Family profiles')
  await click('Edit profile for Mira K')
  await click('Remove profile')
  await click('Remove')
  await page.getByRole('heading', { name: 'My records', exact: true }).waitFor()
  assert.equal(member, null)
  await page.locator('article').waitFor()
  await click('Profile menu')
  await click('Sign out')
  await click('Sign out', page.getByRole('dialog'))
  await page.getByText('Sign in to HealthFile Cloud').waitFor()
  googleEnabled = true
  await page.reload()
  await page.getByText('Continue with Google').waitFor()
  await page.screenshot({ path: 'test-results/google-signin.png' })
  await click('Create a cloud account')
  await click('Continue with Google')
  await page.getByText(/Google sign-in did not finish/).waitFor()
  assert.equal(new URL(page.url()).search, '')
  assert.equal(googleExchanges, 0)
  await click('Continue with Google')
  await page.locator('article').waitFor()
  assert.equal(googleExchanges, 1)
  assert.equal(new URL(page.url()).search, '')
  await page.reload()
  await page.locator('article').waitFor()
  assert.equal(googleExchanges, 1)
  await click('Profile menu')
  await click('Sign out')
  await click('Sign out', page.getByRole('dialog'))
  await page.getByText('Continue with Google').waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed direct signup, login, confirmation fallback and cloud records simulations.')
} catch (e) {
  console.error(errors, (await page.locator('body').innerText()).slice(-500))
  throw e
} finally {
  await browser.close()
  server.close()
}
