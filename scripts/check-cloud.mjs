import { cloudConfig } from '../supabase-config.mjs'
import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'

const { url, key } = cloudConfig()
const response = await fetch(url + '/auth/v1/settings', {
  headers: { apikey: key },
  signal: AbortSignal.timeout(12000),
})
assert.equal(response.status, 200, 'Supabase Auth did not accept the project configuration.')
const settings = await response.json()
console.log('Google sign-in enabled:', settings.external?.google === true)
assert.equal(settings.external?.email, true)
assert.equal(settings.mailer_autoconfirm, false, 'Enable Confirm email before opening registration')
console.log(
  'Auth available, email sign-in enabled. Email confirmation required:',
  !settings.mailer_autoconfirm,
)
const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const { status, error } = await client.from('healthfile_records').select('id', { head: true })
assert(
  [401, 403].includes(status),
  'Expected anonymous table access to be denied. Received ' + status + ' ' + (error?.code || ''),
)
console.log('Signed-out access to the records table is denied.')
