/**
 * Supabase session helpers for the Electron main process.
 * Replaces legacy Firebase auth storage and normalizes user payloads.
 */

function migrateLegacyStore(store) {
  const legacyUser = store.get('firebaseUser')
  if (legacyUser && !store.get('authUser')) {
    store.set('authUser', legacyUser)
  }
}

function normalizeUser(userData, token) {
  const uid = userData?.uid || userData?.id || null
  return {
    uid,
    id: uid,
    email: userData?.email || '',
    name: userData?.name || userData?.email || 'User',
    role: userData?.role || 'employee',
    department: userData?.department ?? null,
    managerId: userData?.managerId ?? null,
    token: token || userData?.token || null
  }
}

// Expiry of a Supabase access token (a JWT), in ms; null when it cannot be read
function tokenExpiry(token) {
  try {
    const payload = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'))
    return payload.exp ? payload.exp * 1000 : null
  } catch (_) {
    return null
  }
}

// A saved login is only usable if its token is still valid or can be renewed
function isUsableToken(token, store) {
  const expiresAt = tokenExpiry(token)
  return !expiresAt || expiresAt > Date.now() || Boolean(store.get('authRefreshToken'))
}

function applyAuthSession(monitor, token, userData, store, options = {}) {
  if (!token || !userData) {
    return false
  }

  const normalized = normalizeUser(userData, token)
  monitor.authUser = normalized
  monitor.authToken = token
  monitor.userData = normalized
  monitor.authExpiredHandled = false

  store.set('authUser', normalized)
  store.set('authToken', token)
  store.set('userData', normalized)
  store.set('webAppAuthData', { token, user: normalized })
  // Restoring a saved login must not make it look newly signed in; that kept an
  // expired token alive forever, so every sync call failed while the app said
  // "Authenticated"
  if (!options.restoring || !store.get('webAppAuthTimestamp')) {
    store.set('webAppAuthTimestamp', Date.now())
  }
  store.set('offlineMode', false)
  store.delete('firebaseUser')

  monitor.safeSendToMainWindow?.('auth-state-changed', {
    authenticated: true,
    user: normalized,
    offline: false
  })

  return true
}

function restoreStoredAuth(monitor, store) {
  migrateLegacyStore(store)

  const webAppAuth = store.get('webAppAuthData')
  const webAppTimestamp = store.get('webAppAuthTimestamp')
  if (webAppAuth?.token && webAppAuth?.user && webAppTimestamp) {
    const age = Date.now() - webAppTimestamp
    if (age < 24 * 60 * 60 * 1000 && isUsableToken(webAppAuth.token, store)) {
      return applyAuthSession(monitor, webAppAuth.token, webAppAuth.user, store, { restoring: true })
    }
    store.delete('webAppAuthData')
    store.delete('webAppAuthTimestamp')
  }

  const token = store.get('authToken')
  const user = store.get('authUser') || store.get('userData')
  if (token && user && isUsableToken(token, store)) {
    return applyAuthSession(monitor, token, user, store, { restoring: true })
  }

  return false
}

module.exports = {
  migrateLegacyStore,
  normalizeUser,
  applyAuthSession,
  restoreStoredAuth,
  tokenExpiry
}
