import { extract } from './extract.mjs'
export type Source = { blob: Blob; angle: number }
export type Page = {
  draw: (canvas: HTMLCanvasElement, size: number) => Promise<void>
  text?: () => Promise<string>
  source: number
}
export async function readPages(files: Source[]) {
  const pages: Page[] = []
  const dispose: Array<() => void> = []
  try {
    for (const [source, { blob, angle }] of files.entries()) {
      if (blob.type === 'application/pdf') {
        const pdf = await import('pdfjs-dist')
        pdf.GlobalWorkerOptions.workerSrc = (
          await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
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
              await page.render({ canvas, viewport }).promise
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
        const image = await createImageBitmap(blob)
        dispose.push(() => image.close())
        pages.push({
          source,
          draw: async (canvas, size) => {
            const scale = Math.min(1, size / Math.max(image.width, image.height))
            const w = image.width * scale,
              h = image.height * scale
            canvas.width = angle % 180 ? h : w
            canvas.height = angle % 180 ? w : h
            const ctx = canvas.getContext('2d')!
            ctx.fillStyle = 'white'
            ctx.fillRect(0, 0, canvas.width, canvas.height)
            ctx.translate(canvas.width / 2, canvas.height / 2)
            ctx.rotate((angle * Math.PI) / 180)
            ctx.drawImage(image, -w / 2, -h / 2, w, h)
          },
        })
      }
    }
    return { pages, close: () => dispose.forEach((fn) => fn()) }
  } catch (e) {
    dispose.forEach((fn) => fn())
    throw e
  }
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
        await page.draw(canvas, 2000)
        if (!worker) {
          const { createWorker } = await import('tesseract.js')
          worker = await createWorker('eng', 1, {
            workerPath: '/ocr/worker.min.js',
            corePath: '/ocr',
            langPath: '/ocr',
            workerBlobURL: false,
            cacheMethod: 'none',
            errorHandler: () => {},
          })
        }
        signal.throwIfAborted()
        text = (await worker.recognize(canvas)).data.text
      }
      texts.push(text)
    }
    return extract(texts)
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}
