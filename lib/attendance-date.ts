// Attendance days are the employee's own calendar date, not the UTC date: in
// Pakistan (UTC+5) a check-in between midnight and 5 AM used to land on the
// previous day. No '@/' imports: tests/attendance-date.test.mts imports this file.

/** 'YYYY-MM-DD' for this instant in the given time zone (UTC when none or unknown). */
export function localDateString(at: Date, timeZone?: string): string {
  if (timeZone) {
    try {
      // en-CA formats dates as YYYY-MM-DD
      return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
    } catch {
      // Unknown time zone: fall back to UTC below
    }
  }
  return at.toISOString().slice(0, 10)
}

/** Valid IANA time zone name, or undefined */
export function cleanTimeZone(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value || value.length > 64) return undefined
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value })
    return value
  } catch {
    return undefined
  }
}

/** 'YYYY-MM-DD' of a date in this device's own time zone (for browser query params). */
export function deviceDateString(at: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

/** This device's time zone name, for the server's "today" (empty when unavailable). */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
}
