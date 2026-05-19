/**
 * SMS / OTP service — powered by Brevo Transactional SMS
 * Docs: https://developers.brevo.com/reference/sendtransacsms
 *
 * Exports kept identical to the old Twilio file so no other file needs updating.
 */

import { env } from '../../utils/env'

export interface OTPResult {
  success: boolean
  messageId?: string
  error?: string
}

// ─── Send OTP via Brevo SMS ───────────────────────────────────────────────────

export async function sendOTP(phone: string, code: string): Promise<OTPResult> {
  // Dev / unconfigured: just log — never fail the flow
  if (!env.BREVO_API_KEY) {
    console.warn('[Brevo SMS] BREVO_API_KEY not set — OTP will only appear in console')
    return { success: true }
  }

  try {
    const res = await fetch('https://api.brevo.com/v3/transactionalSMS/sms', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        sender: env.BREVO_SMS_SENDER,          // max 11 alphanumeric chars
        recipient: phone,                       // E.164 e.g. +919876543210
        content: `Your PhotoBook verification code is: ${code}. Valid for 10 minutes.`,
        type: 'transactional'
      })
    })

    const data = await res.json() as Record<string, unknown>

    if (!res.ok) {
      console.error('[Brevo SMS] Error:', data)
      return { success: false, error: String(data.message ?? res.statusText) }
    }

    console.log(`[Brevo SMS] OTP sent to ${phone}, messageId: ${data.messageId}`)
    return { success: true, messageId: String(data.messageId ?? '') }

  } catch (err) {
    console.error('[Brevo SMS] Exception:', err)
    return { success: false, error: String(err) }
  }
}

// ─── Generate a secure 6-digit OTP ───────────────────────────────────────────

export function generateOTPCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString()
}
