import twilio from 'twilio'
import { env } from '../../utils/env'

const twilioClient = env.TWILIO_ACCOUNT_SID ? twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN) : null

export interface OTPResult {
  success: boolean
  messageId?: string
  error?: string
}

export async function sendOTP(phone: string, code: string): Promise<OTPResult> {
  if (!twilioClient) {
    console.warn('Twilio not configured, skipping OTP send')
    return { success: true }
  }

  try {
    const message = await twilioClient.messages.create({
      body: `Your Photo Book verification code is: ${code}`,
      from: env.TWILIO_PHONE_NUMBER,
      to: phone
    })

    return { success: true, messageId: message.sid }
  } catch (error) {
    console.error('Failed to send OTP:', error)
    return { success: false, error: String(error) }
  }
}

export function generateOTPCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString()
}