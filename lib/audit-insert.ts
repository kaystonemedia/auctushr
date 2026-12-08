import { supabaseAdmin } from '@/lib/supabase/admin'

// Writes one audit_logs row. Supabase returns errors instead of throwing, so an
// unchecked insert failed silently; this reports the failure without failing the
// request that is being audited.
export async function insertAuditLog(row: Record<string, unknown>): Promise<boolean> {
  const { error } = await supabaseAdmin.from('audit_logs').insert(row)
  if (error) {
    console.error('Audit log not written:', String(row.action ?? 'unknown action'), error.message)
    return false
  }
  return true
}
