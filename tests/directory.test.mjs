import test from 'node:test'
import assert from 'node:assert/strict'
import { directory, findDoctors } from '../src/directory.ts'

const base = {
  doctor: 'Dr. Anjali S. Joshi',
  clinic: 'River Clinic',
  address: '12 Hill Rd.',
  date: '2026-01-15',
  added: '2026-01-16',
  created: 1,
  review: false,
}

test('only confirmed records with a named doctor contribute to the directory', () => {
  assert.deepEqual(
    directory([
      { ...base, review: true },
      { ...base, doctor: '   ' },
    ]),
    [],
  )
})

test('matches initials, honorifics, whitespace and case but separates different or missing clinics', () => {
  const entries = directory([
    base,
    { ...base, doctor: ' anjali  s joshi ', clinic: 'RIVER clinic', address: '12 hill rd' },
    { ...base, clinic: '' },
    { ...base, clinic: 'Park Clinic' },
    { ...base, doctor: 'Anjali K Joshi' },
  ])
  assert.equal(entries.length, 4)
  assert.equal(entries[0].records.length, 2)
  assert.deepEqual(entries[0].addresses, ['12 Hill Rd.'])
  assert.deepEqual(findDoctors(entries, 'DR. joshi park', false), [entries[2]])
})

test('searches previous addresses and lists dated records before unknown dates', () => {
  const latest = { ...base, address: 'Old Town', date: '2026-03-01' }
  const undated = { ...base, address: '', date: '', added: '2026-07-01' }
  const [entry] = directory([undated, base, latest])
  assert.deepEqual(entry.records, [latest, base, undated])
  assert.deepEqual(entry.addresses, ['Old Town', '12 Hill Rd.'])
  assert.deepEqual(findDoctors([entry], 'hill river joshi', true), [entry])
})

test('can sort by doctor name or by latest document', () => {
  const entries = directory([
    base,
    { ...base, doctor: 'Dr. Amy', date: '' },
    { ...base, doctor: 'Zara', date: '2026-05-01' },
  ])
  assert.deepEqual(findDoctors(entries, '', false), [entries[1], entries[0], entries[2]])
  assert.deepEqual(findDoctors(entries, '', true), [entries[2], entries[0], entries[1]])
})
