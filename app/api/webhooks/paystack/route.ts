import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { getPaystackWebhookSecrets } from '@/lib/payroll-payout'

type TransferWebhookData = {
  reference?: string
  transfer_code?: string
  failure_reason?: string
}

type FinalPaymentStatus = 'success' | 'failed' | 'reversed'

// Which payment states each webhook event may move an entry out of. Replays and
// out-of-order deliveries hit a state that is not listed and are ignored, so a
// retried transfer.success cannot re-stamp an entry and a late success cannot
// undo a reversal.
const ALLOWED_PREVIOUS: Record<FinalPaymentStatus, Array<string | undefined>> = {
  success: [undefined, 'pending', 'error', 'failed'],
  failed: [undefined, 'pending', 'error'],
  reversed: [undefined, 'pending', 'error', 'success', 'failed'],
}

function signatureMatches(body: string, signature: string, secret: string): boolean {
  const expected = Buffer.from(crypto.createHmac('sha512', secret).update(body).digest('hex'), 'utf8')
  const received = Buffer.from(signature, 'utf8')
  return expected.length === received.length && crypto.timingSafeEqual(expected, received)
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.text()
    const signature = request.headers.get('x-paystack-signature')
    
    if (!signature) {
      console.error('Missing Paystack signature')
      return NextResponse.json({ error: 'Missing signature' }, { status: 400 })
    }

    // Verify webhook signature
    const secrets = await getPaystackWebhookSecrets()
    if (secrets.length === 0) {
      console.error('Paystack webhook secret not configured')
      return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 })
    }

    if (!secrets.some((secret) => signatureMatches(body, signature, secret))) {
      console.error('Invalid Paystack signature')
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
    }

    const event = JSON.parse(body)
    // Paystack puts the event name in `event`; `type` is kept for older test payloads.
    const eventType: string | undefined = event.event || event.type
    console.log('Paystack webhook received:', eventType, event.data?.reference)

    // Handler errors propagate to the catch below, which returns 500 so Paystack retries.
    switch (eventType) {
      case 'transfer.success':
        await applyTransferEvent(event.data, 'success', {
          status: 'paid',
          payment_date: new Date().toISOString(),
          payment: {
            status: 'success',
            transactionId: event.data?.transfer_code,
            completedAt: new Date().toISOString(),
            provider: 'paystack'
          }
        })
        break
      case 'transfer.failed':
        await applyTransferEvent(event.data, 'failed', {
          status: 'cancelled',
          payment: {
            status: 'failed',
            error: event.data?.failure_reason || 'Transfer failed',
            failedAt: new Date().toISOString(),
            provider: 'paystack'
          }
        })
        break
      case 'transfer.reversed':
        await applyTransferEvent(event.data, 'reversed', {
          status: 'cancelled',
          payment: {
            status: 'reversed',
            reversedAt: new Date().toISOString(),
            provider: 'paystack'
          }
        })
        break
      default:
        console.log('Unhandled webhook event type:', eventType)
    }

    return NextResponse.json({ received: true })

  } catch (error) {
    console.error('Webhook processing error:', error)
    return NextResponse.json(
      { error: 'Webhook processing failed' },
      { status: 500 }
    )
  }
}

async function applyTransferEvent(
  transferData: TransferWebhookData | undefined,
  nextPaymentStatus: FinalPaymentStatus,
  update: Record<string, unknown>
) {
  const reference = transferData?.reference
  if (!reference) {
    console.error(`Missing transfer reference for ${nextPaymentStatus} event`)
    return
  }

  const { data, error } = await supabaseAdmin
    .from('payroll_entries')
    .select('id, payment')
    .contains('payment', { reference })
    .order('updated_at', { ascending: false })
    .limit(1)

  if (error) {
    throw error
  }

  if (!data || data.length === 0) {
    console.error('No payroll entry found for transfer reference:', reference)
    return
  }

  const row = data[0]
  const existingPayment = (row.payment || {}) as Record<string, unknown>
  const previousStatus = typeof existingPayment.status === 'string' ? existingPayment.status : undefined
  if (!ALLOWED_PREVIOUS[nextPaymentStatus].includes(previousStatus)) {
    console.log(`Ignoring ${nextPaymentStatus} for ${reference}: payment is already ${previousStatus}`)
    return
  }

  const { error: updateError } = await supabaseAdmin
    .from('payroll_entries')
    .update({
      ...update,
      payment: {
        ...existingPayment,
        ...((update.payment as Record<string, unknown>) || {})
      }
    })
    .eq('id', row.id)

  if (updateError) {
    throw updateError
  }
}
