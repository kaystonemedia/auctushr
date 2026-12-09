import { supabaseAdmin } from '@/lib/supabase/admin'
import { todayDateString, type AttendanceRow } from '@/lib/attendance-mappers'
import { insertAuditLog } from '@/lib/audit-insert'
import { SettingsService } from '@/lib/settings'
import { checkInLateness, type LateResult, type LateRuleSettings } from '@/lib/attendance-late'

// The one place a day's check-in is created: by the Check In button
// (/api/attendance/records) and by the first Start work of the day
// (/api/tools/session). Late is decided here, from the saved working hours in
// the employee's time zone.

export interface CheckInInput {
  profileId: string
  timeZone?: string
  employeeName?: string
  department?: string | null
  location?: Record<string, unknown> | null
  deviceInfo?: Record<string, unknown> | null
  /** What created it, kept in the audit log */
  source: 'check_in_button' | 'start_work'
}

export type CheckInResult =
  | { created: true; row: AttendanceRow; lateness: LateResult }
  | { created: false; existing: { id: string } }

export async function createDailyCheckIn(input: CheckInInput): Promise<CheckInResult> {
  const date = todayDateString()

  const { data: existing, error: existingError } = await supabaseAdmin
    .from('attendance_records')
    .select('id')
    .eq('employee_id', input.profileId)
    .eq('date', date)
    .maybeSingle()
  if (existingError) throw existingError
  if (existing) return { created: false, existing }

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('manager_id, first_name, last_name, department')
    .eq('id', input.profileId)
    .maybeSingle()

  const checkInAt = new Date()
  let lateness: LateResult = { late: false, lateMinutes: 0 }
  try {
    const settings = await SettingsService.getInstance().getSettings()
    const attendanceSettings = (settings as unknown as { attendance?: LateRuleSettings }).attendance
    if (attendanceSettings) lateness = checkInLateness(checkInAt, input.timeZone, attendanceSettings)
  } catch (settingsError) {
    console.warn('Could not read attendance settings; check-in recorded as present:', settingsError)
  }

  const { data: created, error: insertError } = await supabaseAdmin
    .from('attendance_records')
    .insert({
      employee_id: input.profileId,
      employee_name:
        input.employeeName ||
        `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() ||
        input.profileId,
      department: input.department || profile?.department || null,
      manager_id: profile?.manager_id || null,
      date,
      status: lateness.late ? 'late' : 'present',
      check_in_time: checkInAt.toISOString(),
      check_in_location: input.location || null,
      check_in_device: input.deviceInfo || null,
      idle_time_minutes: 0,
      active_time_minutes: 0,
      approval_status: 'pending',
      flags: [],
    })
    .select('*')
    .single()

  if (insertError) {
    // Checked in at the same moment by the other app (one record per person per day)
    if ((insertError as { code?: string }).code === '23505') {
      const { data: again } = await supabaseAdmin
        .from('attendance_records')
        .select('id')
        .eq('employee_id', input.profileId)
        .eq('date', date)
        .maybeSingle()
      if (again) return { created: false, existing: again }
    }
    throw insertError
  }

  // The late alert, written once here for every way of checking in (the desktop
  // app has no web page open to show one)
  if (lateness.late) {
    const { error: notifyError } = await supabaseAdmin.from('notifications').insert({
      user_id: input.profileId,
      type: 'late',
      title: 'Late arrival',
      message: `Late Arrival: You arrived ${lateness.lateMinutes} minutes late. Please ensure timely arrival.`,
      severity: 'warning',
      data: { lateMinutes: lateness.lateMinutes, date },
    })
    if (notifyError) console.error('Could not save the late arrival notification:', notifyError)
  }

  await insertAuditLog({
    actor_id: input.profileId,
    action: 'attendance.check_in',
    entity_type: 'attendance',
    entity_id: created.id,
    details: { date, source: input.source, late: lateness.late, lateMinutes: lateness.lateMinutes },
  })

  return { created: true, row: created as AttendanceRow, lateness }
}

/** Valid IANA time zone name, or undefined */
export function cleanTimeZone(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 64) return undefined
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value })
    return value
  } catch {
    return undefined
  }
}
