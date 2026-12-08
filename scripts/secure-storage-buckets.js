#!/usr/bin/env node
/**
 * One-time storage migration (audit finding SEC-GEN-008).
 *
 *   node scripts/secure-storage-buckets.js           # preview only, changes nothing
 *   node scripts/secure-storage-buckets.js --apply   # make the changes
 *
 * Run it after the app code that uses /api/documents/* and the avatars bucket is
 * deployed. It:
 *   1. creates a public "avatars" bucket (JPG/PNG/WebP/GIF, 5MB) if missing;
 *   2. copies every profile picture still in the "documents" bucket to "avatars"
 *      and updates profiles.metadata.avatar_url (originals are left in place);
 *   3. makes the "documents" bucket private and limits it to PDF, JPG, PNG and
 *      Word files up to 50MB.
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.
 * Safe to re-run.
 */
require('dotenv').config()
const { createClient } = require('@supabase/supabase-js')

const APPLY = process.argv.includes('--apply')
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env')
  process.exit(1)
}
const supabase = createClient(url, serviceKey, { auth: { persistSession: false } })

const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
// Keep in sync with ALLOWED_DOCUMENT_TYPES in lib/document-files.ts.
const DOCUMENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]
const OLD_AVATAR_MARKER = '/storage/v1/object/public/documents/'

function log(step, message) {
  console.log(`${APPLY ? '' : '[preview] '}${step}: ${message}`)
}

async function ensureAvatarsBucket() {
  const { data: buckets, error } = await supabase.storage.listBuckets()
  if (error) throw error
  if (buckets.some((b) => b.id === 'avatars')) {
    log('1', 'avatars bucket already exists')
    return
  }
  log('1', 'create public avatars bucket')
  if (!APPLY) return
  const { error: createError } = await supabase.storage.createBucket('avatars', {
    public: true,
    allowedMimeTypes: AVATAR_TYPES,
    fileSizeLimit: 5 * 1024 * 1024,
  })
  if (createError) throw createError
}

async function moveAvatars() {
  const { data: profiles, error } = await supabase.from('profiles').select('id, email, metadata')
  if (error) throw error

  let moved = 0
  for (const profile of profiles || []) {
    const avatarUrl = profile.metadata?.avatar_url
    if (typeof avatarUrl !== 'string' || !avatarUrl.includes(OLD_AVATAR_MARKER)) continue

    const objectPath = decodeURIComponent(avatarUrl.split(OLD_AVATAR_MARKER)[1].split('?')[0])
    log('2', `copy avatar for ${profile.email}: ${objectPath}`)
    moved++
    if (!APPLY) continue

    const { data: file, error: downloadError } = await supabase.storage.from('documents').download(objectPath)
    if (downloadError) {
      console.warn(`  skipped (download failed: ${downloadError.message})`)
      continue
    }
    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(objectPath, file, { contentType: file.type || 'image/jpeg', upsert: true })
    if (uploadError) {
      console.warn(`  skipped (upload failed: ${uploadError.message})`)
      continue
    }
    const { data: publicData } = supabase.storage.from('avatars').getPublicUrl(objectPath)
    const { error: updateError } = await supabase
      .from('profiles')
      .update({ metadata: { ...profile.metadata, avatar_url: publicData.publicUrl } })
      .eq('id', profile.id)
    if (updateError) console.warn(`  link not updated: ${updateError.message}`)
  }
  log('2', `${moved} profile picture(s) to move`)
}

async function lockDocumentsBucket() {
  const { data: bucket, error } = await supabase.storage.getBucket('documents')
  if (error) throw error
  log('3', `documents bucket is currently ${bucket.public ? 'PUBLIC' : 'private'}; set private, PDF/JPG/PNG/Word only, 50MB max`)
  if (!APPLY) return
  const { error: updateError } = await supabase.storage.updateBucket('documents', {
    public: false,
    allowedMimeTypes: DOCUMENT_TYPES,
    fileSizeLimit: 50 * 1024 * 1024,
  })
  if (updateError) throw updateError
}

;(async () => {
  try {
    await ensureAvatarsBucket()
    await moveAvatars()
    await lockDocumentsBucket()
    console.log(APPLY ? 'Done.' : 'Preview only. Re-run with --apply to make these changes.')
  } catch (error) {
    console.error('Failed:', error.message || error)
    process.exit(1)
  }
})()
