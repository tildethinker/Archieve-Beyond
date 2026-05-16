import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import * as jose from 'jose'
import { createHash } from 'crypto'
import { getDB } from '../../db/index'
import { users, sessions, otps, magicLinkTokens } from '../../db/schema'
import { eq, and, gt } from 'drizzle-orm'
import { signJWT, verifyJWT } from '../../utils/jwt'
import { sendOTP, generateOTPCode } from '../../services/whatsapp/twilio'
import { shopifyAdmin } from '../../services/shopify/admin'
import { sendEmail, buildMagicLinkEmail } from '../../services/email/index'
import { authMiddleware } from '../../middleware/auth'
import { env } from '../../utils/env'

const auth = new Hono()

// ─── Schemas ──────────────────────────────────────────────────────────────────

const phoneSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/, 'Invalid phone number format')
})

const verifySchema = z.object({
  phone: z.string(),
  code: z.string().length(6, 'Code must be 6 digits')
})

// ─── Phone OTP: Send ──────────────────────────────────────────────────────────

auth.post('/send-otp', zValidator('json', phoneSchema), async (c) => {
  const { phone } = c.req.valid('json')
  const db = getDB()

  const code = generateOTPCode()
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000) // 10 minutes

  await db.delete(otps).where(eq(otps.phone, phone))

  await db.insert(otps).values({
    id: nanoid(),
    phone,
    code,
    expiresAt,
    verified: false,
    attempts: 0
  })

  const result = await sendOTP(phone, code)

  if (!result.success && env.NODE_ENV === 'production') {
    return c.json({ error: 'Failed to send OTP' }, 500)
  }

  if (env.NODE_ENV !== 'production') {
    console.log(`[DEV] OTP for ${phone}: ${code}`)
  }

  return c.json({ success: true, message: 'OTP sent successfully' })
})

// ─── Phone OTP: Verify ────────────────────────────────────────────────────────

auth.post('/verify', zValidator('json', verifySchema), async (c) => {
  const { phone, code } = c.req.valid('json')
  const db = getDB()

  // FIX BUG-1: added await — was missing, returned a Promise instead of data
  const otpRecord = await db.query.otps.findFirst({
    where: and(
      eq(otps.phone, phone),
      eq(otps.code, code),
      gt(otps.expiresAt, new Date())
    )
  })

  if (!otpRecord) return c.json({ error: 'Invalid or expired OTP' }, 400)
  if (otpRecord.verified) return c.json({ error: 'OTP already used' }, 400)

  await db.update(otps).set({ verified: true }).where(eq(otps.id, otpRecord.id))

  // FIX BUG-1: added await
  let user = await db.query.users.findFirst({ where: eq(users.phone, phone) })

  let userId: string

  if (!user) {
    let shopifyCustomerId: string | null = null

    if (env.SHOPIFY_ADMIN_ACCESS_TOKEN) {
      try {
        const customer = await shopifyAdmin.createCustomer({
          phone,
          email: `${phone.replace('+', '')}@photobook.app`
        })
        shopifyCustomerId = customer.id
      } catch (err) {
        console.warn('[Auth] Failed to create Shopify customer:', err)
      }
    }

    userId = nanoid()
    // FIX: use Date objects, not Unix integers — schema uses { mode: 'timestamp' }
    await db.insert(users).values({
      id: userId,
      phone,
      email: null,
      name: null,
      shopifyCustomerId
    })
  } else {
    userId = user.id
  }

  const { token } = await createSession(userId)

  // FIX BUG-1: added await
  const userData = await db.query.users.findFirst({ where: eq(users.id, userId) })

  return c.json({
    token,
    user: {
      id: userId,
      phone: userData?.phone || phone,
      email: userData?.email || null,
      name: userData?.name || null
    }
  })
})

// ─── Email Magic Link: Send ───────────────────────────────────────────────────

auth.post('/email/send', zValidator('json', z.object({
  email: z.string().email()
})), async (c) => {
  const { email } = c.req.valid('json')
  const db = getDB()

  const jti = nanoid()
  const magicSecret = new TextEncoder().encode(env.MAGIC_LINK_SECRET)

  const token = await new jose.SignJWT({ email, jti })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(magicSecret)

  const tokenHash = createHash('sha256').update(token).digest('hex')
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000)

  await db.insert(magicLinkTokens).values({ id: jti, email, tokenHash, expiresAt })

  const magicUrl = `${env.FRONTEND_URL}/auth/email?token=${encodeURIComponent(token)}`
  const { html, text } = buildMagicLinkEmail(magicUrl)

  const sent = await sendEmail({ to: email, subject: 'Sign in to PhotoBook', html, text })

  if (!sent && env.NODE_ENV === 'production') {
    return c.json({ error: 'Failed to send email' }, 500)
  }

  return c.json({ success: true, message: 'Magic link sent to your email' })
})

// ─── Email Magic Link: Verify ─────────────────────────────────────────────────

