// iPhone-sized WebKit with a simulated OAuth provider. No real login or email.
// Run after the web build and Playwright's WebKit install. This is not a physical iOS device.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { webkit, devices } from 'playwright'
import { app } from '../server.mjs'

const cloud = { url: 'https://healthfile.example.test', key: 'sb_publishable_test' }
const browser = await webkit.launch()
const server = app(':memory:', cloud).listen(0, '127.0.0.1')
await once(server, 'listening')
const site = 'http://127.0.0.1:' + server.address().port
const provider = 'https://accounts.example.test'
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'test@example.test',
  user_metadata: { full_name: 'Demo Tester' },
}
let failNextAttempt = true
const errors = []
let exchanges = 0
async function openPhone(device, userAgent = devices[device].userAgent) {
  const page = await browser.newPage({ ...devices[device], userAgent })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (route) => {
    const req = route.request()
    const { origin, pathname, searchParams } = new URL(req.url())
    const send = (json) => route.fulfill({ json, headers: { 'access-control-allow-origin': site } })
    // WebKit does not support fulfilling a routed request with a 302 in Playwright.
    const redirect = (location) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<script>location.replace(' + JSON.stringify(location) + ')</script>',
      })
    if (
      origin === site &&
      req.method() === 'GET' &&
      (!pathname.startsWith('/api/') || pathname === '/api/health')
    )
      return route.continue()
    if (origin === provider && pathname === '/choose' && failNextAttempt) {
      failNextAttempt = false
      return route.fulfill({
        status: 500,
        contentType: 'text/html',
        body: '<h1>Provider error 500</h1>',
      })
    }
    if (origin === provider && pathname === '/choose')
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<meta name="viewport" content="width=device-width,initial-scale=1"><style>a{display:block;padding:28px}</style><a href="' +
          cloud.url +
          '/auth/v1/callback">Accept</a> <a href="' +
          site +
          '/?error=access_denied">Cancel</a>',
      })
    if (origin === cloud.url) {
      if (pathname === '/auth/v1/settings') return send({ external: { email: true, google: true } })
      if (pathname === '/auth/v1/authorize') {
        assert.equal(searchParams.get('provider'), 'google')
        assert.equal(searchParams.get('redirect_to'), site + '/')
        assert.ok(searchParams.get('code_challenge'))
        return redirect(provider + '/choose')
      }
      if (pathname === '/auth/v1/callback') return redirect(site + '/?code=fictional-code')
      if (pathname === '/auth/v1/token' && searchParams.get('grant_type') === 'pkce') {
        exchanges++
        assert.equal(req.postDataJSON().auth_code, 'fictional-code')
        assert.ok(req.postDataJSON().code_verifier)
        return send({
          user,
          expires_in: 3600,
          access_token: 'fake-only',
          refresh_token: 'test-only',
          token_type: 'bearer',
        })
      }
      if (pathname === '/auth/v1/user') return send(user)
      if (pathname === '/auth/v1/logout') return send({})
      if (['/rest/v1/healthfile_records', '/rest/v1/healthfile_members'].includes(pathname))
        return send([])
    }
    errors.push(pathname)
    return route.abort()
  })
  return page
}
const start = async (page) => {
  await page.getByRole('button', { name: 'Continue with Google' }).tap()
  await page.getByText('Accept').waitFor()
}
const home = (page) => page.getByRole('button', { name: 'Profile menu' }).waitFor()
async function checkHandoff(device, ua, expected) {
  const page = await openPhone(device, ua)
  await page.addInitScript(() => {
    // Inspect the external link without launching a native app on the test machine.
    document.addEventListener('click', (e) => {
      const link = e.target.closest('a')
      if (link) {
        e.preventDefault()
        window.testLink = link.href
      }
    })
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(value) {
          if (window.denyCopy) throw new Error('Clipboard blocked')
          window.testCopy = value
        },
      },
    })
  })
  await page.goto(site + '/?from=whatsapp&private=ignored#ignored')
  await page.getByRole('button', { name: 'Continue with Google' }).waitFor()
  const link = page.getByRole('link', { name: 'Open in Safari' })
  assert.equal(await link.count(), expected ? 1 : 0)
  if (expected) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    if (ua.includes('CriOS')) await page.screenshot({ path: 'test-results/safari-choice.png' })
    await link.tap()
    await page.getByText(/If Safari didn’t open/).waitFor()
    assert.equal(
      await page.evaluate(() => window.testLink),
      'x-safari-https://gethealthfile.vercel.app/',
    )
    const copy = page.getByRole('button', { name: 'Copy link' })
    await copy.tap()
    await page.getByText(/Link copied/).waitFor()
    assert.equal(await page.evaluate(() => window.testCopy), 'https://gethealthfile.vercel.app/')
    await page.evaluate(() => {
      window.denyCopy = true
    })
    await copy.tap()
    await page.getByText('https://gethealthfile.vercel.app/', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.equal(exchanges, 0)
  }
  await page.context().close()
}
try {
  const ios = devices['iPhone 13'].userAgent
  await checkHandoff('iPhone 13', ios.replace(/Version\/[^ ]+/, 'CriOS/150.0.0.0'), true)
  await checkHandoff('iPhone SE', ios + ' WhatsApp/2.0', true)
  await checkHandoff('iPhone 13', ios, false)
  await checkHandoff('Pixel 5', devices['Pixel 5'].userAgent, false)
  console.log('Safari handoff, clean link, clipboard fallback and unaffected Safari/Android passed')
  const page = await openPhone('iPhone 13')
  const other = await openPhone('iPhone SE')
  await page.goto(site)
  await page.getByRole('button', { name: 'Continue with Google' }).tap()
  await page.getByText('Provider error 500').waitFor()
  assert.equal(new URL(page.url()).origin, provider)
  assert.equal(exchanges, 0)
  await page.goBack()
  await page.getByRole('button', { name: 'Continue with Google' }).waitFor()
  console.log('Provider 500 returns to sign-in via Back without exchanging any code')
  await start(page)
  await page.getByText('Cancel').tap()
  await page.getByText(/Google sign-in did not finish/).waitFor()
  assert.equal(page.url(), site + '/')
  assert.equal(exchanges, 0)
  console.log('Cancel cleans URL without creating a session')
  await start(page)
  await other.goto(cloud.url + '/auth/v1/callback')
  const message = other.getByRole('alert')
  await message.waitFor()
  assert.match(await message.innerText(), /sign in again/i)
  console.log('Different browser cannot complete the original sign-in')
  assert.equal(other.url(), site + '/')
  assert.equal(exchanges, 0)
  await page.getByText('Accept').tap()
  await home(page)
  assert.equal(page.url(), site + '/')
  await page.reload()
  await home(page)
  assert.equal(exchanges, 1)
  console.log('Same browser login and reload passed')
  await page.getByRole('button', { name: 'Profile menu' }).tap()
  await page.getByRole('button', { name: 'Sign out' }).tap()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).tap()
  await page.getByRole('button', { name: 'Continue with Google' }).waitFor()
  await start(other)
  await other.getByText('Accept').tap()
  await home(other)
  assert.equal(exchanges, 2)
  assert.deepEqual(errors, [])
  console.log('Sign-out and fresh restart on other phone passed')
} finally {
  if (errors.length) console.error('Browser errors:', errors)
  await browser.close()
  server.close()
}
