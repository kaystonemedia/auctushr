import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/api-auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { ToolsWorkSession } from '@/types/tools'
import {
  WORK_SESSION_ACTIONS,
  actionFromLegacySnapshot,
  applyWorkSessionAction,
  withLiveDurations,
  type ActionInput,
  type StoredWorkSession,
  type WorkSessionAction,
} from '@/lib/tools/work-session'
import { createDailyCheckIn } from '@/lib/attendance-checkin'
import { cleanTimeZone } from '@/lib/attendance-date'

// The server owns the work session. The desktop app and the web app both read it
// here and change it only by sending an action, so they cannot drift apart.

type ProfileMetadata = Record<string, unknown>

function getToolsSession(metadata: ProfileMetadata | null): StoredWorkSession | null {
  const tools = metadata?.tools as ProfileMetadata | undefined
  const session = tools?.workSession as StoredWorkSession | undefined
  return session || null
}

export async function GET(request: NextRequest) {
  try {
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('metadata')
      .eq('id', authResult.user.profileId)
      .maybeSingle()

    if (error) throw error

    const metadata = (data?.metadata || {}) as ProfileMetadata
    const now = Date.now()
    const stored = getToolsSession(metadata)
    return NextResponse.json({
      success: true,
      session: stored ? withLiveDurations(stored, now) : null,
      lastMonitoringSync: metadata.lastMonitoringSync || null,
      serverTime: new Date(now).toISOString(),
    })
  } catch (error) {
    console.error('Tools session GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?: string
      source?: string
      idleDurationMs?: number
      timeZone?: string
      session?: Partial<ToolsWorkSession>
    }
    const source = body.source === 'desktop' ? 'desktop' : 'web'

    const { data: currentProfile, error: readError } = await supabaseAdmin
      .from('profiles')
      .select('metadata')
      .eq('id', authResult.user.profileId)
      .maybeSingle()

    if (readError) throw readError

    const metadata = (currentProfile?.metadata || {}) as ProfileMetadata
    const tools = (metadata.tools as ProfileMetadata) || {}
    const current = getToolsSession(metadata)
    const now = Date.now()

    let input: ActionInput
    if (body.action && WORK_SESSION_ACTIONS.includes(body.action as WorkSessionAction)) {
      input = { action: body.action as WorkSessionAction, source, idleDurationMs: body.idleDurationMs }
    } else if (body.session && typeof body.session === 'object') {
      // Desktop installs before 1.2.0 send a whole snapshot
      input = actionFromLegacySnapshot(current, body.session, now)
    } else {
      return NextResponse.json({ error: 'action is required' }, { status: 400 })
    }

    const { session, changed } = applyWorkSessionAction(current, input, now)
    const nowIso = new Date(now).toISOString()

    if (changed || input.action === 'heartbeat') {
      const { error: updateError } = await supabaseAdmin
        .from('profiles')
        .update({
          metadata: { ...metadata, tools: { ...tools, workSession: session }, lastToolsSync: nowIso },
        })
        .eq('id', authResult.user.profileId)

      if (updateError) throw updateError
    }

    if (changed) {
      await supabaseAdmin.from('monitoring_events').insert({
        employee_id: authResult.user.profileId,
        event_type: 'work_session',
        source: source === 'desktop' ? 'desktop_app' : 'web_app',
        payload: {
          action: input.action,
          isMonitoring: session.isMonitoring,
          isOnBreak: session.isOnBreak,
          sessionStart: session.sessionStart,
          breakDurationMs: session.breakDurationMs,
          sessionDurationMs: session.sessionDurationMs,
          idleDurationMs: session.idleDurationMs,
        },
      })
    }

    // The first Start work of the day also checks the person in (same rule and
    // record as the Check In button). Resuming after a break is not a new start.
    let attendance: { checkedIn: boolean; late: boolean; lateMinutes: number } | null = null
    const startedNewSession = changed && input.action === 'start' && !current?.isMonitoring
    if (startedNewSession) {
      try {
        const result = await createDailyCheckIn({
          profileId: authResult.user.profileId,
          timeZone: cleanTimeZone(body.timeZone),
          department: authResult.user.department || null,
          deviceInfo: { source: source === 'desktop' ? 'desktop_app' : 'web_app' },
          source: 'start_work',
        })
        attendance = result.created
          ? { checkedIn: true, late: result.lateness.late, lateMinutes: result.lateness.lateMinutes }
          : { checkedIn: false, late: false, lateMinutes: 0 }
      } catch (checkInError) {
        // Starting work must not fail because attendance could not be written
        console.error('Automatic check-in failed:', checkInError)
      }
    }

    return NextResponse.json({
      success: true,
      changed,
      attendance,
      session: withLiveDurations(session, now),
      serverTime: nowIso,
      syncedAt: nowIso,
    })
  } catch (error) {
    console.error('Tools session POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
