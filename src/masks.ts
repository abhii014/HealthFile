export type Box = { x0: number; y0: number; x1: number; y1: number }
export type Word = { text: string; bbox: Box }

export function clipBox(a: Box, width: number, height: number): Box {
  return {
    x0: Math.max(0, Math.floor(Math.min(a.x0, a.x1))),
    y0: Math.max(0, Math.floor(Math.min(a.y0, a.y1))),
    x1: Math.min(width, Math.ceil(Math.max(a.x0, a.x1))),
    y1: Math.min(height, Math.ceil(Math.max(a.y0, a.y1))),
  }
}

// Use printed labels, never a guessed list of personal names. Cover an entire
// patient field, including space for handwriting that OCR may have skipped.
const patient =
  /\b(?:patient(?:['’]?s)?(?:\s*(?:name|id|no|address))?|pt\.?\s*(?:name|id|no)|guardian|parent|father|mother|d\.?o\.?b|date of birth|age|gender|sex|u\.?h\.?i\.?d|mrn|cr\s*no|opd\s*(?:no|id)|ipd\s*(?:no|id)|abha|aadh?aa?r|residential address|home address)\b/i
const personal = /^\s*(?:name|mr|mrs|miss|ms|master|baby|child)\b/i
const clinical =
  /\b(?:dr|doctor|consultant|physician|referr\w*|clinic|hospital|laboratory|pharmacy|medicine|drug|test\s+name|lab|centre|center|diagnostics|surgeon)\b/i
const contact =
  /(?:\+?91[\s.-]*)?[6-9](?:[\s().-]*\d){9}\b|\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|@|\b(?:mobile|mob|e-?mail|whatsapp|phone|contact|tel)\b/i

export function suggestMasks(words: Word[], width: number, height: number): Box[] {
  // Sparse OCR can split a label and its value into separate blocks on the same row.
  const rows: { y: number; h: number; words: Word[] }[] = []
  for (const word of words.filter((w) => w.text.trim()).sort((a, b) => a.bbox.y0 - b.bbox.y0)) {
    const b = word.bbox
    const y = (b.y0 + b.y1) / 2,
      h = b.y1 - b.y0
    if (h <= 0 || b.x1 <= b.x0) continue
    const row = rows.find((r) => Math.abs(r.y - y) < Math.max(3, Math.min(h, r.h) * 0.6))
    if (row) row.words.push(word)
    else rows.push({ y, h, words: [word] })
  }
  const boxes: Box[] = []
  let lastPatientLine = -Infinity
  for (const row of rows) {
    const sorted = row.words.sort((a, b) => a.bbox.x0 - b.bbox.x0)
    const text = sorted.map((w) => w.text).join(' ')
    const clinic = clinical.exec(text)
    if (clinic) lastPatientLine = -Infinity
    const address = row.y - lastPatientLine < 4 * row.h && /^\s*(?:address|addr)\b/i.test(text)
    const hit = patient.exec(text) || (!clinic && personal.exec(text))
    const phone = contact.exec(text)
    if (!hit && !phone && !address) continue
    if (hit || address) lastPatientLine = row.y
    // Separate adjacent fields such as "Dr. Singh   Patient: Alex".
    const first = Math.min(hit ? hit.index : Infinity, phone?.index ?? Infinity)
    const start = clinic && clinic.index < first ? text.slice(0, first).split(' ').length - 1 : 0
    const stop =
      clinic && clinic.index > first && !contact.test(text.slice(clinic.index))
        ? text.slice(0, clinic.index).split(' ').length - 1
        : sorted.length
    const group = sorted.slice(start, stop)
    if (!group.length) continue
    const y0 = Math.min(...group.map((w) => w.bbox.y0))
    const y1 = Math.max(...group.map((w) => w.bbox.y1))
    const pad = Math.max(5, Math.ceil((y1 - y0) * 0.32))
    const x0 = group[0].bbox.x0
    const end = Math.max(...group.map((w) => w.bbox.x1))
    const extend = (hit || address) && !clinic && (group.length <= 2 || end - x0 < width * 0.32)
    boxes.push(
      clipBox(
        { x0: x0 - pad, y0: y0 - pad, x1: extend ? width : end + pad, y1: y1 + pad },
        width,
        height,
      ),
    )
  }
  return boxes
}
