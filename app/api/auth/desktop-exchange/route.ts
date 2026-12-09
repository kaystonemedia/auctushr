import { NextResponse } from 'next/server'
import { consumeDesktopLinkCode, createDesktopSession, desktopUserPayload } from '@/lib/desktop-auth'

// The desktop app swaps a one-time code from the web app for its own session,
// with a refresh token so it stays signed in.
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { code?: unknown }
    const code = typeof body.code === 'string' ? body.code : ''
    const authUser = code ? await consumeDesktopLinkCode(code) : null
    if (!authUser?.email) {
      return NextResponse.json({ error: 'This sign-in link has expired. Click Open Desktop App again.' }, { status: 400 })
    }

    const session = await createDesktopSession(authUser.email)
    if (!session) {
      return NextResponse.json({ error: 'Could not create the desktop session' }, { status: 500 })
    }

    return NextResponse.json({
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      user: await desktopUserPayload(authUser),
    })
  } catch (error) {
    console.error('Desktop code exchange error:', error)
    return NextResponse.json({ error: 'Desktop sign-in failed' }, { status: 500 })
  }
}
