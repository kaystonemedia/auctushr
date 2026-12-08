import { supabaseAdmin } from '@/lib/supabase/admin'
import type { AuthenticatedUser } from '@/lib/api-auth'

// Employee documents live in a private bucket. Browsers never get a permanent
// link: uploads use a one-time signed upload URL and downloads a signed URL that
// expires after DOCUMENT_LINK_SECONDS, both issued by /api/documents/* after an
// access check.
export const DOCUMENTS_BUCKET = 'documents'
export const DOCUMENT_LINK_SECONDS = 300
export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024

// MIME type -> allowed file extensions. Keep in sync with the bucket's
// allowed_mime_types (scripts/secure-storage-buckets.js).
export const ALLOWED_DOCUMENT_TYPES: Record<string, string[]> = {
  'application/pdf': ['pdf'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'application/msword': ['doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
}

export const AVATARS_BUCKET = 'avatars'
export const ALLOWED_AVATAR_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/**
 * Object path inside the documents bucket for a stored document link, e.g.
 * https://x.supabase.co/storage/v1/object/public/documents/employee-docs/a/b.pdf
 * -> employee-docs/a/b.pdf. Older uploads saved a storage_path that did not match
 * the real object name, so the link is the reliable source for them.
 */
export function storagePathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const marker = `/storage/v1/object/`
  const index = url.indexOf(marker)
  if (index === -1) return null
  const rest = url.slice(index + marker.length).split('?')[0]
  const prefixes = [`public/${DOCUMENTS_BUCKET}/`, `sign/${DOCUMENTS_BUCKET}/`, `authenticated/${DOCUMENTS_BUCKET}/`]
  const prefix = prefixes.find((p) => rest.startsWith(p))
  return prefix ? decodeURIComponent(rest.slice(prefix.length)) : null
}

export type DocumentRow = {
  id: string
  owner_id: string
  employee_id: string | null
  name: string
  storage_path: string
  metadata: Record<string, unknown> | null
}

export async function loadDocument(id: string): Promise<DocumentRow | null> {
  const { data, error } = await supabaseAdmin
    .from('documents')
    .select('id, owner_id, employee_id, name, storage_path, metadata')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return (data as DocumentRow | null) || null
}

/**
 * The real object path for a document row. Older uploads kept a public link in
 * metadata.fileUrl (their storage_path is wrong); newer ones store no link and
 * an exact storage_path.
 */
export function documentObjectPath(row: DocumentRow): string | null {
  const metadata = row.metadata || {}
  return storagePathFromUrl(metadata.fileUrl as string | undefined) || row.storage_path || null
}

/**
 * Who may open a document: its owner, the employee it is about, people it was
 * shared with, admins, and the owner's (or subject's) own manager.
 */
export async function canReadDocument(row: DocumentRow, user: AuthenticatedUser): Promise<boolean> {
  if (user.role === 'admin') return true
  const people = [row.owner_id, row.employee_id].filter(Boolean) as string[]
  if (people.includes(user.profileId)) return true

  const sharedWith = (row.metadata?.sharedWith as string[] | undefined) || []
  if (sharedWith.includes(user.profileId) || sharedWith.includes(user.uid)) return true

  if (user.role === 'manager' && people.length > 0) {
    const { data } = await supabaseAdmin.from('profiles').select('manager_id').in('id', people)
    return (data || []).some((p) => p.manager_id === user.profileId)
  }
  return false
}

/** Deleting the file is limited to the owner and admins. */
export function canDeleteDocument(row: DocumentRow, user: AuthenticatedUser): boolean {
  return user.role === 'admin' || row.owner_id === user.profileId
}

export function safePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60) || 'general'
}
