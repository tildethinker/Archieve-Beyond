import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { users, sessions, otps } from '../../db/schema'
import { eq, and, gt } from 'drizzle-orm'
import { signJWT } from '../../utils/jwt'
import { sendOTP, generateOTPCode } from '../../services/whatsapp/twilio'
import { shopifyAdmin } from '../../services/shopify/admin'
import { env } from '../../utils/env'

const auth = new Hono()

const phoneSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/, 'Invalid phone number format')
})

const verifySchema = z.object({
  phone: z.string(),
  code: z.string().length(6, 'Code must be 6 digits')
})

// Send OTP
auth.post('/send-otp', zValidator('json', phoneSchema), async (c) => {
  const { phone } = c.req.valid('json')
  const db = getDB()

  // Generate code
  const code = generateOTPCode()
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000) // 10 minutes

  // Delete existing OTPs for this phone first (SQLite compatible)
  await db.delete(otps).where(eq(otps.phone, phone))

  // Store new OTP
  await db.insert(otps).values({
    id: nanoid(),
    phone,
    code,
    expiresAt,
    verified: false,
    attempts: 0
  })

  // Send OTP via Twilio
  const result = await sendOTP(phone, code)

  if (!result.success && env.NODE_ENV === 'production') {
    return c.json({ error: 'Failed to send OTP' }, 500)
  }

  // In dev, log the code so we can test without Twilio
  if (env.NODE_ENV !== 'production') {
    console.log(`[DEV] OTP for ${phone}: ${code}`)
  }

  return c.json({ success: true, message: 'OTP sent successfully' })
})

// Verify OTP
auth.post('/verify', zValidator('json', verifySchema), async (c) => {
  const { phone, code } = c.req.valid('json')
  const db = getDB()

  // Find valid OTP
  const otpRecord = db.query.otps.findFirst({
    where: and(
      eq(otps.phone, phone),
      eq(otps.code, code),
      gt(otps.expiresAt, new Date())
    )
  })

  if (!otpRecord) {
    return c.json({ error: 'Invalid or expired OTP' }, 400)
  }

  if (otpRecord.verified) {
    return c.json({ error: 'OTP already used' }, 400)
  }

  // Mark OTP as verified
  await db.update(otps)
    .set({ verified: true })
    .where(eq(otps.id, otpRecord.id))

  // Find or create user
  let user = db.query.users.findFirst({
    where: eq(users.phone, phone)
  })

  let userId: string

  if (!user) {
    // Create Shopify customer if we have admin access
    let shopifyCustomerId: string | null = null

    if (env.SHOPIFY_ADMIN_ACCESS_TOKEN) {
      try {
        const customer = await shopifyAdmin.createCustomer({
          phone,
          email: `${phone}@photobook.app` // Temporary email
        })
        shopifyCustomerId = customer.id
      } catch (err) {
        console.warn('Failed to create Shopify customer:', err)
      }
    }

    const newUserId = nanoid()
    const now = Math.floor(Date.now() / 1000)

    await db.insert(users).values({
      id: newUserId,
      phone,
      email: null,
      name: null,
      shopifyCustomerId,
      createdAt: now,
      updatedAt: now
    })

    userId = newUserId
  } else {
    userId = user.id
  }

  // Create session
  const sessionId = nanoid()
  const expiresAt = Math.floor((Date.now() + 7 * 24 * 60 * 60 * 1000) / 1000) // 7 days in Unix timestamp

  await db.insert(sessions).values({
    id: sessionId,
    userId,
    expiresAt,
    createdAt: Math.floor(Date.now() / 1000)
  })

  // Generate JWT
  const token = await signJWT({ userId, sessionId })

  // Fetch the user to return proper data
  const userData = db.query.users.findFirst({
    where: eq(users.id, userId)
  })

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

// Get current user
auth.get('/me', async (c) => {
  const user = c.get('user')
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  return c.json({ user })
})

// Logout
auth.post('/logout', async (c) => {
  const sessionId = c.get('sessionId')
  if (!sessionId) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  const db = getDB()
  await db.delete(sessions).where(eq(sessions.id, sessionId))

  return c.json({ success: true })
})

export { auth as authRoutes }