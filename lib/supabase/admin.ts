import { createClient } from '@supabase/supabase-js'

// The service-role key bypasses every database rule, so this file must never end up
// in browser code.
if (typeof window !== 'undefined') {
  throw new Error('lib/supabase/admin.ts is server-only and must not be imported by browser code')
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
// The old variable name started with NEXT_PUBLIC_, and Next.js copies such variables
// into browser bundles wherever they are written out in full. It is read by a
// computed name here so it is never copied, and only until SUPABASE_SERVICE_ROLE_KEY
// is set in every environment (then delete the old variable).
const LEGACY_SERVICE_KEY_NAME = ['NEXT', 'PUBLIC', 'SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_')
const serviceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env[LEGACY_SERVICE_KEY_NAME]

if (!supabaseUrl) {
  throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL environment variable')
}

if (!serviceRoleKey) {
  throw new Error(
    'Missing SUPABASE_SERVICE_ROLE_KEY environment variable'
  )
}

export const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
})

