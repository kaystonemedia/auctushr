import { supabaseClient as supabase } from './supabase/client'

// Browser helpers for the private documents bucket. The server decides where a
// file goes and who may read it (see app/api/documents/*); the browser never
// gets a permanent public link.

const DOCUMENTS_BUCKET = 'documents'

/** Uploads a document file and returns its object path in the bucket. */
export async function uploadFile(file: File, category: string): Promise<string> {
  const response = await fetch('/api/documents/upload-url', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      size: file.size,
      category,
    }),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(payload.error || 'Could not prepare the upload')
  }

  const { error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .uploadToSignedUrl(payload.path, payload.token, file, { contentType: file.type })
  if (error) {
    console.error('Error uploading file:', error)
    throw error
  }

  return payload.path as string
}

/** Short-lived signed link to a stored document, after a server access check. */
export async function getDocumentFileUrl(documentId: string): Promise<string> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/file`, {
    credentials: 'include',
    cache: 'no-store',
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || !payload.url) {
    throw new Error(payload.error || 'Could not open the document')
  }
  return payload.url as string
}

/** Deletes a document's stored file (owner or admin only). */
export async function deleteDocumentFile(documentId: string): Promise<void> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/file`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    throw new Error(payload.error || 'Could not delete the document file')
  }
}
