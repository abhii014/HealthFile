import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { cloudConfig } from '../supabase-config.mjs'
const cloud = process.argv.includes('--cloud')
const port = cloud ? '4174' : '4173'
const address = 'http://127.0.0.1:' + port + '/'
const config = cloud ? cloudConfig() : null

const folder = fileURLToPath(new URL('../', import.meta.url))
process.chdir(folder)
if (!existsSync('dist/index.html') || !existsSync('node_modules/pdf-lib')) {
  console.error('Run pnpm install and pnpm run build before the first launch.')
  process.exit(1)
}
async function ready() {
  let response
  try {
    response = await fetch(address + 'api/health', {
      headers: { 'X-HealthFile': 'trial' },
      signal: AbortSignal.timeout(1500),
    })
  } catch {
    return false
  }
  const data = await response.json().catch(() => null)
  if (
    data?.app !== 'HealthFile' ||
    !data?.trial ||
    data.supabase?.url !== config?.url ||
    data.supabase?.key !== config?.key
  )
    throw Error('Different app or project already running on port ' + port + '.')
  return true
}
if (!(await ready())) {
  const child = spawn(process.execPath, cloud ? ['server.mjs', '--cloud'] : ['server.mjs'], {
    cwd: folder,
    windowsHide: true,
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PORT: port },
  })
  child.unref()
  for (let attempt = 0; attempt < 40; attempt++) {
    await wait(150)
    if (await ready()) break
    if (attempt === 39 || child.exitCode !== null)
      throw Error('Cannot start the HealthFile local server. Run node server.mjs for details.')
  }
}
console.log('HealthFile is ready at ' + address)
