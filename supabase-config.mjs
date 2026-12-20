import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

export function validateConfig({ SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key }) {
  if (
    !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url || '') ||
    !/^sb_publishable_[\w-]+$/.test(key || '')
  ) {
    throw Error('Use the project HTTPS URL and a Supabase publishable key in .env.local.')
  }
  return { url, key }
}

export function cloudConfig() {
  return validateConfig(parseEnv(readFileSync(new URL('./.env.local', import.meta.url), 'utf8')))
}
