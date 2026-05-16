import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { prettyJSON } from 'hono/pretty-json'

import { authRoutes } from './routes/auth/index'
import { photoRoutes } from './routes/photos/index'
import { bookRoutes } from './routes/books/index'
import { orderRoutes } from './routes/orders/index'
import { shopifyRoutes } from './routes/shopify/index'
import { webhookRoutes } from './routes/webhooks/index'
import { aiRoutes } from './routes/ai/index'
import { qrRoutes } from './routes/qr/index'
import { flipbookRoutes } from './routes/flipbook/index'
import { errorHandler } from './middleware/error'
import { rateLimit } from './middleware/rateLimit'
import { getDB } from './db/index'
import { sessions, otps, magicLinkTokens } from './db/schema'
import { lt } from 'drizzle-orm'
import { env } from './utils/env'

const app = new Hono()

// ─── Global Middleware ────────────────────────────────────────────────────────

app.use('*', logger())
app.use('*', prettyJSON())
app.use('*', cors({
  origin: env.FRONTEND_URL,
  credentials: true
}))
app.use('*', rateLimit)

// ─── Routes ───────────────────────────────────────────────────────────────────

app.route('/api/auth', authRoutes)
app.route('/api/photos', photoRoutes)
app.route('/api/books', bookRoutes)
app.route('/api/orders', orderRoutes)
app.route('/api/shopify', shopifyRoutes)
app.route('/api/webhooks', webhookRoutes)
app.route('/api/ai', aiRoutes)
app.route('/api/qr', qrRoutes)
app.route('/api/flipbook', flipbookRoutes)   // FEAT-4: public flipbook preview

// ─── Health Check ─────────────────────────────────────────────────────────────
// FEAT-13: Improved — checks DB connectivity and reports status

app.get('/api/health', async (c) => {
  const checks: Record<string, string> = {}
  let overallOk = true

  // Check DB
  try {
    const db = getDB()
    await db.query.sessions.findFirst()
    checks.database = 'ok'
  } catch (err) {
    checks.database = 'error'
    overallOk = false
    console.error('[Health] DB check failed:', err)
  }

  return c.json({
    status: overallOk ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    checks
  }, overallOk ? 200 : 503)
})

// ─── Not Found / Error ────────────────────────────────────────────────────────

app.notFound((c) => c.json({ error: 'Not Found' }, 404))
app.onError(errorHandler)

// ─── Startup Cleanup Job ──────────────────────────────────────────────────────
// FEAT-11: Remove expired sessions, OTPs, and magic link tokens on startup
// and then every 24 hours. Keeps the DB tidy without a full job queue.

async function runCleanup() {
  try {
    const db = getDB()
    const now = new Date()

    const [delSessions, delOtps, delTokens] = await Promise.all([
      db.delete(sessions).where(lt(sessions.expiresAt, now)),
      db.delete(otps).where(lt(otps.expiresAt, now)),
      db.delete(magicLinkTokens).where(lt(magicLinkTokens.expiresAt, now))
    ])

    console.log('[Cleanup] Expired sessions, OTPs, and magic link tokens removed')
  } catch (err) {
    console.error('[Cleanup] Failed:', err)
  }
}

// Run once at startup, then every 24 hours
runCleanup()
setInterval(runCleanup, 24 * 60 * 60 * 1000)

// ─── Export ───────────────────────────────────────────────────────────────────

export default {
  port: Number(env.PORT) || 3000,
  fetch: app.fetch
}
