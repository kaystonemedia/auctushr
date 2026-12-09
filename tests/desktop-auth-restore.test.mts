import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { restoreStoredAuth } = require('../electron/supabase-session.js')

const jwt = (expMs: number) =>
  `x.${Buffer.from(JSON.stringify({ exp: Math.floor(expMs / 1000) })).toString('base64url')}.y`

function makeStore(data: Record<string, unknown>) {
  return {
    data,
    get: (k: string) => data[k],
    set: (k: string, v: unknown) => { data[k] = v },
    delete: (k: string) => { delete data[k] },
  }
}
const user = { id: 'u1', email: 'person@example.com' }

test('an expired saved login with no way to renew it is not restored', () => {
  const stamp = Date.now() - 2 * 3600_000
  const store = makeStore({ webAppAuthData: { token: jwt(Date.now() - 3600_000), user }, webAppAuthTimestamp: stamp })
  const monitor: Record<string, unknown> = {}
  assert.equal(restoreStoredAuth(monitor, store), false)
  assert.equal(monitor.authToken, undefined)
})

test('a valid saved login is restored without looking newly signed in', () => {
  const stamp = Date.now() - 2 * 3600_000
  const token = jwt(Date.now() + 3600_000)
  const store = makeStore({ webAppAuthData: { token, user }, webAppAuthTimestamp: stamp })
  const monitor: Record<string, unknown> = {}
  assert.equal(restoreStoredAuth(monitor, store), true)
  assert.equal(monitor.authToken, token)
  assert.equal(store.data.webAppAuthTimestamp, stamp)
})

test('an expired login is restored when it can be renewed', () => {
  const store = makeStore({ authToken: jwt(Date.now() - 3600_000), authUser: user, authRefreshToken: 'r' })
  assert.equal(restoreStoredAuth({}, store), true)
})