auth.get('/email/verify', async (c) => {
  const tokenParam = c.req.query('token')
  if (!tokenParam) return c.json({ error: 'Missing token' }, 400)

  const db = getDB()

  try {
    const magicSecret = new TextEncoder().encode(env.MAGIC_LINK_SECRET)
    const { payload } = await jose.jwtVerify(tokenParam, magicSecret)
    const { email, jti } = payload as { email: string; jti: string }

    const record = await db.query.magicLinkTokens.findFirst({
      where: eq(magicLinkTokens.id, jti)
    })

    if (!record) return c.json({ error: 'Invalid or expired link' }, 400)
    if (record.consumedAt) return c.json({ error: 'Link already used' }, 400)

    const incomingHash = createHash('sha256').update(tokenParam).digest('hex')
    if (incomingHash !== record.tokenHash) return c.json({ error: 'Invalid token' }, 400)

    await db.update(magicLinkTokens)
      .set({ consumedAt: new Date() })
      .where(eq(magicLinkTokens.id, jti))

    let user = await db.query.users.findFirst({ where: eq(users.email, email) })
    let userId: string

    if (!user) {
      userId = nanoid()
      await db.insert(users).values({
        id: userId,
        phone: `email_${userId}`,    // placeholder — schema requires phone NOT NULL
        email,
        name: null,
        shopifyCustomerId: null
      })
    } else {
      userId = user.id
      if (!user.email) {
        await db.update(users).set({ email }).where(eq(users.id, userId))
      }
    }

    const { token } = await createSession(userId)
    const userData = await db.query.users.findFirst({ where: eq(users.id, userId) })

    return c.json({
      token,
      user: {
        id: userId,
        phone: userData?.phone || null,
        email: userData?.email || email,
        name: userData?.name || null
      }
    })
  } catch (err) {
    console.error('[Auth] Magic link verify error:', err)
    return c.json({ error: 'Invalid or expired link' }, 400)
  }
})

// ─── Google Sign-In ───────────────────────────────────────────────────────────

auth.post('/google', zValidator('json', z.object({
  idToken: z.string()
})), async (c) => {
  const { idToken } = c.req.valid('json')

  if (!env.GOOGLE_OAUTH_CLIENT_ID) {
    return c.json({ error: 'Google sign-in is not configured' }, 503)
  }

  try {
    const googlePayload = await verifyGoogleToken(idToken)
    const db = getDB()

    // Find by googleId, then fall back to email match (auto-link)
    let user = await db.query.users.findFirst({
      where: eq(users.googleId, googlePayload.sub)
    })

    if (!user && googlePayload.email) {
      user = await db.query.users.findFirst({
        where: eq(users.email, googlePayload.email)
      })
    }

    let userId: string

    if (!user) {
      userId = nanoid()
      await db.insert(users).values({
        id: userId,
        phone: `google_${userId}`,    // placeholder
        email: googlePayload.email,
        name: googlePayload.name || null,
        googleId: googlePayload.sub,
        shopifyCustomerId: null
      })
    } else {
      userId = user.id
      const updates: Record<string, unknown> = {}
      if (!user.googleId) updates.googleId = googlePayload.sub
      if (!user.name && googlePayload.name) updates.name = googlePayload.name
      if (!user.email && googlePayload.email) updates.email = googlePayload.email
      if (Object.keys(updates).length > 0) {
        await db.update(users).set(updates).where(eq(users.id, userId))
      }
    }

    const { token } = await createSession(userId)
    const userData = await db.query.users.findFirst({ where: eq(users.id, userId) })

    return c.json({
      token,
      user: {
        id: userId,
        phone: userData?.phone || null,
        email: userData?.email || null,
        name: userData?.name || null
      }
    })
  } catch (err) {
    console.error('[Auth] Google sign-in error:', err)
    return c.json({ error: 'Google authentication failed' }, 401)
  }
})

// ─── Token Refresh ────────────────────────────────────────────────────────────

auth.post('/refresh', async (c) => {
  const authHeader = c.req.header('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing token' }, 401)
  }

  const token = authHeader.slice(7)
  const db = getDB()

  try {
    const payload = await verifyJWT(token)

    const session = await db.query.sessions.findFirst({
      where: and(
        eq(sessions.id, payload.sessionId),
        gt(sessions.expiresAt, new Date())
      )
    })

    if (!session) return c.json({ error: 'Session expired or not found' }, 401)

    const newToken = await signJWT({ userId: payload.userId, sessionId: payload.sessionId })
    return c.json({ token: newToken })
  } catch {
    return c.json({ error: 'Invalid token' }, 401)
  }
})

// ─── Get Current User ─────────────────────────────────────────────────────────

// FIX BUG-2: authMiddleware now applied — c.get('user') was always undefined before
auth.get('/me', authMiddleware, async (c) => {
  const user = c.get('user')
  return c.json({ user })
})

// ─── Logout ───────────────────────────────────────────────────────────────────

// FIX BUG-2: authMiddleware now applied — c.get('sessionId') was always undefined before
auth.post('/logout', authMiddleware, async (c) => {
  const sessionId = c.get('sessionId')
  const db = getDB()
  await db.delete(sessions).where(eq(sessions.id, sessionId))
  return c.json({ success: true })
})

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function createSession(userId: string): Promise<{ token: string; sessionId: string }> {
  const db = getDB()
  const sessionId = nanoid()
  // FIX: use Date objects, not Unix integers
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)

  await db.insert(sessions).values({ id: sessionId, userId, expiresAt })

  const token = await signJWT({ userId, sessionId })
  return { token, sessionId }
}

// Google JWK cache (refreshed every 1 hour)
let googleKeysCache: { keys: jose.JWK[]; fetchedAt: number } | null = null

async function verifyGoogleToken(idToken: string) {
  const now = Date.now()

  if (!googleKeysCache || now - googleKeysCache.fetchedAt > 3600 * 1000) {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/certs')
    const data = await res.json() as { keys: jose.JWK[] }
    googleKeysCache = { keys: data.keys, fetchedAt: now }
  }

  const JWKS = jose.createLocalJWKSet({ keys: googleKeysCache.keys })

  const { payload } = await jose.jwtVerify(idToken, JWKS, {
    audience: env.GOOGLE_OAUTH_CLIENT_ID,
    issuer: ['accounts.google.com', 'https://accounts.google.com']
  })

  if (!payload.email_verified) throw new Error('Google email not verified')

  return {
    sub: payload.sub as string,
    email: payload.email as string,
    name: payload.name as string | undefined
  }
}

export { auth as authRoutes }
