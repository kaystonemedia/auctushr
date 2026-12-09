import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { consumeDesktopLinkCode, createDesktopSession } from '@/lib/desktop-auth'

const cookieOptions = (maxAge: number) => ({
  maxAge,
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
})

// "Open Dashboard" from the desktop app: a one-time code (60 seconds, single use)
// signs this browser in, the way Slack and Teams open the web app from the
// desktop app. A browser that is already signed in keeps its own login.
export async function GET(request: NextRequest) {
  const dashboard = new URL('/dashboard', request.url)
  const signIn = new URL('/auth/sign-in', request.url)
  try {
    const code = request.nextUrl.searchParams.get('code') || ''
    const authUser = code ? await consumeDesktopLinkCode(code, 'web') : null

    const existing = request.cookies.get('sb-access-token')?.value
    if (existing) {
      const { data } = await supabaseAdmin.auth.getUser(existing)
      if (data?.user) return NextResponse.redirect(dashboard)
    }

    if (!authUser?.email) return NextResponse.redirect(signIn)

    // The browser gets its own session; the desktop app's login is not shared
    const session = await createDesktopSession(authUser.email)
    if (!session) return NextResponse.redirect(signIn)

    const response = NextResponse.redirect(dashboard)
    response.cookies.set('sb-access-token', session.access_token, cookieOptions(session.expires_in || 60 * 60))
    response.cookies.set('sb-refresh-token', session.refresh_token, cookieOptions(60 * 60 * 24 * 14))
    return response
  } catch (error) {
    console.error('Web open error:', error)
    return NextResponse.redirect(signIn)
  }
}
