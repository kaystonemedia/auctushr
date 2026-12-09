import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localDateString } from '../lib/attendance-date.ts'

test('a check-in after midnight in Pakistan belongs to the new local day', () => {
  // 02:30 on 5 January in Karachi is 21:30 UTC on 4 January
  const at = new Date('2027-01-04T21:30:00Z')
  assert.equal(localDateString(at, 'Asia/Karachi'), '2027-01-05')
  assert.equal(localDateString(at, 'Africa/Accra'), '2027-01-04')
})

test('no or unknown time zone uses the UTC date', () => {
  const at = new Date('2027-01-04T21:30:00Z')
  assert.equal(localDateString(at), '2027-01-04')
  assert.equal(localDateString(at, 'Not/AZone'), '2027-01-04')
})
