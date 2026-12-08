// Routes that set login cookies must only accept requests from this site's own pages.
// Another website could otherwise post its own tokens and sign the visitor into an
// account the other site controls (login CSRF).
export function isSameOriginRequest(request: Request): boolean {
  const contentType = request.headers.get('content-type') || ''
  // A cross-site form can only send form or text bodies without a CORS preflight
  if (!contentType.toLowerCase().startsWith('application/json')) return false

  const origin = request.headers.get('origin')
  // Browsers send Origin on cross-site POSTs; same-site tools without it are allowed
  if (!origin) return request.headers.get('sec-fetch-site') !== 'cross-site'

  const host = request.headers.get('x-forwarded-host') || request.headers.get('host')
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}
