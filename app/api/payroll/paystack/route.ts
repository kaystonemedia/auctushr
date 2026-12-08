import { NextRequest, NextResponse } from 'next/server'
import { genericPaymentService, GenericPayrollItem } from '@/lib/generic-payment-service'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireRole } from '@/lib/api-auth'
import { getBiweeklyPeriodForDate, periodStartDateString, periodEndDateString } from '@/lib/pay-periods'
import { getDefaultPayrollCurrency, loadPayoutRecipient } from '@/lib/payroll-payout'

export async function POST(request: NextRequest) {
  const auth = await requireRole(request, ['admin'])
  if (auth.error) return auth.error

  try {
    const requestedItems: GenericPayrollItem[] = await request.json()

    // Validate the request
    if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
      return NextResponse.json(
        { error: 'Invalid payroll items provided' },
        { status: 400 }
      )
    }

    const defaultCurrency = await getDefaultPayrollCurrency()
    const currentPeriod = getBiweeklyPeriodForDate(new Date())
    const periodStart = periodStartDateString(currentPeriod)
    const periodEnd = periodEndDateString(currentPeriod)

    // The browser only chooses who to pay and how much. The recipient (name,
    // bank account, mobile number) always comes from the employee's profile, so
    // a tampered request cannot redirect money to another account.
    const payrollItems: GenericPayrollItem[] = []
    for (const item of requestedItems) {
      const amount = Number(item?.netSalary)
      if (!item?.employeeId || typeof item.employeeId !== 'string' || !Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json(
          { error: 'Each payroll item needs an employeeId and a positive netSalary' },
          { status: 400 }
        )
      }

      const recipient = await loadPayoutRecipient(item.employeeId)
      if (!recipient) {
        return NextResponse.json({ error: `Employee ${item.employeeId} not found` }, { status: 400 })
      }
      const { profileId, employeeName, salary, bankAccount, mobileNumber } = recipient
      if (salary != null && amount > salary) {
        return NextResponse.json(
          { error: `Amount for ${employeeName || profileId} is higher than their salary on file` },
          { status: 400 }
        )
      }
      if (!bankAccount && !mobileNumber) {
        return NextResponse.json(
          { error: `${employeeName || profileId} has no bank account or mobile number on their profile` },
          { status: 400 }
        )
      }

      // Never pay the same person twice for one pay period. 'processed' alone is
      // not enough to block: payslip generation also saves entries as processed.
      const { data: periodRows, error: periodError } = await supabaseAdmin
        .from('payroll_entries')
        .select('status, payment')
        .eq('employee_id', profileId)
        .eq('period_start_date', periodStart)
        .eq('period_end_date', periodEnd)
      // If this check cannot run, do not pay: an empty result would allow paying twice
      if (periodError) {
        return NextResponse.json(
          { error: `Could not check earlier payments for ${employeeName || profileId}; nothing was paid. Try again.` },
          { status: 503 }
        )
      }
      const alreadyPaid = (periodRows || []).some((row) => {
        const paymentStatus = (row.payment as { status?: string; simulated?: boolean } | null)?.status
        return row.status === 'paid' || paymentStatus === 'success' || paymentStatus === 'pending'
      })
      if (alreadyPaid) {
        return NextResponse.json(
          { error: `${employeeName || profileId} has already been paid (or a payment is in progress) for this pay period` },
          { status: 409 }
        )
      }

      payrollItems.push({
        employeeId: profileId,
        employeeName,
        netSalary: amount,
        currency: item.currency || defaultCurrency,
        mobileNumber,
        bankAccount
      })
    }

    // Process payments using the configured provider
    const results = await genericPaymentService.processPayrollPayment(payrollItems)

    // Record every payout in payroll_entries so the webhook can reconcile it. Money may
    // already have moved, so a failed write is reported back instead of being ignored.
    const unrecorded: Array<{ employeeId: string; reference: string | null; error: string }> = []
    {
      const itemByEmployeeId = new Map<string, GenericPayrollItem>()
      for (const item of payrollItems) {
        itemByEmployeeId.set(item.employeeId, item)
      }

      for (const result of results) {
        const original = itemByEmployeeId.get(result.employeeId)
        if (!original) continue
        const provider = result.provider
        const payment = {
          provider,
          status: result.simulated ? 'simulated' : result.status,
          simulated: Boolean(result.simulated),
          reference: result.reference || null,
          transactionId: result.transactionId || null,
          error: result.error || null,
          currency: original.currency,
          employeeName: original.employeeName,
          updatedAt: new Date().toISOString()
        }

        const { data: existingRows, error: lookupError } = await supabaseAdmin
          .from('payroll_entries')
          .select('id, payment')
          .eq('employee_id', original.employeeId)
          .eq('period_start_date', periodStart)
          .eq('period_end_date', periodEnd)
          .order('updated_at', { ascending: false })
          .limit(1)

        // A simulated (test mode) payout moved no money, so it must not mark the entry paid.
        const nextStatus = result.simulated
          ? null
          : result.status === 'success' ? 'paid' : result.status === 'pending' ? 'processed' : 'cancelled'
        const paymentDate = nextStatus === 'paid' ? new Date().toISOString() : null

        let writeError = lookupError
        if (lookupError) {
          // reported below
        } else if (existingRows && existingRows.length > 0) {
          ;({ error: writeError } = await supabaseAdmin
            .from('payroll_entries')
            .update({
              ...(nextStatus ? { status: nextStatus } : {}),
              ...(paymentDate ? { payment_date: paymentDate } : {}),
              payment: {
                ...((existingRows[0].payment || {}) as Record<string, unknown>),
                ...payment
              }
            })
            .eq('id', existingRows[0].id))
        } else {
          ;({ error: writeError } = await supabaseAdmin.from('payroll_entries').insert({
            employee_id: original.employeeId,
            period_start_date: periodStart,
            period_end_date: periodEnd,
            pay_frequency: 'biweekly',
            net_salary: original.netSalary,
            status: nextStatus || 'pending',
            ...(paymentDate ? { payment_date: paymentDate } : {}),
            payment
          }))
        }

        if (writeError) {
          console.error('Payout not recorded in payroll_entries:', original.employeeId, result.reference || 'no reference', writeError.message)
          unrecorded.push({ employeeId: original.employeeId, reference: result.reference || null, error: writeError.message })
        }
      }
    }
    
    // Check if all payments were successful
    const successCount = results.filter(result => result.status === 'success').length
    const errorCount = results.filter(result => result.status === 'error').length
    const pendingCount = results.filter(result => result.status === 'pending').length
    
    const response = {
      total: results.length,
      simulated: results.filter(result => result.simulated).length,
      successful: successCount,
      failed: errorCount,
      pending: pendingCount,
      // Payouts that were sent but could not be saved; check them by reference in Paystack
      unrecorded,
      results: results
    }

    // Return appropriate status code
    if (errorCount === 0 && pendingCount === 0) {
      return NextResponse.json(response, { status: 200 })
    } else if (successCount === 0 && pendingCount === 0) {
      return NextResponse.json(response, { status: 400 })
    } else {
      return NextResponse.json(response, { status: 207 }) // Multi-status
    }

  } catch (error) {
    console.error('Payroll payment API error:', error)
    return NextResponse.json(
      { 
        error: 'Internal server error',
        message: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    )
  }
}

// GET endpoint to check account balance
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['admin'])
  if (auth.error) return auth.error

  try {
    const balance = await genericPaymentService.getAccountBalance()
    
    return NextResponse.json({
      balance: balance,
      message: 'Account balance retrieved successfully'
    })
  } catch (error) {
    console.error('Error fetching account balance:', error)
    return NextResponse.json(
      { 
        error: 'Failed to fetch account balance',
        message: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    )
  }
} 