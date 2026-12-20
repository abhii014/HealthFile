import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkFiles, fingerprint } from '../src/duplicates.ts'

const photo = (bytes) => ({ blob: new Blob([bytes], { type: 'image/png' }), angle: 0 })
const signal = new AbortController().signal

test('checks each file independently, regardless of page order and display rotation', async () => {
  const a = photo('abc'),
    b = photo('abd')
  const stored = { files: [{ sha256: await fingerprint(a.blob), angle: 90 }] }
  const result = await checkFiles([b, a, photo('abc')], 0, [stored], null, signal)
  assert.deepEqual(result, {
    saved: [{ record: stored, pages: [2, 3] }],
    repeats: [3],
    incomplete: false,
  })
  const appended = await checkFiles([a, b], 1, [stored], null, signal)
  assert.deepEqual(appended, { saved: [], repeats: [], incomplete: false })
})

test('legacy file sizes exclude nonmatches without caching a false negative', async () => {
  const records = [{ files: [{ mime: 'image/png' }] }]
  let requests = 0
  const lookup = async (_, index, sizes) => {
    requests++
    return { size: 3, sha256: sizes.has(3) ? await fingerprint(photo('abc').blob) : undefined }
  }
  const check = (bytes) => checkFiles([photo(bytes)], 0, records, lookup, signal)
  assert.equal((await check('a')).saved.length, 0)
  assert.equal((await check('b')).saved.length, 0)
  assert.equal(requests, 1)
  assert.equal((await check('abc')).saved.length, 1)
  assert.equal((await check('abd')).saved.length, 0)
  assert.equal(requests, 2)
})

test('failed legacy lookup flags an incomplete check without hiding a known match', async () => {
  const a = photo('abc')
  const known = { files: [{ sha256: await fingerprint(a.blob) }] }
  const result = await checkFiles(
    [a],
    0,
    [known, { files: [{ mime: 'image/png' }] }],
    async () => {
      throw Error('offline')
    },
    signal,
  )
  assert.equal(result.incomplete, true)
  assert.deepEqual(result.saved, [{ record: known, pages: [1] }])
})
