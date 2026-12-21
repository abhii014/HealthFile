export const fields = {
  medicine: {
    name: 'Medicine name',
    dosage: 'Dosage',
    timing: 'Timing',
    food: 'Food instructions',
    duration: 'Duration',
  },
  lab: { name: 'Test name', value: 'Result', unit: 'Unit', range: 'Reference range' },
} as const

export type Entry = {
  kind: keyof typeof fields
  name: string
  [field: string]: string
}

export function cleanEntries(value: unknown): Entry[] {
  if (!Array.isArray(value)) return []
  const entries: Entry[] = []
  for (const row of value.slice(0, 50)) {
    if (row?.kind !== 'medicine' && row?.kind !== 'lab') continue
    const entry: Entry = { kind: row.kind, name: '' }
    for (const key of Object.keys(fields[entry.kind])) {
      const text = row[key]
      entry[key] = typeof text === 'string' && text.length <= 100 ? text.trim() : ''
    }
    if (entry.name && (entry.kind === 'medicine' || entry.value)) entries.push(entry)
  }
  return entries
}

export const sameEntry = (a: Entry, b: Entry) =>
  a.kind === b.kind &&
  Object.keys(fields[a.kind]).every((k) => (a[k] ?? '').trim() === (b[k] ?? '').trim())
