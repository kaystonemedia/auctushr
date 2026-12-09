import { NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/api-auth'
import { createDesktopLinkCode } from '@/lib/desktop-auth'
import { isSameOriginRequest } from '@/lib/request-origin'

// The signed-in web app asks for a one-time code to sign the desktop app in
// (opened as auctushr://auth/code?code=...). No second browser tab is needed.
export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const code = await createDesktopLinkCode(authResult.user.profileId)
    return NextResponse.json({ code })
  } catch (error) {
    console.error('Desktop link code error:', error)
    return NextResponse.json({ error: 'Could not prepare the desktop sign-in' }, { status: 500 })
  }
}
