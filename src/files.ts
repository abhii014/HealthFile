import { extract } from './extract.mjs'
import { suggestMasks, type Box } from './masks'
import { api, kinds } from './api'
import { cleanEntries, type Entry } from './entries'
const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
export const lowMemory = memory !== undefined && memory <= 4
export const compactMode = lowMemory || matchMedia('(max-width: 760px), (pointer: coarse)').matches

// Serialize new preview and scan decodes, including rapid page changes.
let drawing: Promise<void> = Promise.resolve()
function enqueue(draw: () => Promise<void>) {
  const next = drawing.then(draw)
  drawing = next.catch(() => {})
  return next
}

// Inspect only a small header. Compressed byte size says little about decoded RAM.
async function decodeOptions(blob: Blob, size: number): Promise<ImageBitmapOptions> {
  if (!compactMode) return {}
  const data = new DataView(await blob.slice(0, 128 * 1024).arrayBuffer())
  function fit(w: number, h: number): ImageBitmapOptions {
    const short = Math.min(w, h),
      long = Math.max(w, h)
    if (!short || long <= size) return {}
    // Let the decoder preserve orientation and aspect ratio. Never enlarge a narrow photo.
    const width = Math.min(short, size, Math.max(1, Math.floor((2 * size * short) / long)))
    return { resizeWidth: width, resizeQuality: 'medium', imageOrientation: 'from-image' }
  }
  if (data.byteLength < 30) return {}
  if (data.getUint32(0) === 0x89504e47) return fit(data.getUint32(16), data.getUint32(20))
  if (data.getUint32(8) === 0x57454250 && data.getUint32(12) === 0x56503858)
    return fit(1 + (data.getUint32(24, true) & 0xffffff), 1 + (data.getUint32(26, true) >>> 8))
  if (data.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 9 <= data.byteLength && data.getUint8(i) === 0xff;) {
      const marker = data.getUint8(i + 1)
      if (marker === 0xda || marker === 0xd9) break
      if (marker === 0xff) {
        i++
        continue
      }
      if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker))
        return fit(data.getUint16(i + 7), data.getUint16(i + 5))
      i += 2 + data.getUint16(i + 2)
    }
  }
  return {}
}
async function drawPhoto(blob: Blob, angle: number, canvas: HTMLCanvasElement, size: number) {
  const bitmap = await createImageBitmap(blob, await decodeOptions(blob, size))
  try {
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale)),
      h = Math.max(1, Math.round(bitmap.height * scale))
    canvas.width = angle % 180 ? h : w
    canvas.height = angle % 180 ? w : h
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw Error('Preview unavailable')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate((angle * Math.PI) / 180)
    ctx.drawImage(bitmap, -w / 2, -h / 2, w, h)
  } finally {
    bitmap.close()
  }
}
export type Source = { blob: Blob; angle: number }
export type Page = {
  draw: (canvas: HTMLCanvasElement, size: number) => Promise<void>
  text?: () => Promise<string>
  source: number
  original?: () => Promise<Blob>
}
// The archive can hold many images. Request only a page the user actually opens.
export function remotePhoto(
  source: number,
  angle: number,
  load: () => Promise<Blob>,
  signal: AbortSignal,
): Page {
  let pending: Promise<Blob> | undefined
  const original = () => {
    signal.throwIfAborted()
    if (!pending)
      pending = load().catch((e) => {
        pending = undefined
        throw e
      })
    return pending
  }
  return {
    source,
    original,
    draw: async (canvas, size) => {
      const blob = await original()
      return enqueue(async () => {
        signal.throwIfAborted()
        if (!canvas.width) throw Error('Preview cancelled')
        await drawPhoto(blob, angle, canvas, size)
      })
    },
  }
}
export async function readPages(files: Source[]) {
  let closed = false
  const pages: Page[] = []
  const dispose: Array<() => void> = []
  try {
    for (const [source, { blob, angle }] of files.entries()) {
      if (blob.type === 'application/pdf') {
        // Use the same compatibility build for the canvas renderer and its worker
        // on phones without newer JavaScript APIs. No interactive PDF viewer.
        const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
        pdf.GlobalWorkerOptions.workerSrc = (
          await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
        ).default
        const task = pdf.getDocument({ data: await blob.arrayBuffer(), useSystemFonts: true })
        dispose.push(() => void task.destroy())
        task.onPassword = () => {
          void task.destroy()
        }
        const doc = await task.promise
        if (doc.numPages > 40) throw Error('Use a PDF with up to 40 pages.')
        for (let n = 1; n <= doc.numPages; n++) {
          pages.push({
            source,
            draw: async (canvas, size) => {
              const page = await doc.getPage(n)
              const rotation = (page.rotate + angle) % 360
              const base = page.getViewport({ scale: 1, rotation })
              const viewport = page.getViewport({
                scale: size / Math.max(base.width, base.height),
                rotation,
              })
              canvas.width = viewport.width
              canvas.height = viewport.height
              try {
                await page.render({ canvas, viewport }).promise
              } finally {
                page.cleanup()
              }
            },
            text: async () => {
              const content = await (await doc.getPage(n)).getTextContent()
              return content.items
                .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : ''))
                .join('')
            },
          })
        }
      } else {
        pages.push({
          source,
          draw: (canvas, size) =>
            enqueue(async () => {
              if (closed || !canvas.width) throw Error('Preview cancelled')
              await drawPhoto(blob, angle, canvas, size)
            }),
        })
      }
    }
    return {
      pages,
      close: () => {
        closed = true
        dispose.forEach((fn) => fn())
      },
    }
  } catch (e) {
    dispose.forEach((fn) => fn())
    throw e
  }
}

