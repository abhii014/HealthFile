const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
function dateOf(line) {
  const iso = line.match(/\b(20\d\d|19\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/)
  const numeric = line.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d\d|19\d\d)\b/)
  const named = line.match(/\b(\d{1,2})\s+([a-z]{3,9})[ ,]+(\d{4})\b/i)
  const american = line.match(/\b([a-z]{3,9})\s+(\d{1,2})[ ,]+(\d{4})\b/i)
  let y, m, d
  if (iso) [, y, m, d] = iso
  else if (numeric) {
    const [, a, b, c] = numeric
    if (+a <= 12 && +b <= 12 && +a !== +b) return '?'
    ;[y, m, d] = +a > 12 ? [c, b, a] : [c, a, b]
  } else if (named || american) {
    const [, a, b, c] = named || american
    y = c
    m = months.indexOf((named ? b : a).slice(0, 3).toLowerCase()) + 1
    d = named ? a : b
  } else return ''
  const value = [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-')
  return Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
    ? value
    : '?'
}

// Require the complete printed date. A two-digit year or ambiguous day/month needs review.
export function printedDate(raw) {
  if (
    typeof raw !== 'string' ||
    !/^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}\s+[a-z]{3,9}[ ,]+\d{4}|[a-z]{3,9}\s+\d{1,2}[ ,]+\d{4})$/i.test(
      raw,
    )
  )
    return ''
  const value = dateOf(raw)
  return value === '?' ? '' : value
}

export function extract(pages) {
  const found = new Map()
  const dates = new Set()
  pages.forEach((page, i) => {
    for (const source of page
      .split(/\n/)
      .map((s) => s.trim())
      .filter((s) => s.length && s.length <= 160)) {
      const add = (key, value) => {
        if (value && !found.has(key)) found.set(key, { key, value, source, page: i + 1 })
      }
      if (/\b(prescription|rx)\b/i.test(source)) add('kind', 'Prescription')
      else if (/\b(lab(oratory)? report|blood (test|count))\b/i.test(source)) add('kind', 'Lab report')
      else if (/\b(imaging|x-ray|ultrasound|mri)\b/i.test(source)) add('kind', 'Imaging')
      if (/^(?:doctor:\s*)?dr[. ]\s*[a-z]/i.test(source))
        add('doctor', source.replace(/^doctor:\s*/i, '').split(/[,|]/)[0])
      else if (/^(address\s*:|\d{1,5}\s+.*\b(road|street|avenue|lane|rd|st|ave)\b)/i.test(source))
        add('address', source.replace(/^address\s*:\s*/i, ''))
      else if (
        /\b(clinic|hospital|diagnostics|laboratory|medical (centre|center)|imaging (centre|center))\b/i.test(
          source,
        )
      )
        add('clinic', source.replace(/^(clinic|hospital|lab):\s*/i, ''))
      if (!/\b(birth|dob|next|follow.up|expiry)\b/i.test(source)) {
        const date = dateOf(source)
        if (date) {
          dates.add(date)
          add('date', date)
        }
        if ((source.match(/\d+[-/.]\d+[-/.]\d+/g) || []).length > 1) dates.add('?')
      }
    }
  })
  const ambiguous = dates.size > 1 || dates.has('?')
  if (ambiguous) found.delete('date')
  return { suggestions: [...found.values()], ambiguous }
}
