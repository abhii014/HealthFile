import { cleanup } from './worker.ts'

Deno.serve(cleanup(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')))
