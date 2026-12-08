import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { computeFocusLevel, computeProductivityScore } from '../lib/tools/format.ts'

// The desktop app (electron/main.js) and the web app must show the same
// Productivity and Focus Level for the same session.
const mainSrc = fs.readFileSync(new URL('../electron/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function method(name: string) {
  const start = mainSrc.indexOf(`\n  ${name}(`)
  assert.ok(start > 0, `missing ${name} in electron/main.js`)
  return mainSrc.slice(start, mainSrc.indexOf('\n  }\n', start) + 4)
}
const IDLE_THRESHOLD_MS = Number(/const IDLE_THRESHOLD_MS = ([^;]+);/.exec(mainSrc)![1].split('*').reduce((a, b) => a * Number(b), 1))
const store = { data: {} as Record<string, unknown>, get(k: string) { return this.data[k] }, set(k: string, v: unknown) { this.data[k] = v } }
const Desktop = new Function('store', 'IDLE_THRESHOLD_MS', `return class {
  ${method('markActivity')}
  ${method('getSessionTimes')}
  ${method('calculateSessionScores')}
}`)(store, IDLE_THRESHOLD_MS)

test('desktop and web give the same scores for the same session', () => {
  const desktop = new Desktop()
  let checked = 0
  for (let total = 0; total <= 4 * 3600000; total += 7 * 60000 + 13000) {
    for (let ratio = 0; ratio <= 1.0001; ratio += 0.05) {
      const active = Math.round(total * ratio)
      const d = desktop.calculateSessionScores(total, active)
      assert.equal(computeProductivityScore(active, total), d.productivityScore, `productivity ${active}/${total}`)
      assert.equal(computeFocusLevel(active, total), d.focusLevel, `focus ${active}/${total}`)
      checked++
    }
  }
  assert.ok(checked > 500)
})

test('desktop idle time: a long gap counts once, in full, and pause counts as idle', () => {
  const MIN = 60000
  const t0 = Date.UTC(2027, 0, 4, 9)
  const m = new Desktop()
  store.set('sessionStartTime', new Date(t0).toISOString())
  Object.assign(m, { isMonitoring: true, isPaused: false, pausedAt: null, lastActivity: t0, cumulativeIdleTime: 0 })
  m.markActivity(t0 + 0.5 * MIN)
  assert.equal(m.getSessionTimes(t0 + 0.6 * MIN).idleTime, 0)
  assert.equal(m.getSessionTimes(t0 + 5.5 * MIN).idleTime, 5 * MIN)
  m.markActivity(t0 + 5.5 * MIN)
  assert.equal(m.getSessionTimes(t0 + 5.6 * MIN).idleTime, 5 * MIN)
  m.isMonitoring = false; m.isPaused = true; m.pausedAt = new Date(t0 + 10 * MIN).toISOString()
  assert.equal(m.getSessionTimes(t0 + 15 * MIN).idleTime, 10 * MIN)
})
