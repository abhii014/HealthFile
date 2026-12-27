import type { Entry } from './entries'
export type Person = { name: string; email: string | null; id: string }
export type Member = { id: string; name: string; relationship: string }
export type Details = {
  title: string
  kind: string
  doctor: string
  clinic: string
  address: string
  tags: string
  date: string
  starred: boolean
  review: boolean
  entries: Entry[]
}
export type Doc = Details & {
  id: string
  member_id: string | null
  added: string
  created: number
  files: { mime: string; angle: number; sha256?: string; slot?: string; removing?: boolean }[]
}
export type BinItem = Pick<Doc, 'id' | 'member_id' | 'title' | 'kind' | 'doctor' | 'clinic'> & {
  trashed_at: string
}
export const retentionMs = 30 * 86400000
export type Library = { user: Person; members: Member[]; records: Doc[] }
export const blank: Details = {
  title: '',
  kind: '',
  doctor: '',
  clinic: '',
  address: '',
  tags: '',
  date: '',
  starred: false,
  review: true,
  entries: [],
}
export const kinds = ['Prescription', 'Lab report', 'Imaging', 'Other']
export const titleOf = (d: Pick<Details, 'title' | 'kind' | 'clinic' | 'doctor'>) =>
  d.title || [d.kind, d.clinic || d.doctor].filter(Boolean).join(' · ') || 'Untitled record'
export const format = (s: string) =>
  s
    ? new Date(s + 'T12:00').toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Unknown'
export const localDay = () => {
  const n = new Date()
  return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.')
export let profile = ''
export let cloudMode = false
let remote: ReturnType<typeof import('./cloud').connectCloud> | undefined
export type Recovery = { status: 'reset'; email: string } | { status: 'expired' }
export async function initialize(): Promise<Recovery | null> {
  const hosted = import.meta.env.HEALTHFILE_CLOUD
  const settings = hosted ? { supabase: hosted } : await api('health')
  if (settings.supabase) {
    cloudMode = true
    const { connectCloud } = await import('./cloud')
    remote = connectCloud(settings.supabase)
    return remote('auth-callback', 'GET', undefined)
  }
  return null
}
export function setProfile(id: string) {
  profile = id
}
export async function api(path: string, method = 'GET', data?: unknown, binary = false) {
  if (remote) return remote(path, method, data)
  if (cloudMode) throw Error('Supabase could not start. Reload and retry.')
  let response: Response
  try {
    response = await fetch('/api/' + path, {
      method,
      headers: { 'X-HealthFile': 'trial', 'X-Day': localDay(), 'X-Profile': profile },
      body: data instanceof FormData ? data : JSON.stringify(data),
    })
  } catch {
    throw Error('Cannot reach HealthFile. Keep this tab open and retry.')
  }
  if (response.status === 401) window.dispatchEvent(new Event('signedout'))
  if (!response.ok) throw Error((await response.json()).error)
  return binary ? response.blob() : response.json()
}
