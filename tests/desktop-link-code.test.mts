import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

// Runs the desktop app's real signInWithLinkCode (electron/main.js) with a fake
// server and a fake confirmation dialog.
const src = fs.readFileSync(new URL('../electron/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const start = src.indexOf('\n  async signInWithLinkCode(')
assert.ok(start > 0, 'signInWithLinkCode missing from electron/main.js')
const body = src.slice(start, src.indexOf('\n  }\n', start) + 4)

function makeDesktop(opts: { signedInAs?: string; dialogChoice?: number; serverError?: boolean }) {
  const calls = { dialogs: 0, signedIn: [] as unknown[][], errors: [] as string[] }
  const dialog = { showMessageBox: async () => { calls.dialogs++; return { response: opts.dialogChoice ?? 0 } } }
  const Base = new Function('dialog', `return class { ${body} }`)(dialog)
  class Fake extends Base {
    authUser = opts.signedInAs ? { email: opts.signedInAs } : null
    mainWindow = null
    async sendAPIRequest(path: string, o: { body: { code: string } }) {
      assert.equal(path, '/api/auth/desktop-exchange')
      if (opts.serverError) throw new Error('API Error: 400 - This sign-in link has expired.')
      return { accessToken: 'a', refreshToken: 'r', user: { email: 'person@example.com', code: o.body.code } }
    }
    handleOAuthSuccess(...args: unknown[]) { calls.signedIn.push(args) }
    showAuthError(message: string) { calls.errors.push(message) }
  }
  return { desktop: new Fake(), calls }
}

test('a signed-out app asks once, then signs in with the refresh token', async () => {
  const { desktop, calls } = makeDesktop({})
  await desktop.signInWithLinkCode('code-1')
  assert.equal(calls.dialogs, 1)
  assert.equal(calls.signedIn.length, 1)
  assert.equal(calls.signedIn[0][2], 'r')
})

test('the same account signs in again without asking', async () => {
  const { desktop, calls } = makeDesktop({ signedInAs: 'person@example.com' })
  await desktop.signInWithLinkCode('code-1')
  assert.equal(calls.dialogs, 0)
  assert.equal(calls.signedIn.length, 1)
})

test('cancelling the account switch keeps the current login', async () => {
  const { desktop, calls } = makeDesktop({ signedInAs: 'someone@else.com', dialogChoice: 1 })
  await desktop.signInWithLinkCode('code-1')
  assert.equal(calls.signedIn.length, 0)
})

test('an expired code shows the reason', async () => {
  const { desktop, calls } = makeDesktop({ serverError: true })
  await desktop.signInWithLinkCode('code-1')
  assert.equal(calls.signedIn.length, 0)
  assert.match(calls.errors[0], /expired/)
})
