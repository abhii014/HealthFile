import { createClient, type User, type SupabaseClient } from '@supabase/supabase-js'
import { fingerprint } from './duplicates'
import { cardFields, fieldKeys, type Card } from './emergency'
import { cleanEntries } from './entries'
import { localDay, type BinItem, profile, type Doc, type Library, type Member } from './api'

const table = 'healthfile_records'
const membersTable = 'healthfile_members'
const memberFields = 'id,name,relationship'
const bucket = 'healthfile-originals'
const site = 'https://gethealthfile.vercel.app/'
function authFailure(error: { code?: string; message: string; status?: number }): never {
  if (error.code === 'over_email_send_rate_limit' || /email rate limit exceeded/i.test(error.message))
    throw Error(
      'No new email was sent. The email limit was reached. Check your inbox and spam for the newest confirmation link or try again later.',
    )
  if (error.status === 429) throw Error('Too many requests. Please wait before trying again.')
  if (error.code === 'email_address_not_authorized')
    throw Error('Email delivery is unavailable for this address. Contact the HealthFile owner for help.')
  if (error.code === 'invalid_credentials')
    throw Error(
      'Check your email and HealthFile cloud password. Local demo accounts and the Supabase dashboard use separate logins.',
    )
  if (error.code === 'user_already_exists')
    throw Error('This email already has an account. Choose Sign in below.')
  throw Error(error.message)
}
type Row = Omit<Doc, 'created' | 'date'> & {
  created_at: string
  document_date: string | null
  owner_id: string
}
function toDoc({ created_at, document_date, owner_id, ...row }: Row): Doc {
  return {
    ...row,
    entries: cleanEntries(row.entries),
    created: Date.parse(created_at),
    date: document_date || '',
  }
}
function toPerson(u: User) {
  const label = u.user_metadata?.display_name || u.user_metadata?.full_name
  return {
    id: u.id,
    email: u.email || null,
    name: typeof label === 'string' && label.trim() ? label.trim() : u.email?.split('@')[0] || 'Tester',
  }
}
function checked<T>(result: { error: { message: string } | null; data: T }): NonNullable<T> {
  if (result.error) throw Error(result.error.message)
  if (result.data == null) throw Error('Record unavailable. Refresh your library and retry.')
  return result.data
}
function sessionChanged(): never {
  window.dispatchEvent(new Event('signedout'))
  throw Error('Your Supabase session changed. Sign in again.')
}
export function connectCloud(config: { url: string; key: string }) {
  const client = createClient(config.url, config.key, {
    auth: { detectSessionInUrl: false, flowType: 'pkce' },
  })
  const googlePending = 'hf.google.pending'
  const googleError =
    'Google sign-in did not finish. Try again in the same browser or sign in with email.'
  async function googleEnabled() {
    const response = await fetch(config.url + '/auth/v1/settings', {
      headers: { apikey: config.key },
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    })
    return response.ok && (await response.json()).external?.google === true
  }
  // A recovery link must never fall back to a previously signed-in account or load its records.
  let recovery: SupabaseClient | undefined
  async function openCallback() {
    const fragment = new URLSearchParams(location.hash.slice(1))
    if (fragment.get('type') !== 'recovery') {
      const query = new URLSearchParams(location.search)
      const invalid = fragment.has('error') || query.has('error')
      const code = query.get('code')
      if (code || invalid) {
        const google = sessionStorage.getItem(googlePending) === 'yes'
        sessionStorage.removeItem(googlePending)
        history.replaceState(null, '', location.pathname)
        if (google && invalid) throw Error(googleError)
        if (code && !invalid) {
          const { data, error } = await client.auth.exchangeCodeForSession(code)
          if (error || !data.session)
            throw Error(
              google
                ? googleError
                : 'Please sign in again. If you opened your confirmation email on another device, sign in with your email and password.',
            )
          return null
        }
      }
      if (invalid || fragment.has('access_token')) history.replaceState(null, '', location.pathname)
      return invalid ? { status: 'expired' } : null
    }
    try {
      const temporary = createClient(config.url, config.key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: true,
          storageKey: 'healthfile-recovery',
        },
      })
      const { error } = await temporary.auth.initialize()
      if (error) return { status: 'expired' }
      const { data } = await temporary.auth.getUser()
      if (!data.user?.email) return { status: 'expired' }
      recovery = temporary
      return { status: 'reset', email: data.user.email }
    } catch {
      return { status: 'expired' }
    } finally {
      history.replaceState(null, '', location.pathname)
    }
  }
  async function closeRecovery() {
    const current = recovery
    recovery = undefined
    await current?.auth.signOut({ scope: 'local' }).catch(() => {})
  }
  const files = client.storage.from(bucket)
  client.auth.onAuthStateChange((event, session) => {
    if (profile && (event === 'SIGNED_OUT' || (session && session.user.id !== profile))) {
      window.dispatchEvent(new Event('signedout'))
    }
  })
  async function library(user: User): Promise<Library | { verifyEmail: string }> {
    // The same check is enforced on the server for every table and original.
    const ready = await client.rpc('healthfile_email_ready')
    if (ready.error) throw Error('Could not check your account. Please reload and try again.')
    if (ready.data !== true) {
      await client.auth.signOut({ scope: 'local' })
      return { verifyEmail: user.email || '' }
    }
    async function getRecords() {
      const records: Doc[] = []
      const size = 100
      for (let start = 0; ; start += size) {
        const rows = checked(
          await client
            .from(table)
            .select('*')
            .eq('owner_id', user.id)
            .is('trashed_at', null)
            .order('created_at', { ascending: false })
            .order('id')
            .range(start, start + size - 1),
        )
        records.push(...rows.map(toDoc))
        if (rows.length < size) break
      }
      return records
    }
    async function getMembers() {
      const size = 100
      const members: Member[] = []
      for (let start = 0; ; start += size) {
        const rows = checked(
          await client
            .from(membersTable)
            .select(memberFields)
            .eq('owner_id', user.id)
            .order('name')
            .order('id')
            .range(start, start + size - 1),
        )
        members.push(...rows)
        if (rows.length < size) break
      }
      return members
    }
    const [records, members] = await Promise.all([getRecords(), getMembers()])
    return { user: toPerson(user), members, records }
  }
  async function deletePhoto(
    uid: string,
    id: string,
    i: number,
    expected: Pick<Doc, 'files' | 'member_id'>,
  ) {
    const layout = expected.files
    if (layout.length < 2 || !layout[i]?.mime.startsWith('image/'))
      throw Error('Choose a photo from a record with more than one file.')
    const stale = 'This record changed. Refresh your library and check the selected photo.'
    const load = async (): Promise<Row> =>
      checked(await client.from(table).select('*').eq('owner_id', uid).eq('id', id).single())
    const update = async (from: Doc['files'], to: Doc['files']): Promise<Row> => {
      let q = client
        .from(table)
        .update({ files: to })
        .eq('owner_id', uid)
        .eq('id', id)
        .eq('files', JSON.stringify(from))
      q = expected.member_id ? q.eq('member_id', expected.member_id) : q.is('member_id', null)
      const result = await q.select().single()
      if (result.error || !result.data)
        throw Error('Could not finish deleting the photo. Check your connection and retry.')
      return result.data
    }
    const current = await load()
    if (current.member_id !== expected.member_id) throw Error(stale)
    const same = (a: Doc['files'], b: Doc['files']) =>
      a.length === b.length &&
      a.every(
        (f, k) =>
          f.slot === b[k].slot &&
          f.sha256 === b[k].sha256 &&
          f.mime === b[k].mime &&
          f.angle === b[k].angle &&
          !!f.removing === !!b[k].removing,
      )
    const next = layout.map((f, k) => ({ ...f, slot: f.slot ?? String(k) })).filter((_, k) => k !== i)
    const reserved = layout.map((f, k) => (k === i ? { ...f, removing: true } : f))
    // Safe to retry if the last response was lost. Never delete by display position alone.
    if (same(current.files, next)) return toDoc(current)
    if (!same(current.files, layout) && !same(current.files, reserved)) throw Error(stale)
    if (current.files.some((f, k) => f.removing && k !== i))
      throw Error('Finish the other photo removal first.')
    const locked = current.files[i].removing ? current : await update(current.files, reserved)
    const key = locked.files[i].slot ?? String(i)
    if (!/^(?:[0-9]|[0-9a-f-]{36})$/.test(key)) throw Error(stale)
    const result = await files.remove([[uid, id, key].join('/')])
    if (result.error) throw Error('Photo removal interrupted. Retry to finish.')
    // The database also checks the object is gone and all other files are intact.
    return toDoc(await update(locked.files, next))
  }
  async function appendPhotos(uid: string, id: string, form: FormData) {
    const load = async (): Promise<Row> =>
      checked(await client.from(table).select('*').eq('owner_id', uid).eq('id', id).single())
    const before = await load()
    const start = before.files.length
    if (before.files.some((f) => f.removing)) throw Error('Finish the pending photo removal first.')
    if (form.has('layout') && JSON.stringify(before.files) !== form.get('layout'))
      throw Error('This record changed. Refresh your library first.')
    const source = form.getAll('file')
    if (String(start) !== form.get('append') || (before.member_id || '') !== form.get('member_id'))
      throw Error('This record changed. Refresh your library before adding photos.')
    if (!source.length || source.length + start > 10) throw Error('Up to 10 files per record.')
    const extra: Doc['files'] = []
    const blobs: Blob[] = []
    let total = 0
    for (const blob of source) {
      if (
        typeof blob === 'string' ||
        !blob.size ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)
      )
        throw Error('Choose JPEG, PNG or WebP photos.')
      total += blob.size
      if (total > 15 * 1024 * 1024) throw Error('Add at most 15 MB at a time.')
      const sha256 = await fingerprint(blob)
      if ([...before.files, ...extra].some((f) => f.sha256 === sha256))
        throw Error('This photo is already included.')
      extra.push({
        mime: blob.type,
        angle: 0,
        sha256,
        ...(before.files[0].slot ? { slot: crypto.randomUUID() } : {}),
      })
      blobs.push(blob)
    }
    const written: string[] = []
    try {
      for (const [i, blob] of blobs.entries()) {
        const path = [uid, id, extra[i].slot ?? start + i].join('/')
        const result = await files.upload(path, blob, {
          upsert: false,
          cacheControl: '0',
          contentType: blob.type,
        })
        if (result.error) {
          // A lost upload response can leave our exact photo in the next slot.
          const existing = await files.download(path)
          if (!existing.data || (await fingerprint(existing.data)) !== extra[i].sha256)
            throw Error('Could not add the photo. Refresh the record and try again.')
        } else written.push(path)
      }
      let query = client
        .from(table)
        .update({ files: [...before.files, ...extra] })
        .eq('owner_id', uid)
        .eq('id', id)
        .eq('files', JSON.stringify(before.files))
      query = before.member_id ? query.eq('member_id', before.member_id) : query.is('member_id', null)
      return toDoc(checked(await query.select().single()))
    } catch (e) {
      const current = await load()
      if (extra.every((photo, i) => current.files[start + i]?.sha256 === photo.sha256))
        return toDoc(current)
      if (current.files.length === start && written.length) await files.remove(written)
      throw e
    }
  }
  async function upload(uid: string, id: string, form: FormData) {
    const member_id = form.get('member_id') || null
    const source = form.getAll('file')
    const angles = form.getAll('angle')
    if (
      !source.length ||
      source.length > 10 ||
      !source.every((item): item is File => typeof item !== 'string' && item.size > 0)
    )
      throw Error('Choose 1–10 files.')
    const layout = []
    for (const [i, blob] of source.entries()) {
      layout.push({
        mime: blob.type,
        angle: Number(angles[i] || 0),
        sha256: await fingerprint(blob),
      })
    }
    const lookup = async () => {
      const { data, error } = await client
        .from(table)
        .select('*')
        .eq('owner_id', uid)
        .eq('id', id)
        .maybeSingle()
      if (error) throw Error(error.message)
      if (data?.trashed_at) throw Error('This record was deleted. Check the Recycle Bin.')
      return data
    }
    const existing = await lookup()
    if (existing) return toDoc(existing)
    const paths = source.map((_, i) => [uid, id, i].join('/'))
    // A retried request uses the same paths. Never remove objects after an
    // uncertain insert until Postgres confirms that no record references them.
    try {
      for (const [i, blob] of source.entries()) {
        checked(
          await files.upload(paths[i], blob, {
            upsert: true,
            contentType: blob.type,
            cacheControl: '0',
          }),
        )
      }
      return toDoc(
        checked(
          await client
            .from(table)
            .insert({ id, member_id, added: localDay(), files: layout })
            .select()
            .single(),
        ),
      )
    } catch (e) {
      const row = await lookup()
      if (row) return toDoc(row)
      const cleanup = await files.remove(paths)
      if (cleanup.error) throw Error('Upload interrupted. Retry to finish saving these files.')
      throw e
    }
  }
  return async function cloudApi(path: string, method: string, body: unknown) {
    const data = body as Record<string, string>
    if (path === 'auth-callback') return openCallback()
    if (path === 'google-enabled') return googleEnabled()
    if (path === 'google-login' && method === 'POST') {
      sessionStorage.setItem(googlePending, 'yes')
      try {
        const { error } = await client.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: location.origin + '/', queryParams: { prompt: 'select_account' } },
        })
        if (error) throw error
      } catch {
        sessionStorage.removeItem(googlePending)
        throw Error(googleError)
      }
      return
    }
    if (path === 'forgot-password' && method === 'POST') {
      // Keep password reset links usable across devices and separate from the OAuth flow.
      const mailClient = createClient(config.url, config.key, {
        auth: {
          flowType: 'implicit',
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'healthfile-reset-request',
        },
      })
      const { error } = await mailClient.auth.resetPasswordForEmail(data.email.trim(), {
        redirectTo: site,
      })
      if (error) {
        if (error.code === 'over_email_send_rate_limit' || error.status === 429)
          throw Error(
            'Too many email requests. Check your inbox and spam for the newest link, or try again later.',
          )
        if (error.status === 404 || error.code === 'user_not_found') return
        if (error.code === 'email_address_not_authorized' || (error.status && error.status >= 500))
          throw Error(
            'HealthFile could not send the reset email. Please contact the HealthFile owner to check email delivery. Your password is unchanged.',
          )
        throw Error('Could not request a reset email. Please try again later.')
      }
      return
    }
    if (path === 'cancel-reset') return closeRecovery()
    if (path === 'reset-password' && method === 'POST') {
      if (!recovery) return { expired: true }
      const { error } = await recovery.auth.updateUser({ password: data.password })
      if (error) {
        if (error.code === 'same_password')
          throw Error('Choose a password different from your current one.')
        if (error.code === 'weak_password') throw Error('Choose a stronger password and try again.')
        if (error.status === 401 || error.status === 403 || error.code === 'session_not_found') {
          await closeRecovery()
          return { expired: true }
        }
        throw Error('Could not change the password. Try again or request a new reset link.')
      }
      const result = await recovery.rpc('healthfile_finish_verification')
      await closeRecovery()
      return { expired: false, incomplete: result.error != null || result.data !== true }
    }
    if (path === 'me') {
      const {
        data: { session },
        error: sessionError,
      } = await client.auth.getSession()
      if (sessionError) throw sessionError
      if (!session) return null
      const {
        data: { user },
        error,
      } = await client.auth.getUser()
      if (error) throw Error(error.message)
      return user ? library(user) : null
    }
    if (path === 'resend') {
      const result = await client.auth.resend({
        type: 'signup',
        email: data.email.trim(),
        options: { emailRedirectTo: location.origin + '/' },
      })
      if (result.error) authFailure(result.error)
      return { confirmation: true }
    }
    if (path === 'login' || path === 'register') {
      const login = { email: data.email.trim(), password: data.password }
      const res =
        path === 'login'
          ? await client.auth.signInWithPassword(login)
          : await client.auth.signUp({
              ...login,
              options: {
                emailRedirectTo: location.origin + '/',
                data: { display_name: data.name.trim() },
              },
            })
      if (
        res.error?.code === 'email_not_confirmed' ||
        res.error?.message.toLowerCase() === 'email not confirmed'
      )
        return { confirmation: true }
      if (res.error) authFailure(res.error)
      if (!res.data.session || !res.data.user) return { confirmation: true }
      return library(res.data.user)
    }
    if (path === 'logout') {
      const { error } = await client.auth.signOut({ scope: 'local' })
      if (error) throw Error(error.message)
      return null
    }
    const uid = (await client.auth.getSession()).data.session?.user.id
    if (!uid || uid !== profile) return sessionChanged()
    if (path === 'reminders') {
      const table = 'healthfile_reminders'
      if (method === 'GET') {
        const result = await client
          .from(table)
          .select('record_id,slot,start_on,end_on,times,zone')
          .eq('owner_id', uid)
        return checked(result)
      }
      if (method === 'DELETE') {
        const result = await client
          .from(table)
          .delete()
          .eq('owner_id', uid)
          .eq('record_id', data.record_id)
          .eq('slot', data.slot)
        if (result.error) throw Error('Could not stop alerts. Please try again.')
        return null
      }
      if (method === 'POST') {
        const result = await client.rpc('healthfile_save_reminder', {
          record_key: data.record_id,
          person_key: data.member_id,
          entry_index: data.slot,
          expected: data.entry,
          first_day: data.start_on,
          last_day: data.end_on,
          timezone_name: data.zone,
          clock_times: data.times,
          push_url: data.endpoint,
        })
        if (result.error)
          throw Error('Reminder not saved. Refresh the prescription, check your dates and try again.')
        return null
      }
    }
    const emergency = path.match(/^emergency(?:\/([a-f0-9-]{36}))?$/)
    if (emergency) {
      const memberId = emergency[1] || null
      const cards = client.from('healthfile_emergency_cards')
      const fields = ['updated_at', ...fieldKeys].join(',')
      if (method === 'GET') {
        const read = cards.select(fields).eq('owner_id', uid)
        const result = await (
          memberId ? read.eq('member_id', memberId) : read.is('member_id', null)
        ).maybeSingle()
        if (result.error)
          throw Error('Could not load the emergency card. Check your connection and retry.')
        return result.data
      }
      const card = body as Card
      if (method === 'POST') {
        const saved = await cards
          .insert({ ...cardFields(card), member_id: memberId })
          .select(fields)
          .single()
        if (saved.error)
          throw Error(
            saved.error.code === '23505'
              ? 'A card already exists. Reopen it to see the latest details.'
              : 'Could not save your card. Check your connection and retry.',
          )
        return saved.data
      }
      if ((method === 'PATCH' || method === 'DELETE') && card.updated_at) {
        const change = (method === 'PATCH' ? cards.update(cardFields(card)) : cards.delete())
          .eq('owner_id', uid)
          .eq('updated_at', card.updated_at)
        const result = await (memberId ? change.eq('member_id', memberId) : change.is('member_id', null))
          .select(method === 'DELETE' ? 'updated_at' : fields)
          .single()
        if (result.error)
          throw Error('Could not change this card. Reopen it to check for changes and retry.')
        return method === 'DELETE' ? null : result.data
      }
      throw Error('Unsupported emergency card change.')
    }
    const member = path.match(/^members(?:\/([a-f0-9-]{36}))?$/)
    if (member) {
      const id = member[1]
      const fields = { name: data?.name?.trim(), relationship: data?.relationship?.trim() || '' }
      if (method !== 'DELETE' && !fields.name) throw Error('Enter a name.')
      const query = client.from(membersTable)
      const result =
        !id && method === 'POST'
          ? await query.insert(fields).select(memberFields).single()
          : id && method === 'PATCH'
            ? await query.update(fields).eq('owner_id', uid).eq('id', id).select(memberFields).single()
            : id && method === 'DELETE'
              ? await query.delete().eq('owner_id', uid).eq('id', id).select('id').single()
              : null
      if (!result) throw Error('Unsupported family profile action.')
      if (result.error?.code === '23505') throw Error('Use a different name for each family profile.')
      if (result.error?.code === '23503')
        throw Error(
          'Check this profile’s Emergency Health Card and Recycle Bin. Remove the card and move or permanently delete remaining records before removing the profile.',
        )
      return checked(result)
    }
    if (path === 'scan-document' && method === 'POST') {
      const { image, signal } = body as { image: Blob; signal: AbortSignal }
      const result = await client.functions.invoke('scan-document', {
        body: image,
        headers: { 'Content-Type': 'image/jpeg' },
        signal,
      })
      if (uid !== profile) return sessionChanged()
      if (result.error) {
        if (result.response?.status === 429) throw Error('scan_limit')
        throw Error('scan_unavailable')
      }
      return result.data
    }
    if (path === 'account' && method === 'PATCH') {
      const display_name = data.name.trim()
      if (!display_name) throw Error('Enter a display name.')
      const result = await client.auth.updateUser({ data: { display_name } })
      if (result.error) throw result.error
      return toPerson(result.data.user)
    }
    if (path === 'bin' && method === 'GET') {
      const items: BinItem[] = []
      for (let start = 0; ; start += 100) {
        const rows = checked(
          await client
            .from(table)
            .select('id,member_id,title,kind,doctor,clinic,trashed_at')
            .eq('owner_id', uid)
            .not('trashed_at', 'is', null)
            .eq('purge_requested', false)
            .order('trashed_at', { ascending: false })
            .order('id')
            .range(start, start + 99),
        )
        items.push(...rows)
        if (rows.length < 100) return items
      }
    }
    const bin = path.match(/^bin\/([a-f0-9-]{36})$/)
    if (bin && (method === 'POST' || method === 'DELETE')) {
      const item = body as BinItem
      const restore = method === 'POST'
      const request = client
        .from(table)
        .update(restore ? { trashed_at: null } : { purge_requested: true })
        .eq('owner_id', uid)
        .eq('id', bin[1])
        .eq('trashed_at', item.trashed_at)
        .eq('purge_requested', false)
      const result = await request.select().single()
      if (result.error)
        throw Error(
          'Could not update this record. Reopen the bin to check its recovery period and try again.',
        )
      return restore ? toDoc(result.data) : null
    }
    const removal = path.match(/^records\/([a-f0-9-]{36})\/photos\/([0-9])$/)
    if (removal && method === 'DELETE')
      return deletePhoto(uid, removal[1], Number(removal[2]), body as Pick<Doc, 'files' | 'member_id'>)
    const match = path.match(/^records\/([a-f0-9-]{36})(?:\/([0-9]|[0-9a-f-]{36}))?$/)
    if (!match) throw Error('Unavailable in the Supabase trial.')
    const [, id, index] = match
    if (index !== undefined && method !== 'GET' && method !== 'HEAD')
      throw Error('Unsupported file action.')
    if (method === 'POST' && body instanceof FormData && body.has('append'))
      return appendPhotos(uid, id, body)
    if (method === 'POST' && body instanceof FormData) return upload(uid, id, body)
    if (method === 'HEAD' && index !== undefined) {
      const info = checked(await files.info([uid, id, index].join('/')))
      return Number(info.size ?? info.metadata?.size)
    }
    if (method === 'GET' && index !== undefined)
      return checked(await files.download([uid, id, index].join('/')))
    if (method === 'PATCH') {
      const update: Record<string, unknown> = {}
      for (const k of ['title', 'kind', 'doctor', 'clinic', 'address', 'tags', 'starred', 'review']) {
        if (k in data) update[k] = typeof data[k] === 'string' ? data[k].trim() : data[k]
      }
      if ('date' in data) update.document_date = data.date || null
      if ('entries' in data) update.entries = cleanEntries(data.entries)
      if ('member_id' in data) update.member_id = data.member_id || null
      return toDoc(
        checked(
          await client.from(table).update(update).eq('owner_id', uid).eq('id', id).select().single(),
        ),
      )
    }
    if (method === 'DELETE') {
      const member = (body as Pick<Doc, 'member_id'>).member_id
      const query = client
        .from(table)
        .update({ trashed_at: new Date().toISOString() })
        .eq('owner_id', uid)
        .eq('id', id)
        .is('trashed_at', null)
      const result = await (member ? query.eq('member_id', member) : query.is('member_id', null))
        .select('id')
        .single()
      if (result.error)
        throw Error(
          result.error.message.includes('pending photo')
            ? 'Finish the pending photo removal first.'
            : 'Could not move the record. Refresh your records and try again.',
        )
      return null
    }
    throw Error('Unsupported document action.')
  }
}
