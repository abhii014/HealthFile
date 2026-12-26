import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clipBox, suggestMasks } from '../src/masks.ts'

function row(s, y = 20) {
  return s
    .split(' ')
    .map((text, i) => ({ text, bbox: { x0: 10 + i * 80, y0: y, x1: 74 + i * 80, y1: y + 20 } }))
}
const boxes = (...words) => suggestMasks(words.flat(), 800, 600)

test('Protect printed personal fields and keep clinical labels visible', () => {
  for (const line of [
    'Dr. Mrs. A. Rao',
    'Clinic Name: Test Clinic',
    'Address: 1 Example Road',
    'Medicine name',
    'Date: 22/11/2026',
    'Vitamin D 1000 IU',
  ]) {
    assert.equal(boxes(row(line)).length, 0, line)
  }
  for (const line of [
    'Name: Test',
    'Patient Name: Example',
    'Pt. Name: Test',
    'Patient ID 12',
    'DOB 06-04-97',
    'Age: 62',
    'Sex: M',
    'UHID: 342',
    'ABHA No: 456',
    'MRN: 42',
    'OPD No: 88',
    '+91 91234 56789',
    'fake@example.test',
    '1234 5678 9012',
    'Guardian: Sample',
    'Home address: Example',
  ]) {
    assert.equal(boxes(row(line)).length, 1, line)
  }
  assert.equal(boxes(row('Patient: Alex'), row('Address: 12 Road', 60)).length, 2)
  assert.equal(boxes(row('Name:'))[0].x1, 800)
  assert.deepEqual(boxes([]), [])
})

test('Respect adjacent doctor and patient columns regardless of OCR block order', () => {
  const [first] = boxes(row('Dr. Singh Patient: Alex').reverse())
  assert(first.x0 > 154 && first.x0 <= 170 && first.x1 >= 314)
  const [second] = boxes(row('Patient: Alex Dr. Singh'))
  assert(second.x0 <= 10 && second.x1 >= 154 && second.x1 < 170)
})
test('Reverse drags are clipped at page edges and rounded outward', () => {
  assert.deepEqual(clipBox({ x0: 91.3, y0: 110, x1: -6, y1: 0.8 }, 100, 100), {
    x0: 0,
    y0: 0,
    x1: 92,
    y1: 100,
  })
})
