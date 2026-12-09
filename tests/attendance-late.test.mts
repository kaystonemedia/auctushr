import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkInLateness } from '../lib/attendance-late.ts'

const settings = {
  workingHours: { start: '09:00' },
  allowedLateMinutes: 15,
  requiredCheckInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
}
// Monday 4 January 2027
const at = (utc: string) => new Date(`2027-01-04T${utc}Z`)

test('early and on-time check-ins are not late, in the employee time zone', () => {
  // 08:50 in Karachi (UTC+5) is 03:50 UTC
  assert.deepEqual(checkInLateness(at('03:50:00'), 'Asia/Karachi', settings), { late: false, lateMinutes: 0 })
  // 09:10 is inside the 15-minute allowance
  assert.equal(checkInLateness(at('04:10:00'), 'Asia/Karachi', settings).late, false)
})

test('a check-in past the allowance is late by the right number of minutes', () => {
  // 09:40 in Karachi
  assert.deepEqual(checkInLateness(at('04:40:00'), 'Asia/Karachi', settings), { late: true, lateMinutes: 40 })
  // The same instant is 04:40 in Accra (UTC+0): early there
  assert.equal(checkInLateness(at('04:40:00'), 'Africa/Accra', settings).late, false)
})

test('days off, missing settings and unknown time zones are never late', () => {
  // Saturday 9 January 2027, 12:00 in Karachi
  assert.equal(checkInLateness(new Date('2027-01-09T07:00:00Z'), 'Asia/Karachi', settings).late, false)
  assert.equal(checkInLateness(at('07:00:00'), 'Asia/Karachi', {}).late, false)
  assert.equal(checkInLateness(at('07:00:00'), 'Not/AZone', settings).late, false)
  assert.equal(checkInLateness(at('07:00:00'), undefined, settings).late, false)
})
