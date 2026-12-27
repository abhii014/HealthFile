import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { samples, kinds } from './samples.mjs'
import { cloudConfig } from './supabase-config.mjs'
import { cleanEntries } from './src/entries.ts'
import { cardFields } from './src/emergency.ts'

const hashPassword = promisify(scrypt)
const root = fileURLToPath(new URL('.', import.meta.url))
const dist = resolve(root, 'dist')
const data = resolve(root, '.healthfile')
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.gz': 'application/gzip',
  '.wasm': 'application/wasm',
}
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status })
}
const digest = (s) => createHash('sha256').update(s).digest('hex')
const text = (v, n = 160) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const validDate = (s) =>
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s)
function clean(raw) {
  const d = { entries: cleanEntries(raw?.entries) }
  for (const key of ['title', 'doctor', 'address', 'clinic', 'tags', 'date']) d[key] = text(raw?.[key])
  if (d.date && !validDate(d.date)) fail('Choose a valid document date.')
  if (raw?.kind && !kinds.includes(raw.kind)) fail('Choose a supported document type.')
  return { ...d, kind: raw?.kind || '', starred: raw?.starred === true, review: raw?.review !== false }
}
async function body(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) fail('Choose files under 15 MB in total.', 413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
async function json(req) {
  try {
    return JSON.parse((await body(req, 98304)).toString()) ?? {}
  } catch {
    fail('Invalid request.')
  }
}
function detect(buf) {
  if (buf.subarray(0, 5).toString() === '%PDF-') return 'application/pdf'
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (buf.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP')
    return 'image/webp'
  fail('Choose a PDF, JPEG, PNG or WebP file.')
}
const parseRecord = (row) => ({
  id: row.id,
  member_id: row.member_id,
  added: row.added,
  created: row.created,
  files: JSON.parse(row.files),
  entries: [],
  ...JSON.parse(row.details),
})
export function app(database, cloud = null) {
  if (cloud) database = ':memory:'
  if (!database) mkdirSync(data, { recursive: true })
  const db = new DatabaseSync(database || resolve(data, 'trial.sqlite'))
  db.exec(
    'PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;' +
      'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,email TEXT UNIQUE,salt TEXT,password BLOB);' +
      'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT REFERENCES users ON DELETE CASCADE,expires INTEGER);' +
      'CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,owner TEXT REFERENCES users ON DELETE CASCADE,added TEXT,created INTEGER,details TEXT,files TEXT);' +
      'CREATE TABLE IF NOT EXISTS originals(record TEXT REFERENCES records ON DELETE CASCADE,idx INTEGER,content BLOB,PRIMARY KEY(record,idx));',
  )
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  db.exec(`CREATE TABLE IF NOT EXISTS members(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE, relationship TEXT NOT NULL, UNIQUE(owner,name)
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS emergency_cards(
    owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
    member TEXT REFERENCES members(id), updated_at TEXT NOT NULL, details TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS emergency_profile ON emergency_cards(owner,ifnull(member,''));`)
  if (!get("SELECT 1 FROM pragma_table_info('records') WHERE name='member_id'"))
    db.exec('ALTER TABLE records ADD COLUMN member_id TEXT REFERENCES members(id)')
  db.exec('CREATE INDEX IF NOT EXISTS records_member ON records(owner,member_id)')
  if (!get("SELECT 1 FROM pragma_table_info('records') WHERE name='trashed_at'"))
    db.exec('ALTER TABLE records ADD COLUMN trashed_at TEXT')
  const clearBin = () =>
    run('DELETE FROM records WHERE trashed_at<=?', new Date(Date.now() - 30 * 86400000).toISOString())
  function clearExpired() {
    clearBin()
    run('DELETE FROM sessions WHERE expires<=?', Date.now())
    run(
      'DELETE FROM users WHERE email IS NULL AND NOT EXISTS (SELECT 1 FROM sessions WHERE owner=users.id)',
    )
  }
  clearExpired()
  function transaction(work) {
    db.exec('BEGIN')
    try {
      work()
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function insert(id, owner, added, d, files, memberId = null) {
    run(
      'INSERT INTO records(id,owner,added,created,details,files,member_id) VALUES(?,?,?,?,?,?,?)',
      id,
      owner,
      added,
      Date.now(),
      JSON.stringify(d),
      JSON.stringify(files.map(({ mime, angle, bytes }) => ({ mime, angle, sha256: digest(bytes) }))),
      memberId,
    )
    files.forEach((file, i) => run('INSERT INTO originals VALUES(?,?,?)', id, i, file.bytes))
  }
  const record = (id, user) =>
    parseRecord(
      get('SELECT * FROM records WHERE id=? AND owner=? AND trashed_at IS NULL', id, user) ||
        fail('Record unavailable.', 404),
    )
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: " +
        (cloud?.url || '') +
        "; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    const send = (obj, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(obj))
    }
    try {
      const port = server.address().port
      const host = req.headers.host
      if (!['127.0.0.1:' + port, 'localhost:' + port].includes(host))
        fail('Use the local HealthFile address.', 403)
      if (req.headers.origin && req.headers.origin !== 'http://' + host)
        fail('Open HealthFile directly.', 403)
      const path = new URL(req.url, 'http://' + host).pathname
      const method = req.method
      if (!path.startsWith('/api/')) {
        const file = path === '/' ? '/index.html' : path
        if (
          method !== 'GET' ||
          !/^\/[a-zA-Z0-9._/-]+$/.test(file) ||
          file.includes('..') ||
          !types[extname(file)]
        )
          fail('Not found', 404)
        const full = resolve(dist, '.' + file)
        if (!existsSync(full)) fail('Not found', 404)
        res.setHeader('Content-Type', types[extname(file)])
        return res.end(readFileSync(full))
      }
      if (req.headers['x-healthfile'] !== 'trial') fail('Use the HealthFile app.', 403)
      if (path === '/api/health' && method === 'GET')
        return send({ app: 'HealthFile', trial: true, supabase: cloud })
      if (cloud) fail('Local storage is disabled in the cloud trial.', 404)
      const cookie = req.headers.cookie?.match(/(?:^|; *)hf=([a-f0-9]{64})/)?.[1] || ''
      const token = digest(cookie)
      const user = get(
        'SELECT users.id,name,email FROM sessions JOIN users ON users.id=sessions.owner WHERE token=? AND expires>?',
        token,
        Date.now(),
      )
      const today = validDate(req.headers['x-day'])
        ? req.headers['x-day']
        : new Date().toISOString().slice(0, 10)
      function state(u) {
        return {
          user: u,
          members: db
            .prepare('SELECT id,name,relationship FROM members WHERE owner=? ORDER BY name')
            .all(u.id),
          records: db
            .prepare('SELECT * FROM records WHERE owner=? AND trashed_at IS NULL ORDER BY created DESC')
            .all(u.id)
            .map(parseRecord),
        }
      }
      function login(u) {
        const key = randomBytes(32).toString('hex')
        run('DELETE FROM sessions WHERE token=?', token)
        run('INSERT INTO sessions VALUES(?,?,?)', digest(key), u.id, Date.now() + 86400000 * 7)
        clearExpired()
        res.setHeader(
          'Set-Cookie',
          'hf=' + key + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=604800',
        )
        send(state(u))
      }
      if (path === '/api/me' && method === 'GET') return send(user ? state(user) : null)
      if (path === '/api/demo' && method === 'POST') {
        if (user) return send(state(user))
        const id = randomUUID(),
          name = 'Alex Morgan'
        const examples = await samples(today)
        transaction(() => {
          run('INSERT INTO users(id,name) VALUES(?,?)', id, name)
          for (const { d, file, added } of examples)
            insert(randomUUID(), id, added, d, [{ bytes: file, mime: 'application/pdf', angle: 0 }])
        })
        return login({ id, name, email: null })
      }
      if (['/api/register', '/api/login'].includes(path) && method === 'POST') {
        const raw = await json(req),
          email = text(raw.email).toLowerCase(),
          name = text(raw.name, 50)
        if (
          !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
          typeof raw.password !== 'string' ||
          raw.password.length < 10 ||
          raw.password.length > 150
        )
          fail('Enter a valid email and a password with 10–150 characters.')
        if (path === '/api/register') {
          if (!name) fail('Enter a display name.')
          const id = randomUUID(),
            salt = randomBytes(16).toString('hex')
          const hash = await hashPassword(raw.password, salt, 64)
          if (get('SELECT id FROM users WHERE email=?', email))
            fail('That email is already registered. Try signing in.')
          run('INSERT INTO users VALUES(?,?,?,?,?)', id, name, email, salt, hash)
          return login({ id, name, email })
        }
        const u = get('SELECT * FROM users WHERE email=?', email)
        const hash = await hashPassword(raw.password, u?.salt || 'unknown', 64)
        if (!u || !timingSafeEqual(hash, u.password)) fail('Email or password did not match.')
        return login({ id: u.id, name: u.name, email: u.email })
      }
      if (!user || user.id !== req.headers['x-profile'])
        fail('Your profile changed. Please sign in again.', 401)
      const uid = user.id
      const emergency = path.match(/^\/api\/emergency(?:\/([a-f0-9-]{36}))?$/)
      if (emergency) {
        const input = method === 'GET' ? {} : await json(req)
        const person = memberId(emergency[1] || null)
        const current = get(
          'SELECT updated_at,details FROM emergency_cards WHERE owner=? AND member IS ?',
          uid,
          person,
        )
        if (method === 'GET')
          return send(
            current ? { ...JSON.parse(current.details), updated_at: current.updated_at } : null,
          )
        if (method === 'POST' ? current : !current || current.updated_at !== input.updated_at)
          fail('Card changed. Reopen the emergency card and retry.', 409)
        if (method === 'DELETE') {
          run('DELETE FROM emergency_cards WHERE owner=? AND member IS ?', uid, person)
          return send(null)
        }
        if (!['POST', 'PATCH'].includes(method)) fail('Unsupported card action.', 405)
        let fields
        try {
          fields = cardFields(input)
        } catch (e) {
          fail(e.message)
        }
        const updated_at = new Date(
          Math.max(Date.now(), current ? Date.parse(current.updated_at) + 1 : 0),
        ).toISOString()
        if (current)
          run(
            'UPDATE emergency_cards SET details=?,updated_at=? WHERE owner=? AND member IS ?',
            JSON.stringify(fields),
            updated_at,
            uid,
            person,
          )
        else
          run(
            'INSERT INTO emergency_cards(owner,member,updated_at,details) VALUES(?,?,?,?)',
            uid,
            person,
            updated_at,
            JSON.stringify(fields),
          )
        return send({ ...fields, updated_at })
      }
      if (path === '/api/bin' && method === 'GET') {
        clearBin()
        return send(
          db
            .prepare(
              'SELECT id, member_id, trashed_at, details FROM records WHERE owner=? AND trashed_at IS NOT NULL ORDER BY trashed_at DESC',
            )
            .all(uid)
            .map(({ details, ...info }) => {
              const { title, doctor, clinic, kind } = JSON.parse(details)
              return { ...info, title, doctor, clinic, kind }
            }),
        )
      }
      const bin = path.match(/^\/api\/bin\/([a-f0-9-]{36})$/)
      if (bin && (method === 'POST' || method === 'DELETE')) {
        const { trashed_at } = await json(req)
        clearBin()
        if (
          !trashed_at ||
          !get('SELECT id FROM records WHERE owner=? AND id=? AND trashed_at=?', uid, bin[1], trashed_at)
        )
          fail('Record unavailable. Reopen the Recycle Bin.', 404)
        if (method === 'DELETE') {
          run('DELETE FROM records WHERE owner=? AND id=?', uid, bin[1])
          return send(null)
        }
        run('UPDATE records SET trashed_at=NULL WHERE owner=? AND id=?', uid, bin[1])
        return send(record(bin[1], uid))
      }
      function memberId(value) {
        if (value === null || value === '') return null
        if (
          typeof value !== 'string' ||
          !get('SELECT 1 FROM members WHERE owner=? AND id=?', uid, value)
        )
          fail('Family profile unavailable. Refresh your library.', 404)
        return value
      }
      if (
        (path === '/api/logout' && method === 'POST') ||
        (path === '/api/account' && method === 'DELETE')
      ) {
        if (!user.email || method === 'DELETE') run('DELETE FROM users WHERE id=?', uid)
        else run('DELETE FROM sessions WHERE token=?', token)
        res.setHeader('Set-Cookie', 'hf=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0')
        return send(null)
      }
      if (path === '/api/account' && method === 'PATCH') {
        const name = text((await json(req)).name, 50)
        if (!name) fail('Enter a display name.')
        run('UPDATE users SET name=? WHERE id=?', name, uid)
        return send({ ...user, name })
      }
      const member = path.match(/^\/api\/members(?:\/([a-f0-9-]{36}))?$/)
      if (member) {
        if (method === 'DELETE' && member[1]) {
          const id = memberId(member[1])
          if (get('SELECT 1 FROM records WHERE owner=? AND member_id=?', uid, id))
            fail('Move all records out of this profile and check its Recycle Bin first.', 409)
          if (get('SELECT 1 FROM emergency_cards WHERE owner=? AND member=?', uid, id))
            fail('Remove this profile’s Emergency Health Card first.', 409)
          run('DELETE FROM members WHERE owner=? AND id=?', uid, id)
          return send({ id })
        }
        if (method !== (member[1] ? 'PATCH' : 'POST')) fail('Unsupported profile action.', 405)
        const data = await json(req)
        const id = member[1] ? memberId(member[1]) : randomUUID()
        const name = text(data.name, 50)
        const relationship = text(data.relationship, 40)
        if (!name) fail('Enter a name.')
        if (get('SELECT 1 FROM members WHERE owner=? AND name=? AND id<>?', uid, name, id))
          fail('Use a different name for each family profile.', 409)
        if (member[1])
          run(
            'UPDATE members SET name=?, relationship=? WHERE owner=? AND id=?',
            name,
            relationship,
            uid,
            id,
          )
        else
          run(
            'INSERT INTO members(id,owner,name,relationship) VALUES (?,?,?,?)',
            id,
            uid,
            name,
            relationship,
          )
        return send({ id, name, relationship })
      }
      const removal = path.match(/^\/api\/records\/([a-f0-9-]{36})\/photos\/([0-9])$/)
      if (removal && method === 'DELETE') {
        const expected = await json(req)
        const id = removal[1],
          index = Number(removal[2])
        transaction(() => {
          const current = record(id, uid)
          const layout = current.files
          if (
            current.member_id !== expected.member_id ||
            JSON.stringify(layout) !== JSON.stringify(expected.files)
          )
            fail('Refresh the record before deleting a photo.', 409)
          if (layout.length <= 1 || !layout[index]?.mime.startsWith('image/'))
            fail('Select a photo and keep at least one file.')
          run('DELETE FROM originals WHERE record=? AND idx=?', id, index)
          for (let i = index + 1; i < layout.length; i++)
            run('UPDATE originals SET idx=? WHERE record=? AND idx=?', i - 1, id, i)
          layout.splice(index, 1)
          run('UPDATE records SET files=? WHERE id=? AND owner=?', JSON.stringify(layout), id, uid)
        })
        return send(record(id, uid))
      }
      const match = path.match(/^\/api\/records\/([a-f0-9-]{36})(?:\/(\d+))?$/)
      if (!match) fail('Not found', 404)
      const [, id, idx] = match
      if (idx !== undefined && method !== 'GET') fail('Unsupported file action.', 405)
      if (method === 'POST' && idx === undefined) {
        const bytes = await body(req, 15 * 1024 * 1024 + 65536)
        const data = await new Response(bytes, {
          headers: { 'content-type': req.headers['content-type'] },
        })
          .formData()
          .catch(() => fail('Could not receive files.'))
        const entries = data.getAll('file')
        if (!entries.length || entries.length > 10) fail('Choose 1–10 files.')
        const files = []
        for (const [i, file] of entries.entries()) {
          if (typeof file === 'string' || !file.size) fail('File is empty.')
          const bytes = Buffer.from(await file.arrayBuffer())
          const angle = Number(data.getAll('angle')[i] || 0)
          if (![0, 90, 180, 270].includes(angle)) fail('Check rotation.')
          files.push({ bytes, mime: detect(bytes), angle })
        }
        if (data.has('append')) {
          transaction(() => {
            const doc = record(id, uid)
            const layout = doc.files
            if (
              String(layout.length) !== data.get('append') ||
              (doc.member_id || '') !== data.get('member_id')
            )
              fail('This record changed. Refresh before adding photos.')
            if (layout.length + files.length > 10) fail('Up to 10 files per record.')
            for (const { mime, bytes } of files) {
              if (!mime.startsWith('image/')) fail('Choose photos only.')
              const sha256 = digest(bytes)
              if (layout.some((f) => f.sha256 === sha256)) fail('This photo is already included.')
              run('INSERT INTO originals VALUES(?,?,?)', id, layout.length, bytes)
              layout.push({ mime, angle: 0, sha256 })
            }
            run('UPDATE records SET files=? WHERE id=? AND owner=?', JSON.stringify(layout), id, uid)
          })
          return send(record(id, uid))
        }
        if (files.some((f) => f.mime === 'application/pdf') && files.length > 1)
          fail('Upload one PDF at a time.')
        if (!get('SELECT id FROM records WHERE id=? AND owner=?', id, uid)) {
          transaction(() => insert(id, uid, today, clean({}), files, memberId(data.get('member_id'))))
        }
        return send(record(id, uid))
      }
      const doc = record(id, uid)
      if (method === 'GET' && idx !== undefined && doc.files[+idx]) {
        const original = get('SELECT content FROM originals WHERE record=? AND idx=?', id, +idx)
        res.setHeader('Content-Type', doc.files[+idx].mime)
        res.setHeader('Content-Disposition', 'attachment')
        return res.end(original.content)
      }
      if (method === 'PATCH') {
        const patch = await json(req)
        const d = clean({ ...doc, ...patch })
        if ('member_id' in patch) {
          run(
            'UPDATE records SET member_id=? WHERE id=? AND owner=?',
            memberId(patch.member_id),
            id,
            uid,
          )
        }
        run('UPDATE records SET details=? WHERE id=? AND owner=?', JSON.stringify(d), id, uid)
        return send(record(id, uid))
      }
      if (method === 'DELETE') {
        run('UPDATE records SET trashed_at=? WHERE id=? AND owner=?', new Date().toISOString(), id, uid)
        return send(null)
      }
      fail('Not found', 404)
    } catch (e) {
      send(
        { error: e.status ? e.message : 'Could not complete the operation. Please retry.' },
        e.status || 500,
      )
    }
  })
  const sweep = setInterval(clearBin, 600000)
  sweep.unref()
  server.on('close', () => {
    clearInterval(sweep)
    db.close()
  })
  return server
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = process.argv.includes('--cloud') ? cloudConfig() : null
  const port = Number(process.env.PORT || (config ? 4174 : 4173))
  app(undefined, config).listen(port, '127.0.0.1', () =>
    console.log('HealthFile trial · http://127.0.0.1:' + port),
  )
}
