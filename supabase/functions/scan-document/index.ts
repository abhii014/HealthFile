import { createScanner } from './scanner.ts'

Deno.serve(
  createScanner({
    url: Deno.env.get('SUPABASE_URL'),
    anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
    groqKey: Deno.env.get('GROQ_API_KEY'),
  }),
)
