import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

// This public endpoint used to say whether an email had an account, with its role and
// ids. Nothing needs that any more (every first password needs an invite link), so it
// now gives the same answer for every email and reveals nothing.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const email = String(searchParams.get('email') || '').trim()
  if (!email) {
    return NextResponse.json({ error: 'Email is required' }, { status: 400 })
  }
  return NextResponse.json({ requiresInviteLink: true })
}
