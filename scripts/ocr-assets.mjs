import { mkdir, copyFile, readdir } from 'node:fs/promises'
await mkdir('dist/ocr', { recursive: true })
await copyFile('node_modules/tesseract.js/dist/worker.min.js', 'dist/ocr/worker.min.js')
await copyFile(
  'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'dist/ocr/eng.traineddata.gz',
)
for (const file of await readdir('node_modules/tesseract.js-core')) {
  if (file.endsWith('-lstm.wasm.js'))
    await copyFile('node_modules/tesseract.js-core/' + file, 'dist/ocr/' + file)
}
