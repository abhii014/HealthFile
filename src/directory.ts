import type { Doc } from './api'

export type DoctorEntry = {
  key: string
  doctor: string
  clinic: string
  addresses: string[]
  records: Doc[]
}

const clean = (s: string) => s.trim().replace(/\s+/g, ' ')
const normalize = (s: string) => clean(s).normalize('NFC').toLowerCase().replaceAll('.', '')
const nameKey = (s: string) => normalize(s).replace(/^dr\s+/, '')

// Use exact names and clinics after light normalization. Never guess which clinic a
// record with no clinic belongs to, or use the doctor's name to match other profiles.
export function directory(records: Doc[]): DoctorEntry[] {
  const entries = new Map<string, DoctorEntry>()
  for (const record of records) {
    if (record.review || !record.doctor.trim()) continue
    const doctor = clean(record.doctor)
    const clinic = clean(record.clinic)
    const key = JSON.stringify([nameKey(doctor), normalize(clinic)])
    let entry = entries.get(key)
    if (!entry) {
      entry = { key, doctor, clinic, addresses: [], records: [] }
      entries.set(key, entry)
    }
    entry.records.push(record)
  }
  for (const entry of entries.values()) {
    entry.records.sort(
      (a, b) => b.date.localeCompare(a.date) || b.added.localeCompare(a.added) || b.created - a.created,
    )
    const latest = entry.records[0]
    entry.doctor = clean(latest.doctor)
    entry.clinic = clean(latest.clinic)
    const seen = new Set<string>()
    for (const record of entry.records) {
      const address = clean(record.address)
      const key = normalize(address)
      if (key && !seen.has(key)) {
        seen.add(key)
        entry.addresses.push(address)
      }
    }
  }
  return [...entries.values()]
}

export function findDoctors(entries: DoctorEntry[], query: string, recent: boolean) {
  const terms = nameKey(query).split(' ')
  return entries
    .filter((entry) => {
      const text = normalize([entry.doctor, entry.clinic, ...entry.addresses].join(' '))
      return terms.every((term) => text.includes(term))
    })
    .sort(
      (a, b) =>
        (recent ? b.records[0].date.localeCompare(a.records[0].date) : 0) ||
        nameKey(a.doctor).localeCompare(nameKey(b.doctor)) ||
        a.clinic.localeCompare(b.clinic),
    )
}
