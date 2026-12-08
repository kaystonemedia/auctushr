import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leaveRequestSchema } from '../lib/leave-request-schema.ts'

test('accepts the dates the leave form sends', () => {
  assert.equal(leaveRequestSchema.safeParse({ type: 'annual', startDate: '2027-01-05', endDate: '2027-01-06' }).success, true)
  assert.equal(leaveRequestSchema.safeParse({ type: 'sick', startDate: '2027-01-05T00:00:00.000Z', endDate: '2027-01-06T00:00:00.000Z', reason: 'flu' }).success, true)
})

test('rejects unreadable dates and unknown leave types (shown in notifications)', () => {
  const bad = [
    { type: 'annual', startDate: 'not-a-date', endDate: '2027-01-06' },
    { type: '<img src=x onerror=alert(1)>', startDate: '2027-01-05', endDate: '2027-01-06' },
    { type: 'constructor', startDate: '2027-01-05', endDate: '2027-01-06' },
    { type: 'annual' },
  ]
  for (const body of bad) assert.equal(leaveRequestSchema.safeParse(body).success, false, JSON.stringify(body))
})
