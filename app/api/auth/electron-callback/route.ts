import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase/admin'

// Gives the desktop app its own Supabase session (separate from the browser's), so it
// can renew its access token with its own refresh token. Sharing the browser's refresh
// token would break one of the two sessions, because Supabase rotates refresh tokens.
async function createDesktopSession(email: string) {
  const { data: link, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
    type: 'magiclink',
    email,
  })
  if (linkError || !link?.properties?.hashed_token) return null

  const verifier = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const { data, error } = await verifier.auth.verifyOtp({
    type: 'magiclink',
    token_hash: link.properties.hashed_token,
  })
  if (error || !data.session) return null
  return data.session
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    const state = searchParams.get('state')

    // Only the browser's own login cookie is accepted. A token in the URL is ignored,
    // so a leaked or stolen access token cannot be turned into a desktop login that
    // keeps renewing itself, and tokens stay out of URLs and logs.
    const effectiveToken = request.cookies.get('sb-access-token')?.value
    if (!effectiveToken) {
      return NextResponse.redirect(`auctushr://auth/callback?success=false&error=no_token`)
    }

    const { data: authData, error: tokenError } = await supabaseAdmin.auth.getUser(effectiveToken)
    if (tokenError || !authData.user) {
      return NextResponse.redirect(
        `auctushr://auth/callback?success=false&error=invalid_token`
      )
    }

    const authUser = authData.user

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id, role, department, manager_id, first_name, last_name')
      .eq('auth_user_id', authUser.id)
      .maybeSingle()

    const userData = {
      uid: authUser.id,
      email: authUser.email,
      name: `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() || authUser.user_metadata?.full_name || authUser.email,
      photoURL: authUser.user_metadata?.avatar_url || null,
      emailVerified: !!authUser.email_confirmed_at,
      role: profile?.role || 'employee',
      department: profile?.department || null,
      managerId: profile?.manager_id || null
    }


    // Encode user data for URL
    const encodedUser = encodeURIComponent(JSON.stringify(userData))
    
    // Check if this is using HTTP callback (new method) or protocol callback (old method)
    const referer = request.headers.get('referer') || '';
    const callbackParam = searchParams.get('callback') || '';
    
    // The desktop app's own callback server on this computer, on whatever port it
    // got. Anything else is refused, so the login can never be sent to another site.
    const localCallback = /^http:\/\/(localhost|127\.0\.0\.1):(\d{2,5})\/oauth\/callback$/.exec(callbackParam)
    const isHttpCallback = Boolean(localCallback) ||
                          referer.includes('callback=http%3A%2F%2Flocalhost') ||
                          referer.includes('callback=http://localhost');
    const callbackBase = localCallback
      ? `http://${localCallback[1]}:${localCallback[2]}/oauth/callback`
      : 'http://localhost:8765/oauth/callback';
    
    
    if (isHttpCallback) {
      // New HTTP callback method - redirect to localhost callback server
      const desktopSession = authUser.email ? await createDesktopSession(authUser.email) : null
      if (!desktopSession) {
        console.warn('Could not create a separate desktop session; desktop login will not auto-renew')
      }
      const desktopToken = desktopSession?.access_token || effectiveToken
      const refreshParam = desktopSession?.refresh_token
        ? `&refresh=${encodeURIComponent(desktopSession.refresh_token)}`
        : ''
      const callbackUrl = `${callbackBase}?success=true&token=${encodeURIComponent(desktopToken)}${refreshParam}&user=${encodedUser}&state=${encodeURIComponent(state || '')}`
      return NextResponse.redirect(callbackUrl)
    } else {
      // Old protocol callback method
      const callbackUrl = `auctushr://auth/callback?success=true&token=${encodeURIComponent(effectiveToken)}&user=${encodedUser}&state=${encodeURIComponent(state || '')}`
      return NextResponse.redirect(callbackUrl)
    }
    
  } catch (error) {
    console.error('Electron OAuth callback error:', error instanceof Error ? error.message : 'unknown')
    
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.redirect(
      `auctushr://auth/callback?success=false&error=${encodeURIComponent(errorMessage)}`
    )
  }
}

export async function POST(request: NextRequest) {
  // Handle POST requests if needed
  return GET(request)
}
