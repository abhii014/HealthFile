import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const folder = fileURLToPath(new URL('../', import.meta.url))
process.chdir(folder)
if (!existsSync('dist/index.html') || !existsSync('node_modules/pdf-lib')) {
  console.error('Run pnpm install and pnpm run build before the first launch.')
  process.exit(1)
}
async function ready() {
  let response
  try {
    response = await fetch('http://127.0.0.1:4173/api/health', {
      headers: { 'X-HealthFile': 'trial' },
      signal: AbortSignal.timeout(1500),
    })
  } catch {
    return false
  }
  const data = await response.json().catch(() => null)
  if (data?.app !== 'HealthFile' || !data?.trial) throw Error('Another application is using port 4173.')
  return true
}
if (!(await ready())) {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: folder,
    windowsHide: true,
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PORT: '4173' },
  })
  child.unref()
  for (let attempt = 0; attempt < 40; attempt++) {
    await wait(150)
    if (await ready()) break
    if (attempt === 39 || child.exitCode !== null)
      throw Error('Cannot start the HealthFile local server. Run node server.mjs for details.')
  }
}
console.log('HealthFile is ready at http://127.0.0.1:4173/')
