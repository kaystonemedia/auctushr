// Signs the desktop app in with the web app's login: gets a one-time code and
// opens the desktop app with it. The desktop app swaps the code for its own
// session, so no second browser tab or local callback is involved.
export async function openDesktopAppSignedIn(): Promise<void> {
  const res = await fetch('/api/auth/desktop-link', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || typeof data.code !== 'string') {
    throw new Error(data.error || 'Could not prepare the desktop sign-in')
  }
  window.location.href = `auctushr://auth/code?code=${encodeURIComponent(data.code)}`
}
