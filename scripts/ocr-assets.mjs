import { mkdir, copyFile, readdir } from 'node:fs/promises'
export async function copyOcrAssets(outDir) {
  const dest = outDir + '/ocr/'
  await mkdir(dest, { recursive: true })
  await copyFile('node_modules/tesseract.js/dist/worker.min.js', dest + 'worker.min.js')
  await copyFile(
    'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
    dest + 'eng.traineddata.gz',
  )
  for (const file of await readdir('node_modules/tesseract.js-core')) {
    if (file.endsWith('-lstm.wasm.js'))
      await copyFile('node_modules/tesseract.js-core/' + file, dest + file)
  }
}
if (import.meta.main) await copyOcrAssets('dist')
