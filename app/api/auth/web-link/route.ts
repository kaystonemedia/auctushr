import { NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/api-auth'
import { createDesktopLinkCode } from '@/lib/desktop-auth'

// The signed-in desktop app asks for a one-time code to open the web app signed
// in ("Open Dashboard"). Called with the desktop app's own Bearer token.
export async function POST(request: Request) {
  try {
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const code = await createDesktopLinkCode(authResult.user.profileId, 'web')
    return NextResponse.json({ code })
  } catch (error) {
    console.error('Web link code error:', error)
    return NextResponse.json({ error: 'Could not prepare the web sign-in' }, { status: 500 })
  }
}
