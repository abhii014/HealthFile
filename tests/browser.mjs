import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { app } from '../server.mjs'
import { mkdir } from 'node:fs/promises'
import { once } from 'node:events'
const server = app(':memory:').listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  headless: true,
})
const page = await browser.newPage({ viewport: { width: 1366, height: 930 }, acceptDownloads: true })
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e)
})
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 260))
})
page.on('request', (r) => {
  if (/^https?:/.test(r.url()) && !r.url().startsWith(url + '/')) errors.push(r.url())
})
page.setDefaultTimeout(10000)
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
const click = (name, scope) => button(name, scope).click()
const field = (name) => page.getByLabel(name, { exact: true })
const dialog = page.getByRole('dialog')
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'test-results/' + name + '.png' })
}
const search = async (s) => field('Search records').fill(s)
const profile = async (option) => {
  await click('Profile menu')
  await click(option)
}
const logout = async () => {
  await profile('Sign out')
  await click('Sign out', dialog)
  await button('Explore sample records').waitFor()
}
try {
  await mkdir('test-results', { recursive: true })
  await page.goto(url)
  await button('General consultation').waitFor()
  await shot('desktop')
  await click('Doctors')
  const cards = page.locator('.doctor-card')
  assert.equal(await cards.count(), 7)
  await shot('doctors')
  for (const width of [320, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 844 })
    assert(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      'Doctor overflow at ' + width,
    )
    if (width === 390) await shot('doctors-mobile')
  }
  await field('Sort doctors').selectOption('recent')
  assert.match(await cards.first().innerText(), /Maya Patel/)
  await field('Search doctors').fill('no match')
  await click('Clear search')
  await field('Search doctors').fill('18 Willow Street')
  assert.equal(await cards.count(), 1)
  await cards.click()
  assert.equal(await page.locator('.doctor-history button').count(), 2)
  await page.getByRole('button', { name: /General consultation/ }).click()
  await page.locator('canvas').waitFor()
  await click('Close')
  await click('All doctors')
  assert.equal(await field('Search doctors').inputValue(), '18 Willow Street')
  await click('My records')
  for (const width of [320, 360, 430, 768, 1024]) {
    await page.setViewportSize({ width, height: 840 })
    assert(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      'Horizontal overflow at ' + width,
    )
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('mobile')
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await click('Family profiles')
  await click('Add family member')
  await field('Member name').fill('Mira')
  await field('Relationship (optional)').fill('Child')
  await click('Create profile')
  await page.getByText('Your archive is ready').waitFor()
  const memberSelect = page.getByRole('combobox', { name: 'Records for' })
  const memberId = await memberSelect.inputValue()
  assert(memberId)
  await memberSelect.selectOption('')
  await click('Actions for General consultation')
  await click('Move record')
  await page.getByRole('combobox', { name: 'Move to' }).selectOption(memberId)
  await click('Move record', dialog)
  await button('General consultation').waitFor({ state: 'hidden' })
  await search('Garden')
  await memberSelect.selectOption(memberId)
  await button('General consultation').waitFor()
  assert.equal(await field('Search records').inputValue(), '')
  assert.equal(await page.locator('article').count(), 1)
  await shot('family-archive')
  await click('Doctors')
  assert.equal(await cards.count(), 1)
  assert.match(await cards.innerText(), /1 record/)
  await cards.click()
  await memberSelect.selectOption('')
  assert.equal(await cards.count(), 7)
  await memberSelect.selectOption(memberId)
  await click('Records')
  await click('Actions for General consultation')
  await click('Move record')
  await page.getByRole('combobox', { name: 'Move to' }).selectOption('')
  await click('Move record', dialog)
  await page.getByText('Your archive is ready').waitFor()
  await memberSelect.selectOption('')
  await button('General consultation').waitFor()
  await click('Complete blood count')
  await page.locator('canvas').waitFor()
  await shot('mobile-detail')
  await click('Next page')
  await page.getByText('2 / 2').waitFor()
  await click('Zoom in')
  await click('Download original')
  const [download] = await Promise.all([page.waitForEvent('download'), click('Download')])
  const sample = await download.path()
  await click('Close')
  await click('Doctors')
  await field('Search doctors').fill('Willow Family')
  await cards.click()
  await shot('doctor-details')
  await click('Add record')
  await page.locator('input[multiple]').setInputFiles({
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: await (await import('node:fs/promises')).readFile(sample),
  })
  await page.getByText('Already in this profile').waitFor()
  await click('Continue anyway')
  assert.equal(await field('Doctor').inputValue(), 'Dr. Maya Patel')
  assert.equal(await field('Clinic or lab').inputValue(), 'Willow Family Clinic')
  assert.equal(await field('Address').inputValue(), '18 Willow Street, Brookfield')
  await field('Record title').fill('Directory test')
  await click('Save details')
  await button('Edit details').waitFor()
  await click('Close')
  assert.equal(await page.locator('.doctor-history button').count(), 3)
  await page.getByRole('button', { name: /Directory test/ }).click()
  await click('Delete record')
  await click('Delete permanently')
  await page.locator('.doctor-history button').nth(2).waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.doctor-history button').count(), 2)
  await click('My records')
  await search('Willow Family')
  assert.equal(await page.locator('article').count(), 2)
  await search('')
  await click('Grid view')
  await click('Filters')
  await dialog.getByRole('combobox', { name: 'Record type' }).selectOption('Lab report')
  await click('Apply filters')
  assert.equal(await page.locator('article').count(), 6)
  await click('My records')
  await click('List view')
  await click('Star record', page.locator('article').first())
  await click('Starred')
  await button('General consultation').waitFor()
  await click('My records')
  await click('Show more records')
  assert.equal(await page.locator('article').count(), 20)
  await click('Actions for General consultation')
  await click('Edit details')
  await field('Record title').fill('Updated consultation')
  await field('Document date').fill('2024-01-16')
  await click('Save details')
  await click('Close')
  await click('Filters')
  await field('From').fill('2024-01-01')
  await field('To').fill('2024-01-31')
  await click('Apply filters')
  await button('Updated consultation').waitFor()
  assert.equal(await page.locator('article').count(), 1)
  await click('My records')
  console.log('Passed demo, multi-page PDF, download, search, filters, grid and star')
  await page.setViewportSize({ width: 1300, height: 850 })
  await click('Scan document')
  await click('Try a sample scan')
  await button('Accept Doctor').waitFor({ timeout: 30000 })
  await shot('sample')
  await click('Accept Doctor')
  await click('Accept Clinic or lab')
  await click('Accept Document date')
  assert.equal(await field('Doctor').inputValue(), 'Dr. Julia Smith')
  assert.equal(await field('Clinic or lab').inputValue(), 'Garden Family Clinic')
  await click('Save details')
  await click('Close')
  await search('Garden Family')
  assert.equal(await page.locator('article').count(), 1)
  await search('')
  console.log('Passed built-in sample scan and search')
  await profile('Create account')
  const fill = async (email) => {
    await field('Email').fill(email)
    await field('Password').fill('only-local-samples-123')
  }
  await field('Display name').fill('Taylor')
  await fill('taylor@example.test')
  await click('Create account', dialog)
  await page.getByText('Your archive is ready').waitFor()
  await click('Add record')
  await page.locator('input[multiple]').setInputFiles({
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: await (await import('node:fs/promises')).readFile(sample),
  })
  await click('Save now')
  await click('Review details')
  await click('Read text')
  await button('Accept Doctor').waitFor()
  await shot('ocr')
  await click('Accept Doctor')
  await click('Accept Clinic or lab')
  await click('Accept Type')
  await field('Record title').fill('Test report')
  await click('Save details')
  await dialog.getByText('Dr. Daniel Chen', { exact: true }).waitFor()
  await click('Close')
  await page.reload()
  await button('Test report').waitFor()
  await click('Add record')
  await page.locator('input[multiple]').setInputFiles({
    name: 'renamed.pdf',
    mimeType: 'application/pdf',
    buffer: await (await import('node:fs/promises')).readFile(sample),
  })
  await click('Open saved record')
  await dialog.getByText('Test report', { exact: true }).waitFor()
  await click('Close')
  assert.equal(await page.locator('article').count(), 1)
  console.log('Passed account, save now, PDF recognition and reload')
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1050
    c.height = 560
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.fillStyle = 'black'
    ctx.font = '42px Arial'
    ;[
      'Garden Family Clinic',
      'Dr. Julia Smith',
      'Date: 2026-05-14',
      'Prescription',
      'Fictional sample only',
    ].forEach((s, i) => ctx.fillText(s, 60, 80 + i * 86))
    return c.toDataURL()
  })
  const pic = {
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data.split(',')[1], 'base64'),
  }
  await click('Scan document')
  await page.locator('input[capture]').setInputFiles(pic)
  await click('Read text')
  await button('Accept Doctor').waitFor({ timeout: 40000 })
  await click('Accept Doctor')
  assert.match(await field('Doctor').inputValue(), /Julia Smith/)
  await click('Accept Document date')
  assert.equal(await field('Document date').inputValue(), '2026-05-14')
  await click('Save details')
  await page.getByText('Dr. Julia Smith', { exact: true }).last().waitFor()
  await click('Delete record')
  await click('Delete permanently')
  await dialog.waitFor({ state: 'hidden' })
  await click('Add record')
  await page.locator('input[multiple]').setInputFiles([pic, { ...pic, name: 'second.png' }])
  await click('Remove repeated photos')
  await page.getByText('1 / 1').waitFor()
  await page.locator('input[multiple]').setInputFiles(pic)
  await click('Continue anyway')
  await click('Previous page')
  await page.locator('canvas').waitFor()
  await page.getByTitle('Rotate').click()
  await page.locator('canvas').waitFor()
  await page.getByTitle('Move later').click()
  await page.getByText('2 / 2').waitFor()
  await page.route('**/api/records/*', (route) => route.abort(), { times: 1 })
  await click('Save now')
  await page.getByRole('alert').waitFor()
  await click('Save now')
  await click('Close')
  await page.getByRole('button', { name: /Needs details/ }).click()
  await click('Untitled record')
  await page.getByText('1 / 2').waitFor()
  await click('Delete record')
  await click('Delete permanently')
  await dialog.waitFor({ state: 'hidden' })
  console.log('Passed multiple photos, rotation, page order, interrupted save and retry')
  console.log('Passed camera input simulation, local Tesseract OCR, review and delete')
  await logout()
  await click('Create a local account')
  await field('Display name').fill('Other')
  await fill('other@example.test')
  await click('Create account')
  await page.getByText('Your archive is ready').waitFor()
  await profile('Profile settings')
  await click('Delete profile')
  await click('Delete permanently')
  await button('Explore sample records').waitFor()
  await fill('taylor@example.test')
  await click('Sign in')
  await button('Test report').waitFor()
  assert.equal(await page.locator('article').count(), 1)
  assert.deepEqual(errors, [])
  console.log(
    'Passed profile separation, sign-out, deletion and returning sign-in. No external network requests.',
  )
} catch (err) {
  await shot('failure')
  console.error((await page.locator('body').innerText()).slice(-900))
  throw err
} finally {
  await browser.close()
  server.close()
}