export type Doctor = {
  name: string
  qualification: string
  registration: string
  phones: string[]
}
export type Reading = {
  entries: Entry[]
  clinic: string
  address: string
  date: string
  kind: string
  doctors: Doctor[]
}

async function localWorker() {
  const { createWorker } = await import('tesseract.js')
  return createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js',
    corePath: '/ocr',
    langPath: '/ocr',
    workerBlobURL: false,
    cacheMethod: 'none',
    errorHandler: () => {},
  })
}

export async function findMasks(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const worker = await localWorker()
  const stop = () => {
    void worker.terminate()
  }
  signal.addEventListener('abort', stop)
  try {
    signal.throwIfAborted()
    const { PSM } = await import('tesseract.js')
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT })
    signal.throwIfAborted()
    const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false })
    signal.throwIfAborted()
    const words =
      data.blocks?.flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))) ?? []
    return suggestMasks(words, canvas.width, canvas.height)
  } finally {
    signal.removeEventListener('abort', stop)
    if (!signal.aborted) stop()
  }
}

// Flatten the reviewed pixels into a separate JPEG. Never send the source blob,
// extracted text, editable overlays or an unmasked fallback if encoding fails.
export async function reviewedImage(source: HTMLCanvasElement, masks: Box[]) {
  const canvas = document.createElement('canvas')
  let image: Blob | null
  try {
    if (!source.width || !source.height) throw Error('scan_image')
    canvas.width = source.width
    canvas.height = source.height
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw Error('scan_image')
    ctx.drawImage(source, 0, 0)
    ctx.fillStyle = '#000'
    for (const b of masks) {
      if (!(
        b.x1 > b.x0 &&
        b.y1 > b.y0 &&
        b.x0 >= 0 &&
        b.y0 >= 0 &&
        b.x1 <= canvas.width &&
        b.y1 <= canvas.height
      ))
        throw Error('invalid_mask')
      ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0)
    }
    const jpeg = (quality: number) =>
      new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
    image = await jpeg(0.92)
    const limit = 2 * 1024 * 1024
    if (image && image.size > limit) image = await jpeg(0.72)
    if (!image || image.size > limit || image.type !== 'image/jpeg') throw Error('scan_image')
  } finally {
    canvas.width = canvas.height = 0
  }
  return image
}

export async function readWithGroq(image: Blob, signal: AbortSignal): Promise<Reading> {
  signal.throwIfAborted()
  const reading = (await api('scan-document', 'POST', {
    image,
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  })) as Reading
  if (
    !reading ||
    !Array.isArray(reading.doctors) ||
    ![reading.clinic, reading.address, reading.kind, reading.date].every(
      (value) => typeof value === 'string' && value.length <= 160,
    ) ||
    (reading.kind && !kinds.includes(reading.kind)) ||
    reading.doctors.some(
      (item) =>
        !item ||
        typeof item.name !== 'string' ||
        typeof item.registration !== 'string' ||
        typeof item.qualification !== 'string' ||
        !Array.isArray(item.phones) ||
        !item.phones.every((phone) => typeof phone === 'string'),
    )
  )
    throw Error('scan_unavailable')
  return { ...reading, entries: cleanEntries(reading.entries) }
}

export async function scan(pages: Page[], status: (s: string) => void, signal: AbortSignal) {
  const texts: string[] = []
  let worker: import('tesseract.js').Worker | undefined
  const stop = () => {
    void worker?.terminate()
  }
  signal.addEventListener('abort', stop)
  try {
    for (const [i, page] of pages.entries()) {
      signal.throwIfAborted()
      status('Reading page ' + (i + 1) + ' of ' + pages.length + '…')
      let text = (await page.text?.()) || ''
      if (text.trim().length < 12) {
        const canvas = document.createElement('canvas')
        try {
          await page.draw(canvas, compactMode ? 1500 : 2000)
          signal.throwIfAborted()
          if (!worker) {
            worker = await localWorker()
          }
          signal.throwIfAborted()
          text = (await worker.recognize(canvas)).data.text
        } finally {
          canvas.width = canvas.height = 0
        }
      }
      texts.push(text)
    }
    return extract(texts)
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}
