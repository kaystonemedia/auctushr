// Whether a check-in is late, in the employee's own time zone, using the working
// hours saved on the attendance settings page. One rule for the stored status
// and the late-arrival alert.
// No '@/' imports: tests/attendance-late.test.mts imports this file directly.

export interface LateRuleSettings {
  workingHours?: { start?: string }
  allowedLateMinutes?: number
  requiredCheckInDays?: string[]
}

export interface LateResult {
  late: boolean
  /** Minutes after the start time (0 when on time or early) */
  lateMinutes: number
}

const ON_TIME: LateResult = { late: false, lateMinutes: 0 }

export function checkInLateness(checkIn: Date, timeZone: string | undefined, settings: LateRuleSettings): LateResult {
  const start = /^(\d{1,2}):(\d{2})$/.exec(settings.workingHours?.start || '')
  if (!start || !timeZone) return ON_TIME

  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      weekday: 'long',
    }).formatToParts(checkIn)
  } catch {
    // Unknown time zone: never mark someone late on a guess
    return ON_TIME
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value || ''
  const weekday = get('weekday').toLowerCase()
  const days = settings.requiredCheckInDays
  if (Array.isArray(days) && days.length > 0 && !days.includes(weekday)) return ON_TIME

  const localMinutes = Number(get('hour')) * 60 + Number(get('minute'))
  const startMinutes = Number(start[1]) * 60 + Number(start[2])
  const lateMinutes = localMinutes - startMinutes
  const allowed = Number.isFinite(settings.allowedLateMinutes) ? Number(settings.allowedLateMinutes) : 15
  if (lateMinutes > allowed) return { late: true, lateMinutes }
  return ON_TIME
}
