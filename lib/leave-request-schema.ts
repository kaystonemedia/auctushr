import { z } from 'zod'

// Must match LeaveType in types/leave.ts and the leave_balances columns. The type is
// also shown in notifications, so anything else is rejected.
export const LEAVE_TYPES = ['annual', 'sick', 'personal', 'maternity', 'paternity', 'bereavement', 'unpaid'] as const

// Unreadable dates used to pass the date checks (an Invalid Date compares false)
export const leaveRequestSchema = z.object({
  type: z.enum(LEAVE_TYPES, { message: 'Unknown leave type' }),
  startDate: z.coerce.date({ message: 'Start date is not a valid date' }),
  endDate: z.coerce.date({ message: 'End date is not a valid date' }),
  reason: z.string().max(2000).optional(),
  attachments: z.array(z.string().max(2048)).max(20).optional(),
})
