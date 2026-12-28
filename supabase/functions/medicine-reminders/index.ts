import { importJWK, SignJWT } from 'npm:jose@6.1.3'
import { reminders } from './worker.ts'

const { privateKey, publicKey } = JSON.parse(Deno.env.get('HEALTHFILE_WEBPUSH') || '{}')
const key = await importJWK(privateKey, 'ES256')
async function authorize(origin: string) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', typ: 'JWT' })
    .setSubject('https://gethealthfile.vercel.app/')
    .setAudience(origin)
    .setExpirationTime('1h')
    .sign(key)
  return 'vapid t=' + token + ', k=' + publicKey
}

const dispatch = reminders(
  Deno.env.get('SUPABASE_URL') || '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
  authorize,
)
// Only publish the application public key. An invalid signing key prevents startup.
Deno.serve((req) =>
  req.method === 'GET'
    ? new Response(publicKey, { headers: { 'Content-Type': 'text/plain' } })
    : dispatch(req),
)
