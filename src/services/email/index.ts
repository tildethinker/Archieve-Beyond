import { env } from '../../utils/env'

export interface SendEmailOptions {
  to: string
  subject: string
  html: string
  text?: string
}

// ─── Send Email via Resend REST API ──────────────────────────────────────────
// Uses Resend's simple REST API — no SDK needed.
// Sign up at https://resend.com and add RESEND_API_KEY to .env

export async function sendEmail(options: SendEmailOptions): Promise<boolean> {
  const { to, subject, html, text } = options

  // In development without a Resend key, log the email instead
  if (!env.RESEND_API_KEY) {
    console.log(`[DEV] Email to ${to}`)
    console.log(`[DEV] Subject: ${subject}`)
    console.log(`[DEV] Body: ${text || html}`)
    return true
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to,
        subject,
        html,
        ...(text && { text })
      })
    })

    if (!res.ok) {
      const err = await res.text()
      console.error('[Email] Resend error:', err)
      return false
    }

    return true
  } catch (err) {
    console.error('[Email] Failed to send email:', err)
    return false
  }
}

// ─── Magic Link Email Template ─────────────────────────────────────────────────

export function buildMagicLinkEmail(magicUrl: string): { html: string; text: string } {
  const html = `
<!DOCTYPE html>
<html>
<body style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #333;">Sign in to PhotoBook</h2>
  <p>Click the button below to sign in. This link expires in 15 minutes.</p>
  <a href="${magicUrl}"
     style="display:inline-block; padding:12px 24px; background:#4F46E5; color:white;
            text-decoration:none; border-radius:6px; font-weight:bold;">
    Sign In
  </a>
  <p style="margin-top:24px; color:#666; font-size:13px;">
    Or copy this link into your browser:<br/>
    <a href="${magicUrl}" style="color:#4F46E5;">${magicUrl}</a>
  </p>
  <p style="color:#999; font-size:12px;">
    If you didn't request this, you can safely ignore this email.
  </p>
</body>
</html>`

  const text = `Sign in to PhotoBook\n\nClick this link to sign in (expires in 15 minutes):\n${magicUrl}\n\nIf you didn't request this, ignore this email.`

  return { html, text }
}
