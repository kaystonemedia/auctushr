import { supabaseAdmin } from '@/lib/supabase/admin'
import { settingsService } from '@/lib/settings'

export type PayoutRecipient = {
  profileId: string
  employeeName: string
  salary: number | null
  mobileNumber?: string
  bankAccount?: { accountNumber: string; bankCode: string; accountName: string }
}

const PROFILE_COLUMNS = 'id, first_name, last_name, mobile_number, bank_account, salary, status'

// Who receives a payout always comes from the employee's profile (by profile id or
// auth uid), never from the request or an old payment record.
export async function loadPayoutRecipient(employeeId: string): Promise<PayoutRecipient | null> {
  let { data: profile } = await supabaseAdmin.from('profiles').select(PROFILE_COLUMNS).eq('id', employeeId).maybeSingle()
  if (!profile) {
    ;({ data: profile } = await supabaseAdmin.from('profiles').select(PROFILE_COLUMNS).eq('auth_user_id', employeeId).maybeSingle())
  }
  if (!profile) return null

  const employeeName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim()
  const bank = (profile.bank_account || null) as { accountNumber?: string; bankCode?: string; accountName?: string } | null
  return {
    profileId: profile.id,
    employeeName,
    salary: profile.salary == null ? null : Number(profile.salary),
    mobileNumber: profile.mobile_number || undefined,
    bankAccount:
      bank?.accountNumber && bank?.bankCode
        ? { accountNumber: bank.accountNumber, bankCode: bank.bankCode, accountName: bank.accountName || employeeName }
        : undefined,
  }
}

// One default currency for every payout path: the payroll currency in Settings.
export async function getDefaultPayrollCurrency(): Promise<string> {
  try {
    const settings = await settingsService.getSettings()
    return settings.payroll?.currency || 'GHS'
  } catch {
    return 'GHS'
  }
}

// Paystack signs webhooks with the account's secret key. Transfers use the key saved
// in Settings (or the test key in test mode), so the webhook accepts any key the app
// may have used to send the transfer.
export async function getPaystackWebhookSecrets(): Promise<string[]> {
  const secrets = [
    process.env.PAYSTACK_WEBHOOK_SECRET,
    process.env.PAYSTACK_SECRET_KEY,
    process.env.PAYSTACK_SECRET_TEST_KEY,
  ]
  try {
    const settings = await settingsService.getSettings()
    secrets.push(settings.paymentFacilitator?.providers?.paystack?.credentials?.secretKey)
  } catch (error) {
    console.warn('Could not load Paystack key from settings for webhook check')
  }
  return Array.from(new Set(secrets.filter((s): s is string => typeof s === 'string' && s.length > 0 && s !== '********')))
}
