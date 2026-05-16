import type { Context, Next } from 'hono'
import { verifyJWT } from '../utils/jwt'
import { getDB } from '../db/index'
import { sessions, users } from '../db/schema'
import { eq, and, gt } from 'drizzle-orm'

export async function authMiddleware(c: Context, next: Next) {
  const authHeader = c.req.header('Authorization')
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null

  if (!token) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  try {
    const { userId, sessionId } = await verifyJWT(token)
    const db = getDB()

    // FIX BUG-1: await was missing — session was a Promise, not the actual session object
    const session = await db.query.sessions.findFirst({
      where: and(
        eq(sessions.id, sessionId),
        gt(sessions.expiresAt, new Date())
      )
    })

    if (!session) {
      return c.json({ error: 'Session expired or invalid' }, 401)
    }

    // FIX BUG-1: await was missing — user was a Promise, not the actual user object
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId)
    })

    if (!user) {
      return c.json({ error: 'User not found' }, 401)
    }

    // Store a plain JS object — avoids cyclic reference issues when serializing
    // (Drizzle BunSQLite query results can have internal ORM references)
    c.set('user', {
      id: user.id,
      phone: user.phone,
      email: user.email,
      name: user.name,
      googleId: user.googleId,
      shopifyCustomerId: user.shopifyCustomerId
    })
    c.set('sessionId', session.id)

    await next()
  } catch {
    return c.json({ error: 'Invalid token' }, 401)
  }
}
