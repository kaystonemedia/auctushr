// Rate limits shared by every server instance, kept in the database
// (supabase/rate-limits.sql). Used for sign-in endpoints, where the in-memory
// limiter in lib/rate-limit.ts resets per instance and per deploy.
// Works in middleware (Edge) as well as route handlers: it only uses fetch.

export type SharedLimitResult = { allowed: boolean; hits: number; resetAt: number }

function serviceKey(): string | undefined {
  // Same rule as lib/supabase/admin.ts: the legacy NEXT_PUBLIC_ name is read by a
  // computed name so Next.js never copies its value into a bundle
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env[['NEXT', 'PUBLIC', 'SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_')]
}

/**
 * Counts one request in `bucket` and returns whether it is within `max` per
 * `windowSeconds`. If the database cannot be reached the request is allowed (and
 * logged), so an outage never locks everyone out of signing in.
 */
export async function sharedRateLimit(bucket: string, windowSeconds: number, max: number): Promise<SharedLimitResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = serviceKey()
  const fallback = { allowed: true, hits: 0, resetAt: Date.now() + windowSeconds * 1000 }
  if (!url || !key) return fallback

  try {
    const response = await fetch(`${url}/rest/v1/rpc/rate_limit_hit`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_bucket: bucket.slice(0, 200), p_window_seconds: windowSeconds, p_max: max }),
      cache: 'no-store',
    })
    if (!response.ok) {
      console.error('Shared rate limit unavailable:', response.status)
      return fallback
    }
    const rows = (await response.json()) as Array<{ allowed: boolean; hits: number; reset_at: string }>
    const row = rows?.[0]
    if (!row) return fallback
    return { allowed: row.allowed, hits: row.hits, resetAt: new Date(row.reset_at).getTime() }
  } catch (error) {
    console.error('Shared rate limit unavailable:', error instanceof Error ? error.message : 'unknown')
    return fallback
  }
}

export function tooManyRequests(resetAt: number) {
  const retryAfter = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
  return new Response(JSON.stringify({ error: 'Too many attempts. Please wait and try again.' }), {
    status: 429,
    headers: { 'Content-Type': 'application/json', 'Retry-After': String(retryAfter) },
  })
}
