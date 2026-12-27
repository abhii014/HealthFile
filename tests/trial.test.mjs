import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { extract } from '../src/extract.mjs'
import { samplePDF } from '../samples.mjs'
import { app } from '../server.mjs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('English headings are suggestions with evidence and correct page numbers', () => {
  const { suggestions } = extract([
    'Lakeside Medical Centre\nPrescription',
    'Dr. Alex Stone\nDate: 14 May 2026\n28 Maple Road',
  ])
  assert.deepEqual(
    suggestions.map((s) => s.value),
    ['Lakeside Medical Centre', 'Prescription', 'Dr. Alex Stone', '2026-05-14', '28 Maple Road'],
  )
  assert.equal(suggestions[3].page, 2)
  assert.equal(suggestions[3].source, 'Date: 14 May 2026')
})
test('Ambiguous or conflicting dates stay blank', () => {
  for (const s of ['03/04/2026', '30/02/2026', '2026-04-05\n2026-04-12', '04/17/2026 and 04/22/2026']) {
    const result = extract([s])
    assert(result.ambiguous)
    assert(!result.suggestions.some((item) => item.key === 'date'))
  }
  assert.deepEqual(extract(['DOB: 2024-05-01\nNext visit: 2026-02-03']).suggestions, [])
})
test('Unrecognized text and drug amounts do not create filing fields', () => {
  assert.deepEqual(extract(['', 'Fictional medication 100 mg']).suggestions, [])
})
const account = { name: 'Test', email: 'trial@example.test', password: 'fictional-only' }
async function launch(db) {
  const server = app(db).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api/'
  function client() {
    let cookie = '',
      profile = ''
    return async (path, method = 'GET', data, expected = 200) => {
      const res = await fetch(url + path, {
        method,
        headers: { cookie, 'x-profile': profile, 'x-healthfile': 'trial', 'x-day': '2026-06-18' },
        body: data instanceof FormData ? data : JSON.stringify(data),
      })
      assert.equal(res.status, expected, method + ' ' + path)
      if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
      if (res.headers.get('content-type').includes('application/json')) {
        const result = await res.json()
        if (result?.user) profile = result.user.id
        return result
      }
      return Buffer.from(await res.arrayBuffer())
    }
  }
  return { client, close: () => new Promise((done) => server.close(done)) }
}
function form(bytes) {
  const f = new FormData()
  f.append('file', new Blob([bytes], { type: 'application/pdf' }), 'fictional.pdf')
  return f
}
const file = await samplePDF({
  title: 'Fictional report',
  kind: 'Lab report',
  doctor: 'Dr. Sam',
  clinic: 'Example Clinic',
  address: '1 Lake Road',
  date: '2026-03-04',
})
test('Records and originals stay separate across two test profiles and sign-out', async (t) => {
  const s = await launch(':memory:')
  t.after(s.close)
  const first = s.client(),
    second = s.client()
  await first('register', 'POST', account)
  await second('register', 'POST', { ...account, email: 'second@example.test' })
  const path = 'records/' + randomUUID()
  const doc = await first(path, 'POST', form(file))
  assert.equal(doc.review, true)
  const updated = await first(path, 'PATCH', { date: '2026-03-04', review: false, doctor: 'Dr. Sam' })
  assert.equal(updated.added, '2026-06-18')
  assert.equal(updated.date, '2026-03-04')
  const photo = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')
  const attach = new FormData()
  attach.set('append', '1')
  attach.set('member_id', '')
  attach.append('file', new Blob([photo], { type: 'image/png' }), 'medicine.png')
  await second(path, 'POST', attach, 404)
  const appended = await first(path, 'POST', attach)
  assert.equal(appended.files.length, 2)
  assert.equal(appended.doctor, 'Dr. Sam')
  assert.deepEqual(await first(path + '/1'), photo)
  await first(path, 'POST', attach, 400)
  const layout = { files: appended.files, member_id: appended.member_id }
  await second(path + '/photos/1', 'DELETE', layout, 404)
  await first(path + '/1', 'DELETE', layout, 405)
  await first(path + '/photos/0', 'DELETE', layout, 400)
  const kept = await first(path + '/photos/1', 'DELETE', layout)
  assert.equal(kept.files.length, 1)
  assert.equal(kept.doctor, 'Dr. Sam')
  await first(path + '/photos/1', 'DELETE', layout, 409)
  assert.deepEqual(await first(path + '/0'), file)
  assert.deepEqual((await second('me')).records, [])
  await second(path + '/0', 'GET', undefined, 404)
  await second(path, 'PATCH', { title: 'Change' }, 404)
  await second(path, 'DELETE', undefined, 404)
  await first('logout', 'POST')
  assert.equal(await first('me'), null)
  await first(path + '/0', 'GET', undefined, 401)
  await first('login', 'POST', account)
  await first(path, 'DELETE')
  await first(path + '/0', 'GET', undefined, 404)
  assert.deepEqual((await first('me')).records, [])
  const [item] = await first('bin')
  const restore = 'bin/' + doc.id
  assert.deepEqual(await second('bin'), [])
  await second(restore, 'POST', item, 404)
  await second(restore, 'DELETE', item, 404)
  assert.deepEqual(await first(restore, 'POST', item), kept)
  assert.deepEqual(await first(path + '/0'), file)
  await first(restore, 'DELETE', item, 404)
  await first(path, 'DELETE')
  await first(restore, 'DELETE', (await first('bin'))[0])
  assert.deepEqual(await first('bin'), [])
  await first(restore, 'POST', item, 404)
})
test('Private cards stay in the right profile and reject stale edits and deletes', async (t) => {
  const s = await launch(':memory:')
  t.after(s.close)
  const a = s.client(),
    b = s.client()
  await a('register', 'POST', account)
  await b('register', 'POST', { ...account, email: 'different@example.test' })
  const member = await a('members', 'POST', { name: 'Sam' })
  const route = 'emergency/' + member.id
  assert.equal(await a('emergency'), null)
  await a('emergency', 'POST', { phone: '1234' }, 400)
  const mine = await a('emergency', 'POST', { blood: 'AB+' })
  await a('emergency', 'POST', { blood: 'O-' }, 409)
  assert.equal(await b('emergency'), null)
  assert.equal(await a(route), null)
  const child = await a(route, 'POST', { allergies: 'Test' })
  await b(route, 'GET', undefined, 404)
  await b(route, 'POST', { display_name: 'Other' }, 404)
  await b(route, 'DELETE', child, 404)
  await a('members/' + member.id, 'DELETE', undefined, 409)
  const next = await a(route, 'PATCH', { ...child, medicines: 'Example' })
  await a(route, 'PATCH', child, 409)
  await a(route, 'DELETE', child, 409)
  assert.equal((await a(route)).medicines, 'Example')
  await a(route, 'DELETE', next)
  await a('members/' + member.id, 'DELETE')
  assert.deepEqual(await a('emergency'), mine)
})
test('Family profiles stay with their account and moving a record preserves its original', async (t) => {
  const s = await launch(':memory:')
  t.after(s.close)
  const a = s.client(),
    b = s.client()
  await a('register', 'POST', account)
  await b('register', 'POST', { ...account, email: 'other@example.test' })
  const member = await a('members', 'POST', { name: ' Mira ', relationship: 'Sister' })
  const route = 'members/' + member.id
  await a('members', 'POST', { name: 'mira' }, 409)
  await a('members', 'POST', { name: '   ' }, 400)
  assert.deepEqual((await b('me')).members, [])
  await b(route, 'PATCH', { name: 'Another' }, 404)
  await b(route, 'DELETE', undefined, 404)
  const upload = form(file)
  upload.append('member_id', member.id)
  const path = 'records/' + randomUUID()
  await b(path, 'POST', upload, 404)
  assert.equal((await a(path, 'POST', upload)).member_id, member.id)
  await a(route, 'DELETE', undefined, 409)
  await a(route, 'PATCH', { name: 'Mira K', relationship: 'Sibling' })
  await a('logout', 'POST')
  const lib = await a('login', 'POST', account)
  assert.equal(lib.members[0].name, 'Mira K')
  assert.equal(lib.records[0].member_id, member.id)
  await a(path, 'DELETE')
  const [deleted] = await a('bin')
  assert.equal(deleted.member_id, member.id)
  await a(route, 'DELETE', undefined, 409)
  assert.equal((await a('bin/' + deleted.id, 'POST', deleted)).member_id, member.id)
  assert.deepEqual(await a(path + '/0'), file)
  const other = await b('members', 'POST', { name: 'Mira K' })
  await a(path, 'PATCH', { member_id: other.id }, 404)
  assert.equal((await a(path, 'PATCH', { member_id: null })).member_id, null)
  await a(route, 'DELETE')
  assert.deepEqual(await a(path + '/0'), file)
  assert.equal((await a('me')).members.length, 0)
  await b('records/' + randomUUID(), 'POST', upload, 404)
})
test('Upload errors leave the library unchanged and a repeated save creates one record', async (t) => {
  const s = await launch(':memory:')
  t.after(s.close)
  const a = s.client()
  await a('register', 'POST', account)
  const path = 'records/' + randomUUID()
  await a(path, 'POST', form('Invalid document'), 400)
  assert.equal((await a('me')).records.length, 0)
  await a(path, 'POST', form(file))
  await a(path, 'POST', form(file))
  assert.equal((await a('me')).records.length, 1)
})
test('Local database preserves records across restarts and supports removing an account', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'hf-test-'))
  const db = join(dir, 'test.sqlite')
  let s = await launch(db)
  t.after(async () => {
    await s.close()
    await rm(dir, { force: true, recursive: true })
  })
  const a = s.client()
  await a('register', 'POST', account)
  const path = 'records/' + randomUUID()
  await a(path, 'POST', form(file))
  await s.close()
  s = await launch(db)
  const b = s.client()
  assert.equal((await b('login', 'POST', account)).records.length, 1)
  assert.deepEqual(await b(path + '/0'), file)
  await b('account', 'DELETE')
  await b('login', 'POST', account, 400)
})
