import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { applyWorkSessionAction, withLiveDurations, type StoredWorkSession } from '../lib/tools/work-session.ts'

// Runs the desktop app's real session-sync methods (electron/main.js) against the
// real server rules, with a fake desktop monitor and a fake API.
const mainSrc = fs.readFileSync(new URL('../electron/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function method(name: string) {
  const start = mainSrc.search(new RegExp(`\\n  (async )?${name}\\(`))
  assert.ok(start > 0, `missing ${name} in electron/main.js`)
  return mainSrc.slice(start, mainSrc.indexOf('\n  }\n', start) + 4)
}
const names = ['canSyncSession', 'localSessionAction', 'pushWorkSession', 'flushSessionAction', 'pollRemoteWorkSession', 'applyServerSession', 'sharedSessionStats']

function makeWorld() {
  let server: StoredWorkSession | null = null
  let now = Date.UTC(2027, 0, 4, 9)
  const data: Record<string, unknown> = {}
  const store = { get: (k: string) => data[k], set: (k: string, v: unknown) => { data[k] = v } }
  const Base = new Function('store', `return class {
    ${names.map(method).join('\n')}
  }`)(store)

  class FakeDesktop extends Base {
    isMonitoring = false
    isPaused = false
    authToken = 'token'
    userData = {}
    pendingSessionAction: string | null = null
    applyingServerSession = false
    online = true
    getSessionTimes() { return { idleTime: 0 } }
    startMonitoring(opts: { sessionStart?: string } = {}) {
      if (this.isMonitoring) return
      this.isMonitoring = true; this.isPaused = false
      store.set('sessionStartTime', opts.sessionStart || new Date(now).toISOString())
      this.pushWorkSession()
    }
    pauseMonitoring() {
      if (!this.isMonitoring) return
      this.isMonitoring = false; this.isPaused = true
      this.pushWorkSession()
    }
    stopMonitoring() {
      if (!this.isMonitoring && !this.isPaused) return
      this.isMonitoring = false; this.isPaused = false
      this.pushWorkSession()
    }
    async makeAPIRequest(_path: string, opts?: { method?: string; body?: { action: string; source: string } }) {
      if (!this.online) throw new Error('offline')
      if (opts?.method === 'POST' && opts.body) {
        server = applyWorkSessionAction(server, opts.body as never, now).session
      }
      return { session: server ? withLiveDurations(server, now) : null, serverTime: new Date(now).toISOString() }
    }
  }
  const web = (action: 'start' | 'break' | 'resume' | 'stop') => {
    server = applyWorkSessionAction(server, { action, source: 'web' }, now).session
  }
  return {
    desktop: new FakeDesktop(),
    web,
    server: () => server!,
    advance: (ms: number) => { now += ms },
    now: () => now,
    store,
  }
}

const tick = () => new Promise((r) => setImmediate(r))

test('the desktop follows start, break, resume and stop made in the web app', async () => {
  const w = makeWorld()
  w.web('start')
  await w.desktop.pollRemoteWorkSession()
  assert.equal(w.desktop.isMonitoring, true)
  assert.equal(w.store.get('sessionStartTime'), w.server().sessionStart, 'same start time, same timer')
  w.web('break')
  await w.desktop.pollRemoteWorkSession()
  assert.equal(w.desktop.isPaused, true)
  w.web('resume')
  await w.desktop.pollRemoteWorkSession()
  assert.equal(w.desktop.isMonitoring, true)
  w.web('stop')
  await w.desktop.pollRemoteWorkSession()
  assert.equal(w.desktop.isMonitoring || w.desktop.isPaused, false)
  assert.equal(w.server().isMonitoring, false, 'following the server never sends a change back')
})

test('the web app sees a break taken in the desktop app', async () => {
  const w = makeWorld()
  w.desktop.startMonitoring(); await tick()
  assert.equal(w.server().isMonitoring, true)
  w.desktop.pauseMonitoring(); await tick()
  assert.equal(w.server().isOnBreak, true)
})

test('a change made offline is sent first, not undone by the server', async () => {
  const w = makeWorld()
  w.web('start')
  await w.desktop.pollRemoteWorkSession()
  w.desktop.online = false
  w.desktop.stopMonitoring(); await tick()
  assert.equal(w.server().isMonitoring, true)
  w.desktop.online = true
  await w.desktop.pollRemoteWorkSession()
  assert.equal(w.server().isMonitoring, false)
  assert.equal(w.desktop.isMonitoring, false)
})

test('after a stop in the web app, the desktop shows the final numbers from the server', async () => {
  const w = makeWorld()
  w.web('start')
  await w.desktop.pollRemoteWorkSession()
  w.advance(11_000)
  w.web('stop')
  // The desktop learns about the stop a few seconds later
  w.advance(9_000)
  await w.desktop.pollRemoteWorkSession()
  const stats = w.desktop.sharedSessionStats(w.now())
  assert.equal(stats.sessionDuration, 11_000, 'same 11 seconds as the web app, not 20')
  assert.equal(w.desktop.isMonitoring, false)
})
