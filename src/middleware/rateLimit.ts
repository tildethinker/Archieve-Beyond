import type { Context, Next } from 'hono'

const RATE_LIMIT_WINDOW = 60 * 1000 // 1 minute
const RATE_LIMIT_MAX = 100 // requests per window

const requestCounts = new Map<string, { count: number; resetAt: number }>()

export async function rateLimit(c: Context, next: Next) {
  const ip = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || 'unknown'
  const key = `rate:${ip}`

  const now = Date.now()
  const record = requestCounts.get(key)

  if (record && record.resetAt > now) {
    record.count++
    if (record.count > RATE_LIMIT_MAX) {
      return c.json({ error: 'Too many requests' }, 429)
    }
  } else {
    requestCounts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW })
  }

  // Cleanup old records periodically
  if (Math.random() < 0.01) {
    for (const [k, v] of requestCounts.entries()) {
      if (v.resetAt < now) requestCounts.delete(k)
    }
  }

  await next()
}