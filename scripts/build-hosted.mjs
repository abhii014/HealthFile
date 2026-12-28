import { build, loadEnv } from 'vite'
import { copyFile, mkdir } from 'node:fs/promises'
import { validateConfig } from '../supabase-config.mjs'
import { copyOcrAssets } from './ocr-assets.mjs'

// Validate only the two public values. Never pass the environment to the browser.
const settings = validateConfig(loadEnv('production', process.cwd(), 'SUPABASE_'))
const outDir = 'dist-hosted'
await build({
  publicDir: false,
  envPrefix: 'HEALTHFILE_PUBLIC_',
  define: { 'import.meta.env.HEALTHFILE_CLOUD': JSON.stringify(settings) },
  build: { outDir, emptyOutDir: true },
})
await mkdir(outDir + '/.well-known', { recursive: true })
for (const name of [
  'mark.svg',
  'reminders.js',
  'archive.svg',
  'manifest.webmanifest',
  '.well-known/assetlinks.json',
])
  await copyFile('public/' + name, outDir + '/' + name)
await copyOcrAssets(outDir)
