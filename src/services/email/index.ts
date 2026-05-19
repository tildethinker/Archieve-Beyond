/**
 * Email service — powered by Brevo Transactional Email (SMTP API)
 * Docs: https://developers.brevo.com/reference/sendtransacemail
 *
 * Exports kept identical to the old Resend file so no other file needs updating.
 */

import { env } from '../../utils/env'

export interface SendEmailOptions {
  to: string
  subject: string
  html: string
  text?: string
}

// ─── Send Email via Brevo ─────────────────────────────────────────────────────

export async function sendEmail(options: SendEmailOptions): Promise<boolean> {
  const { to, subject, html, text } = options

  // Dev / unconfigured: log to console instead of sending
  if (!env.BREVO_API_KEY) {
    console.log(`[DEV] ✉️  Email to      : ${to}`)
    console.log(`[DEV] ✉️  Subject       : ${subject}`)
    console.log(`[DEV] ✉️  Body (preview): ${(text || html).slice(0, 200)}...`)
    return true
  }

  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        sender: {
          name: env.EMAIL_FROM_NAME,
          email: env.EMAIL_FROM
        },
        to: [{ email: to }],
        subject,
        htmlContent: html,
        ...(text && { textContent: text })
      })
    })

    const data = await res.json() as Record<string, unknown>

    if (!res.ok) {
      console.error('[Brevo Email] Error:', data)
      return false
    }

    console.log(`[Brevo Email] Sent to ${to} — messageId: ${data.messageId}`)
    return true

  } catch (err) {
    console.error('[Brevo Email] Exception:', err)
    return false
  }
}

// ─── Magic Link Email Template ────────────────────────────────────────────────

export function buildMagicLinkEmail(magicUrl: string): { html: string; text: string } {
  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Sign in to PhotoBook</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0"
               style="background:#ffffff;border-radius:12px;overflow:hidden;
                      box-shadow:0 2px 8px rgba(0,0,0,0.08);">

          <!-- Header -->
          <tr>
            <td style="background:#4F46E5;padding:32px 40px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;
                         letter-spacing:-0.5px;">📖 PhotoBook</h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:40px 40px 24px;">
              <h2 style="margin:0 0 12px;color:#111827;font-size:20px;font-weight:600;">
                Sign in to your account
              </h2>
              <p style="margin:0 0 24px;color:#6b7280;font-size:15px;line-height:1.6;">
                Click the button below to sign in securely. This link expires in
                <strong>15 minutes</strong> and can only be used once.
              </p>

              <!-- CTA Button -->
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="border-radius:8px;background:#4F46E5;">
                    <a href="${magicUrl}"
                       style="display:inline-block;padding:14px 32px;color:#ffffff;
                              font-size:15px;font-weight:600;text-decoration:none;
                              border-radius:8px;">
                      Sign In to PhotoBook
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:28px 0 0;color:#9ca3af;font-size:13px;line-height:1.5;">
                Or copy and paste this URL into your browser:<br/>
                <a href="${magicUrl}" style="color:#4F46E5;word-break:break-all;">
                  ${magicUrl}
                </a>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:24px 40px 32px;border-top:1px solid #f3f4f6;">
              <p style="margin:0;color:#9ca3af;font-size:12px;line-height:1.5;">
                If you didn't request this sign-in link, you can safely ignore this email.
                Your account is secure.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  const text = [
    'Sign in to PhotoBook',
    '',
    'Click the link below to sign in (expires in 15 minutes):',
    magicUrl,
    '',
    "If you didn't request this, ignore this email — your account is safe."
  ].join('\n')

  return { html, text }
}
