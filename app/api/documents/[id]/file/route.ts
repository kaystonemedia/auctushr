import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/api-auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import {
  DOCUMENTS_BUCKET,
  DOCUMENT_LINK_SECONDS,
  canDeleteDocument,
  canReadDocument,
  documentObjectPath,
  loadDocument,
} from '@/lib/document-files'

export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

// Returns a short-lived signed link to the document's file, after checking the
// caller may see it (owner, subject, shared-with, admin, or their manager).
export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const row = await loadDocument(id)
    if (!row) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 })
    }
    if (!(await canReadDocument(row, authResult.user))) {
      return NextResponse.json({ error: 'You do not have access to this document' }, { status: 403 })
    }

    const path = documentObjectPath(row)
    if (!path) {
      return NextResponse.json({ error: 'This document has no stored file' }, { status: 404 })
    }

    const { data, error } = await supabaseAdmin.storage
      .from(DOCUMENTS_BUCKET)
      .createSignedUrl(path, DOCUMENT_LINK_SECONDS)
    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: 'The file could not be found in storage' }, { status: 404 })
    }

    return NextResponse.json({ url: data.signedUrl, expiresIn: DOCUMENT_LINK_SECONDS })
  } catch (error) {
    console.error('Document file GET error:', error)
    return NextResponse.json({ error: 'Failed to open document' }, { status: 500 })
  }
}

// Removes the stored file. The metadata row is deleted by the caller afterwards.
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const row = await loadDocument(id)
    if (!row) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 })
    }
    if (!canDeleteDocument(row, authResult.user)) {
      return NextResponse.json({ error: 'Only the owner or an admin can delete this document' }, { status: 403 })
    }

    const path = documentObjectPath(row)
    if (path) {
      const { error } = await supabaseAdmin.storage.from(DOCUMENTS_BUCKET).remove([path])
      if (error) throw error
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Document file DELETE error:', error)
    return NextResponse.json({ error: 'Failed to delete document file' }, { status: 500 })
  }
}
