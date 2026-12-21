import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanEntries, sameEntry } from '../src/entries.ts'

test('old medicine entries and lab results survive the addition of food instructions', () => {
  const old = { kind: 'medicine', name: 'Sample A', dosage: '', timing: 'Morning', duration: '' }
  const [medicine, lab] = cleanEntries([
    old,
    { kind: 'lab', name: 'Sample marker', value: '1', food: 'After food' },
  ])
  assert.equal(medicine.food, '')
  assert.equal(sameEntry(old, medicine), true)
  assert.equal(sameEntry(old, { ...medicine, food: 'Before breakfast' }), false)
  assert.equal('food' in lab, false)
})
