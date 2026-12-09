import crypto from 'crypto'
import { createClient, type User as AuthUser } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase/admin'

// Signing the desktop app in from the web app, without a second browser tab:
// the signed-in web page asks for a one-time code, opens auctushr://auth/code?code=...,
// and the desktop app swaps the code here for its own session.

// desktop: web app -> desktop app ("Open Desktop App")
// web: desktop app -> browser ("Open Dashboard"), shorter because it signs a browser in
export type LinkPurpose = 'desktop' | 'web'
const LINK_CODE_TTL_MS: Record<LinkPurpose, number> = { desktop: 2 * 60 * 1000, web: 60 * 1000 }
const LINK_KEY: Record<LinkPurpose, string> = { desktop: 'desktopLink', web: 'webLink' }

/**
 * Gives the desktop app its own Supabase session (separate from the browser's), so it
 * can renew its access token with its own refresh token. Sharing the browser's refresh
 * token would break one of the two sessions, because Supabase rotates refresh tokens.
 */
export async function createDesktopSession(email: string) {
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

/** The user details the desktop app stores (same shape as the old callback sent). */
export async function desktopUserPayload(authUser: AuthUser) {
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('id, role, department, manager_id, first_name, last_name')
    .eq('auth_user_id', authUser.id)
    .maybeSingle()

  return {
    uid: authUser.id,
    email: authUser.email,
    name:
      `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() ||
      authUser.user_metadata?.full_name ||
      authUser.email,
    photoURL: authUser.user_metadata?.avatar_url || null,
    emailVerified: !!authUser.email_confirmed_at,
    role: profile?.role || 'employee',
    department: profile?.department || null,
    managerId: profile?.manager_id || null,
  }
}

const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex')

/**
 * A code that signs the other app in once, within a short time. Only its hash is
 * stored (in the profile's metadata), and a new code replaces the previous one.
 */
export async function createDesktopLinkCode(profileId: string, purpose: LinkPurpose = 'desktop'): Promise<string> {
  const secret = crypto.randomBytes(32).toString('base64url')
  const { data, error } = await supabaseAdmin.from('profiles').select('metadata').eq('id', profileId).single()
  if (error) throw error
  const metadata = (data?.metadata || {}) as Record<string, unknown>
  const { error: updateError } = await supabaseAdmin
    .from('profiles')
    .update({
      metadata: {
        ...metadata,
        [LINK_KEY[purpose]]: { hash: sha256(secret), expiresAt: new Date(Date.now() + LINK_CODE_TTL_MS[purpose]).toISOString() },
      },
    })
    .eq('id', profileId)
  if (updateError) throw updateError
  return `${profileId}.${secret}`
}

/** Checks and uses up a code. Returns the auth user it belongs to, or null. */
export async function consumeDesktopLinkCode(code: string, purpose: LinkPurpose = 'desktop'): Promise<AuthUser | null> {
  const dot = code.indexOf('.')
  if (dot < 1) return null
  const profileId = code.slice(0, dot)
  const secret = code.slice(dot + 1)
  if (!/^[0-9a-f-]{36}$/i.test(profileId) || secret.length < 20) return null

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('auth_user_id, metadata')
    .eq('id', profileId)
    .maybeSingle()
  const metadata = (profile?.metadata || {}) as Record<string, unknown>
  const key = LINK_KEY[purpose]
  const link = metadata[key] as { hash?: string; expiresAt?: string } | undefined
  if (!profile?.auth_user_id || !link?.hash || !link.expiresAt) return null
  if (Date.parse(link.expiresAt) < Date.now()) return null

  const given = Buffer.from(sha256(secret))
  const stored = Buffer.from(link.hash)
  if (given.length !== stored.length || !crypto.timingSafeEqual(given, stored)) return null

  // Use it up. The update only matches while this hash is still stored, so two
  // requests with the same code cannot both succeed.
  const rest = { ...metadata }
  delete rest[key]
  const { data: used } = await supabaseAdmin
    .from('profiles')
    .update({ metadata: rest })
    .eq('id', profileId)
    .eq(`metadata->${key}->>hash`, link.hash)
    .select('id')
  if (!used || used.length === 0) return null

  const { data: authData } = await supabaseAdmin.auth.admin.getUserById(profile.auth_user_id)
  return authData?.user || null
}
