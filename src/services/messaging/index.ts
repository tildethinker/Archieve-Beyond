// Re-export from the Brevo SMS implementation.
// This is the canonical import path for messaging — use this in all routes.
export { sendOTP, generateOTPCode } from '../whatsapp/twilio'
export type { OTPResult } from '../whatsapp/twilio'
