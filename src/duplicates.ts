import type { Doc } from './api'
import type { Source } from './files'

const fingerprints = new WeakMap<Blob, string>()
export async function fingerprint(blob: Blob) {
  const hit = fingerprints.get(blob)
  if (hit) return hit
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
  fingerprints.set(blob, hash)
  return hash
}

type FileInfo = Doc['files'][number]
type Lookup = (doc: Doc, index: number, sizes: Set<number>) => Promise<{ size: number; sha256?: string }>
// Cache only metadata for this in-memory library. Old records are never rewritten.
const legacy = new WeakMap<FileInfo, { size: number; sha256?: string }>()

export type Matches = {
  saved: { record: Doc; pages: number[] }[]
  repeats: number[]
  incomplete: boolean
}

export async function checkFiles(
  files: Source[],
  start: number,
  records: Doc[],
  lookup: Lookup,
  signal: AbortSignal,
): Promise<Matches> {
  const hashes: string[] = []
  for (const { blob } of files) {
    signal.throwIfAborted()
    hashes.push(await fingerprint(blob))
  }
  const repeats: number[] = []
  const sizes = new Set<number>()
  const pages = new Map<string, number[]>()
  for (let i = start; i < files.length; i++) {
    const key = hashes[i]
    if (hashes.indexOf(key) !== i) repeats.push(i + 1)
    sizes.add(files[i].blob.size)
    pages.set(key, [...(pages.get(key) ?? []), i + 1])
  }
  const matches = new Map<Doc, Set<number>>()
  let incomplete = false
  const work = records.flatMap((record) => record.files.map((file, index) => ({ record, file, index })))
  async function worker() {
    while (!signal.aborted) {
      const item = work.pop()
      if (!item) return
      const { record, file, index } = item
      let hash = file.sha256
      if (!hash) {
        if (!files.slice(start).some(({ blob }) => blob.type === file.mime)) continue
        try {
          let info = legacy.get(file)
          if (!info || (!info.sha256 && sizes.has(info.size))) {
            info = await lookup(record, index, sizes)
            legacy.set(file, info)
          }
          hash = info.sha256
        } catch {
          incomplete = true
          continue
        }
      }
      const matching = hash && pages.get(hash)
      if (matching) matches.set(record, new Set([...(matches.get(record) ?? []), ...matching]))
    }
  }
  await Promise.all([worker(), worker(), worker()])
  const saved = records
    .filter((record) => matches.has(record))
    .map((record) => ({
      record,
      pages: [...matches.get(record)!].sort((a, b) => a - b),
    }))
  return { saved, repeats, incomplete }
}
