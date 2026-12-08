import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sharedRateLimit, tooManyRequests } from '../lib/rate-limit-shared.ts'

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key'

test('calls the database counter and reports a hit over the limit', async (t) => {
  let call: { url: string; init: RequestInit } | undefined
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    call = { url, init }
    return new Response(JSON.stringify([{ allowed: false, hits: 11, reset_at: new Date(Date.now() + 30000).toISOString() }]))
  })
  const result = await sharedRateLimit('auth-ip:1.2.3.4', 60, 10)
  assert.equal(result.allowed, false)
  assert.equal(call!.url, 'https://example.supabase.co/rest/v1/rpc/rate_limit_hit')
  assert.deepEqual(JSON.parse(String(call!.init.body)), { p_bucket: 'auth-ip:1.2.3.4', p_window_seconds: 60, p_max: 10 })
  const response = tooManyRequests(result.resetAt)
  assert.equal(response.status, 429)
  assert.ok(Number(response.headers.get('Retry-After')) >= 29)
})

test('allows the request when the database cannot be reached (never locks everyone out)', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('network down') })
  assert.equal((await sharedRateLimit('b', 60, 10)).allowed, true)
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 404 }))
  assert.equal((await sharedRateLimit('b', 60, 10)).allowed, true)
})
