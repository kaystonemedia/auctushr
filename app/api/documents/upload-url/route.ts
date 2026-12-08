import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/api-auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import {
  ALLOWED_DOCUMENT_TYPES,
  DOCUMENTS_BUCKET,
  MAX_DOCUMENT_BYTES,
  safePathSegment,
} from '@/lib/document-files'

export const dynamic = 'force-dynamic'

// Issues a one-time signed upload URL into the private documents bucket. The
// server picks the object path (under the caller's own folder), so the browser
// cannot write over someone else's files. The bucket's own type and size limits
// back up the checks here.
export async function POST(request: NextRequest) {
  try {
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({})) as {
      fileName?: string
      mimeType?: string
      size?: number
      category?: string
    }
    const fileName = String(body.fileName || '')
    const mimeType = String(body.mimeType || '')
    const size = Number(body.size)
    const extension = fileName.split('.').pop()?.toLowerCase() || ''

    const allowedExtensions = ALLOWED_DOCUMENT_TYPES[mimeType]
    if (!allowedExtensions || !allowedExtensions.includes(extension)) {
      return NextResponse.json(
        { error: 'Only PDF, JPG, PNG and Word (.doc, .docx) files can be uploaded' },
        { status: 400 }
      )
    }
    if (!Number.isFinite(size) || size <= 0 || size > MAX_DOCUMENT_BYTES) {
      return NextResponse.json(
        { error: `Files must be smaller than ${MAX_DOCUMENT_BYTES / 1024 / 1024}MB` },
        { status: 400 }
      )
    }

    const path = [
      'employee-docs',
      authResult.user.profileId,
      safePathSegment(String(body.category || 'general')),
      `${crypto.randomUUID()}.${extension}`,
    ].join('/')

    const { data, error } = await supabaseAdmin.storage
      .from(DOCUMENTS_BUCKET)
      .createSignedUploadUrl(path)
    if (error || !data) throw error || new Error('Could not create upload URL')

    return NextResponse.json({ path: data.path, token: data.token })
  } catch (error) {
    console.error('Document upload URL error:', error)
    return NextResponse.json({ error: 'Could not prepare the upload' }, { status: 500 })
  }
}
