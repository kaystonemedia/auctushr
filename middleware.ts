import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { getClientIP, rateLimit } from '@/lib/rate-limit'
import { sharedRateLimit, tooManyRequests } from '@/lib/rate-limit-shared'

// Add paths that don't require authentication
const publicPaths = [
  "/auth/sign-in",
  "/auth/sign-up",
  "/api/auth",
  "/_next",
  "/favicon.ico",
  "/images",
  "/assets",
  "/unauthorized",
  "/api/webhook",
  "/api/health",
  "/api/status"
]

// Sign-in endpoints that can be used to guess passwords or invite codes. Their limit
// is shared by every server instance (kept in the database), unlike the in-memory
// limits below which reset per instance.
const SIGN_IN_ENDPOINTS = [
  "/api/auth/login",
  "/api/auth/first-time-password",
  "/api/auth/forgot-password",
  "/api/auth/change-password",
  "/api/auth/register",
  "/api/auth/session",
  "/api/auth/preflight",
  // One-time desktop sign-in codes
  "/api/auth/desktop-exchange",
]

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (request.method !== 'GET' && SIGN_IN_ENDPOINTS.includes(pathname)) {
    const limit = await sharedRateLimit(`auth-ip:${getClientIP(request)}`, 60, 10)
    if (!limit.allowed) {
      return tooManyRequests(limit.resetAt)
    }
  }


  if (pathname === '/test-chunk' || pathname.startsWith('/test-chunk/')) {
    return NextResponse.redirect(new URL('/dashboard', request.url))
  }

  // Rate limit API routes (especially public ones)
  if (pathname.startsWith('/api/')) {
    const ip = getClientIP(request)
    // Strict per-IP limit only where passwords or invite codes can be guessed.
    // Session reads such as /api/auth/me and /api/auth/token are counted per login
    // below: under a 20-a-minute limit shared by the whole office they were refused
    // right after a correct password, and the sign-in page said "No account found".
    if (SIGN_IN_ENDPOINTS.includes(pathname) || pathname.startsWith('/api/webhook/')) {
      const rateLimitResponse = await rateLimit({
        windowMs: 60000, // 1 minute
        maxRequests: 20, // 20 requests per minute for auth/webhooks
        identifier: `auth:${ip}`,
      })(request)
      if (rateLimitResponse) {
        return rateLimitResponse
      }
    } else {
      // Signed-in calls are counted per login, not per IP: a whole office shares
      // one IP, and every open page and desktop app polls every 10-20 seconds, so
      // a per-IP limit of 60 a minute refused the team's sync calls (failed team
      // attendance, desktop and web sessions drifting apart).
      const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
      const token = bearer || request.cookies.get('sb-access-token')?.value
      const limits = token
        ? [
            // The token's signature part identifies the login without storing it whole
            { identifier: `user:${token.slice(-43)}`, maxRequests: 300 },
            // Ceiling per IP, so made-up tokens cannot get around the limit
            { identifier: `ip:${ip}`, maxRequests: 1200 },
          ]
        : [{ identifier: `anon:${ip}`, maxRequests: 60 }]
      for (const limit of limits) {
        const rateLimitResponse = await rateLimit({ windowMs: 60000, ...limit })(request)
        if (rateLimitResponse) {
          return rateLimitResponse
        }
      }
    }
  }

  // Allow access to public paths
  if (publicPaths.some(path => pathname.startsWith(path))) {
    // If user has a session cookie and tries to access auth pages, redirect to dashboard
    const token = request.cookies.get('sb-access-token')?.value
    if (token && pathname.startsWith('/auth/')) {
      // Instead of verifying the token here, we'll let the client handle it
      // The client will redirect to dashboard if the token is valid
      return NextResponse.next()
    }
    return NextResponse.next()
  }

  // API routes should never be redirected to the sign-in page. Allow them to
  // pass through so route handlers can return JSON 401/403 responses via the
  // `requireRole`/`authenticateRequest` helpers.
  if (pathname.startsWith('/api/')) {
    return NextResponse.next()
  }

  // Check for session cookie
  const token = request.cookies.get('sb-access-token')?.value

  // If no session cookie, redirect to sign-in
  if (!token) {
    console.log('No session cookie found, redirecting to sign-in')
    const signInUrl = new URL('/auth/sign-in', request.url)
    signInUrl.searchParams.set('callbackUrl', pathname)
    return NextResponse.redirect(signInUrl)
  }

  // Let the client handle role-based access
  // The client will redirect to unauthorized if needed
  return NextResponse.next()
}

// Configure which routes to run middleware on
export const config = {
  matcher: [
    /*
     * Match all request paths including API routes
     * Exclude static files and images
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
}


