import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { isMigratedFirestoreProfile, profileNeedsPasswordSetup } from '@/lib/migrated-profile'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const email = String(searchParams.get('email') || '').trim().toLowerCase()
    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 })
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id, role, has_password, requires_password_change, auth_user_id')
      .eq('email', email)
      .maybeSingle()

    if (!profile) {
      return NextResponse.json({
        exists: false,
        hasPassword: false,
        requiresPasswordChange: false,
        role: null
      })
    }

    const needsPasswordSetup = profileNeedsPasswordSetup(profile)

    // Every first password must come from an invite link (see first-time-password).
    const requiresInviteLink = needsPasswordSetup

    return NextResponse.json({
      requiresInviteLink,
      exists: true,
      id: profile.id,
      uid: profile.auth_user_id || null,
      hasPassword: Boolean(profile.has_password) && !needsPasswordSetup,
      needsPasswordSetup,
      isMigrated: isMigratedFirestoreProfile(profile.metadata),
      requiresPasswordChange: Boolean(profile.requires_password_change),
      role: profile.role || 'employee',
      hasAuthUser: Boolean(profile.auth_user_id)
    })
  } catch (error) {
    console.error('Auth preflight error:', error)
    return NextResponse.json({ error: 'Failed to verify account' }, { status: 500 })
  }
}
