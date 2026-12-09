import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'

// Signs out this browser only. The desktop app has its own session and stays
// signed in (like Slack and Teams); 'local' ends just this browser's session.
export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get('sb-access-token')?.value
    if (accessToken) {
      const { error } = await supabaseAdmin.auth.admin.signOut(accessToken, 'local')
      if (error) console.warn('Could not end the browser session on the server:', error.message)
    }

    const response = NextResponse.json({ status: 'success' })
    response.cookies.set('sb-access-token', '', { expires: new Date(0), path: '/' })
    response.cookies.set('sb-refresh-token', '', { expires: new Date(0), path: '/' })
    // Keep compatibility with legacy Firebase cookie during transition.
    response.cookies.set('session', '', { expires: new Date(0), path: '/' })
    return response
  } catch (error) {
    console.error('Error clearing session:', error)
    return NextResponse.json(
      { error: 'Failed to clear session' },
      { status: 500 }
    )
  }
} 