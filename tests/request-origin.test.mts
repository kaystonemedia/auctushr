import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isSameOriginRequest } from '../lib/request-origin.ts'

const req = (headers: Record<string, string>) =>
  new Request('https://www.auctushr.com/api/auth/login', { method: 'POST', headers: { host: 'www.auctushr.com', ...headers } })

test('accepts JSON posts from the site itself', () => {
  assert.equal(isSameOriginRequest(req({ 'content-type': 'application/json', origin: 'https://www.auctushr.com' })), true)
  assert.equal(isSameOriginRequest(req({ 'content-type': 'application/json; charset=utf-8' })), true)
})

test('refuses cross-site posts and form or text bodies (login CSRF)', () => {
  assert.equal(isSameOriginRequest(req({ 'content-type': 'application/json', origin: 'https://evil.example' })), false)
  assert.equal(isSameOriginRequest(req({ 'content-type': 'text/plain', origin: 'https://www.auctushr.com' })), false)
  assert.equal(isSameOriginRequest(req({ 'content-type': 'application/x-www-form-urlencoded' })), false)
  assert.equal(isSameOriginRequest(req({ 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' })), false)
})
