import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/api-auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { mapAttendanceRowToClient, type AttendanceRow } from '@/lib/attendance-mappers'
import { cleanTimeZone, localDateString } from '@/lib/attendance-date'
import { createDailyCheckIn } from '@/lib/attendance-checkin'

async function resolveTargetProfileId(
  acting: { profileId: string; uid: string; role: string },
  requested?: string | null
) {
  const id = requested || acting.profileId
  if (id === acting.profileId || id === acting.uid) return acting.profileId
  if (!['admin', 'manager'].includes(acting.role)) return null

  const { data } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .or(`id.eq.${id},auth_user_id.eq.${id}`)
    .maybeSingle()
  return data?.id || null
}

export async function GET(request: NextRequest) {
  try {
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const date = searchParams.get('date')
    const fromDate = searchParams.get('fromDate')
    const toDate = searchParams.get('toDate')
    const employeeId = searchParams.get('employeeId')
    // "Today" is the viewer's own calendar day (tz from the browser; UTC without it)
    const todayLocal = localDateString(new Date(), cleanTimeZone(searchParams.get('tz')))

    const targetId = await resolveTargetProfileId(authResult.user, employeeId)
    if (!targetId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    let query = supabaseAdmin.from('attendance_records').select('*').order('date', { ascending: false })

    if (date) {
      query = query.eq('date', date)
    } else if (fromDate) {
      query = query.gte('date', fromDate)
      if (toDate) query = query.lte('date', toDate)
    } else if (!fromDate && !toDate && employeeId) {
      const d = new Date()
      d.setDate(d.getDate() - 90)
      query = query.gte('date', localDateString(d, cleanTimeZone(searchParams.get('tz'))))
    } else if (!fromDate && !toDate) {
      query = query.eq('date', todayLocal)
    }

    if (employeeId || authResult.user.role === 'employee') {
      query = query.eq('employee_id', targetId)
    } else if (authResult.user.role === 'manager') {
      const { data: team } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('manager_id', authResult.user.profileId)
      const ids = (team || []).map((p) => p.id)
      if (ids.length > 0) {
        query = query.in('employee_id', ids)
      } else {
        return NextResponse.json({ records: [], todayRecord: null, date: date || todayLocal })
      }
    }

    const { data, error } = await query.limit(200)
    if (error) throw error

    const rows = (data || []) as AttendanceRow[]
    // Name each record from its owner's profile: the name stored on the record is
    // blank on older rows and goes stale when someone's name changes.
    const employeeIds = Array.from(new Set(rows.map((row) => row.employee_id).filter(Boolean)))
    const owners = new Map<string, { name: string; department: string | null }>()
    if (employeeIds.length > 0) {
      const { data: profiles } = await supabaseAdmin
        .from('profiles')
        .select('id, first_name, last_name, email, department')
        .in('id', employeeIds)
      for (const profile of profiles || []) {
        const name = `${profile.first_name || ''} ${profile.last_name || ''}`.trim()
        owners.set(profile.id, { name: name || profile.email || '', department: profile.department })
      }
    }
    const records = rows.map((row) => {
      const record = mapAttendanceRowToClient(row)
      const owner = owners.get(row.employee_id)
      return {
        ...record,
        employeeName: owner?.name || record.employeeName,
        department: record.department || owner?.department || '',
      }
    })
    const today = todayLocal
    // Match on the raw 'YYYY-MM-DD' column: the mapped record's date is a Date
    // object, so comparing it to a string never matched and the page always
    // offered Check In again instead of Check Out.
    const rowDate = (row: AttendanceRow) => String(row.date).slice(0, 10)
    const todayIndex = (() => {
      const own = rows.findIndex((row) => row.employee_id === authResult.user!.profileId && rowDate(row) === today)
      if (own !== -1) return own
      return rows.findIndex((row) => row.employee_id === targetId && (!date || rowDate(row) === date))
    })()
    const todayRecord = todayIndex === -1 ? null : records[todayIndex]

    return NextResponse.json({ records, todayRecord, date: date || today })
  } catch (error) {
    console.error('Attendance records GET error:', error)
    return NextResponse.json({ error: 'Failed to fetch attendance' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await authenticateRequest(request)
    if (authResult.error || !authResult.user) {
      return authResult.error || NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const {
      location,
      deviceInfo,
      employeeName,
      department,
      timeZone,
    } = body as {
      location?: Record<string, unknown>
      deviceInfo?: Record<string, unknown>
      employeeName?: string
      department?: string
      timeZone?: string
    }

    const result = await createDailyCheckIn({
      profileId: authResult.user.profileId,
      timeZone: cleanTimeZone(timeZone),
      employeeName,
      department: department || authResult.user.department || null,
      location: location || null,
      deviceInfo: deviceInfo || null,
      source: 'check_in_button',
    })

    if (!result.created) {
      return NextResponse.json(
        { error: 'You have already checked in today.' },
        { status: 409 }
      )
    }

    return NextResponse.json({
      record: mapAttendanceRowToClient(result.row),
      late: result.lateness.late,
      lateMinutes: result.lateness.lateMinutes,
    })
  } catch (error) {
    console.error('Attendance check-in error:', error)
    return NextResponse.json({ error: 'Failed to check in' }, { status: 500 })
  }
}
