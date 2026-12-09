import { test } from 'node:test'
import assert from 'node:assert/strict'
import { actionFromLegacySnapshot, applyWorkSessionAction, withLiveDurations } from '../lib/tools/work-session.ts'

const T0 = Date.UTC(2027, 0, 4, 9)
const MIN = 60_000

test('start, break, resume and stop are timed by the server clock', () => {
  let s = applyWorkSessionAction(null, { action: 'start', source: 'web' }, T0).session
  assert.equal(s.isMonitoring, true)
  assert.equal(s.sessionStart, new Date(T0).toISOString())
  s = applyWorkSessionAction(s, { action: 'break', source: 'desktop' }, T0 + 30 * MIN).session
  assert.equal(s.isOnBreak, true)
  s = applyWorkSessionAction(s, { action: 'resume', source: 'web' }, T0 + 45 * MIN).session
  assert.equal(s.breakDurationMs, 15 * MIN)
  s = applyWorkSessionAction(s, { action: 'stop', source: 'desktop' }, T0 + 60 * MIN).session
  assert.equal(s.isMonitoring, false)
  assert.equal(s.sessionDurationMs, 60 * MIN)
  assert.equal(s.version, 4)
})

test('a repeated action changes nothing, and a heartbeat never changes the status', () => {
  const s = applyWorkSessionAction(null, { action: 'start' }, T0).session
  const again = applyWorkSessionAction(s, { action: 'start' }, T0 + MIN)
  assert.equal(again.changed, false)
  assert.equal(again.session.sessionStart, s.sessionStart)
  const hb = applyWorkSessionAction(s, { action: 'heartbeat', idleDurationMs: 2 * MIN }, T0 + 5 * MIN)
  assert.equal(hb.session.isMonitoring, true)
  assert.equal(hb.session.idleDurationMs, 2 * MIN)
  const stopped = applyWorkSessionAction(s, { action: 'stop' }, T0 + MIN).session
  assert.equal(applyWorkSessionAction(stopped, { action: 'heartbeat', idleDurationMs: 5 }, T0 + 2 * MIN).session.isMonitoring, false)
})

test('both apps read the same live duration', () => {
  const s = applyWorkSessionAction(null, { action: 'start' }, T0).session
  assert.equal(withLiveDurations(s, T0 + 7 * MIN).sessionDurationMs, 7 * MIN)
})

test('an old desktop snapshot cannot restart a session the web app stopped', () => {
  const started = applyWorkSessionAction(null, { action: 'start', source: 'desktop' }, T0).session
  const stopped = applyWorkSessionAction(started, { action: 'stop', source: 'web' }, T0 + 10 * MIN).session
  // The old app's periodic save still says "working", for the session that was stopped
  const stale = { ...started, source: 'desktop' as const }
  assert.equal(actionFromLegacySnapshot(stopped, stale, T0 + 10.2 * MIN).action, 'heartbeat')
  // A session the old app starts later is a real start
  const fresh = { ...stale, sessionStart: new Date(T0 + 20 * MIN).toISOString() }
  assert.equal(actionFromLegacySnapshot(stopped, fresh, T0 + 20 * MIN).action, 'start')
})
