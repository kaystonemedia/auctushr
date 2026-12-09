import type { AttendanceSettings } from '@/types/attendance'

// Used only when the saved settings cannot be read. Matches the defaults on the
// attendance settings page.
export const FALLBACK_ATTENDANCE_SETTINGS: AttendanceSettings = {
  workingHours: { start: '09:00', end: '17:00' },
  idleThreshold: 15,
  maxIdlePeriods: 3,
  allowedLateMinutes: 15,
  locationRadius: 100,
  requiredCheckInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
  requireManagerApproval: true,
  autoApproveThreshold: 30,
}

/**
 * The working hours and late allowance an admin saved on the attendance settings
 * page. Late and early-departure alerts must use these, not hard-coded hours.
 */
export async function loadAttendanceSettings(): Promise<AttendanceSettings> {
  try {
    const res = await fetch('/api/settings', { credentials: 'include' })
    if (!res.ok) return FALLBACK_ATTENDANCE_SETTINGS
    const data = await res.json()
    const saved = data?.settings?.attendance as Partial<AttendanceSettings> | undefined
    if (!saved) return FALLBACK_ATTENDANCE_SETTINGS
    return {
      ...FALLBACK_ATTENDANCE_SETTINGS,
      ...saved,
      workingHours: { ...FALLBACK_ATTENDANCE_SETTINGS.workingHours, ...saved.workingHours },
    }
  } catch {
    return FALLBACK_ATTENDANCE_SETTINGS
  }
}
