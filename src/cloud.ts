import { createClient, type User, type SupabaseClient } from '@supabase/supabase-js'
import { fingerprint } from './duplicates'
import { cleanEntries } from './entries'
import { localDay, profile, type Doc, type Library, type Member } from './api'

const table = 'healthfile_records'
const membersTable = 'healthfile_members'
const memberFields = 'id,name,relationship'
const bucket = 'healthfile-originals'
const site = 'https://gethealthfile.vercel.app/'
function authFailure(error: { code?: string; message: string; status?: number }): never {
  if (error.code === 'over_email_send_rate_limit' || /email rate limit exceeded/i.test(error.message))
    throw Error(
      'No new email was sent. This trial shares a limit of two emails per hour across all addresses. Check the original inbox and spam for the newest confirmation link. You can still sign in after confirming. If needed, wait an hour before requesting another email.',
    )
  if (error.status === 429) throw Error('Too many requests. Please wait before trying again.')
  if (error.code === 'email_address_not_authorized')
    throw Error(
      'This trial can only send mail to the Supabase project team. Use your team email or ask the owner for a test account.',
    )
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
  const label = u.user_metadata?.display_name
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
  const client = createClient(config.url, config.key, { auth: { detectSessionInUrl: false } })
  // A recovery link must never fall back to a previously signed-in account or load its records.
  let recovery: SupabaseClient | undefined
  async function openRecovery() {
    const fragment = new URLSearchParams(location.hash.slice(1))
    if (fragment.get('type') !== 'recovery') {
      const invalid = fragment.has('error') || new URLSearchParams(location.search).has('error')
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
  async function library(user: User): Promise<Library> {
    const records: Doc[] = []
    const size = 100
    for (let start = 0; ; start += size) {
      const rows = checked(
        await client
          .from(table)
          .select('*')
          .eq('owner_id', user.id)
          .order('created_at', { ascending: false })
          .order('id')
          .range(start, start + size - 1),
      )
      records.push(...rows.map(toDoc))
      if (rows.length < size) break
    }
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
    return { user: toPerson(user), members, records }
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
    const layout = await Promise.all(
      source.map(async (blob, i) => ({
        mime: blob.type,
        angle: Number(angles[i] || 0),
        sha256: await fingerprint(blob),
      })),
    )
    const lookup = async () => {
      const { data, error } = await client
        .from(table)
        .select('*')
        .eq('owner_id', uid)
        .eq('id', id)
        .maybeSingle()
      if (error) throw Error(error.message)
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
    if (path === 'recovery-link') return openRecovery()
    if (path === 'forgot-password' && method === 'POST') {
      const { error } = await client.auth.resetPasswordForEmail(data.email.trim(), { redirectTo: site })
      if (error) {
        if (error.code === 'over_email_send_rate_limit' || error.status === 429)
          throw Error(
            'Too many email requests. Check your inbox and spam for the newest link, or try again later.',
          )
        if (error.code === 'email_address_not_authorized')
          throw Error(
            'This trial can only send reset emails to project team addresses. Contact the HealthFile owner to enable delivery.',
          )
        if (error.status === 404 || error.code === 'user_not_found') return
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
      await closeRecovery()
      return { expired: false }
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
      if (result.error?.code === '23503') throw Error('Move all records out of this profile first.')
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
    const match = path.match(/^records\/([a-f0-9-]{36})(?:\/([0-9]))?$/)
    if (!match) throw Error('Unavailable in the Supabase trial.')
    const [, id, index] = match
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
      const row = checked(
        await client.from(table).select('files').eq('owner_id', uid).eq('id', id).single(),
      )
      const { error } = await files.remove(
        row.files.map((_: unknown, i: number) => [uid, id, i].join('/')),
      )
      if (error) throw Error(error.message)
      checked(await client.from(table).delete().eq('owner_id', uid).eq('id', id).select('id').single())
      return null
    }
    throw Error('Unsupported document action.')
  }
}
