import type { Context, Next } from 'hono'
import { env } from '../utils/env'
import { verifyJWT } from '../utils/jwt'
import { getDB } from '../db/index'
import { sessions, users } from '../db/schema'
import { eq } from 'drizzle-orm'

export async function authMiddleware(c: Context, next: Next) {
  const authHeader = c.req.header('Authorization')
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null

  if (!token) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  try {
    const payload = await verifyJWT(token)
    const db = getDB()

    const session = db.query.sessions.findFirst({
      where: eq(sessions.id, payload.sessionId)
    })

    if (!session || session.expiresAt < new Date()) {
      return c.json({ error: 'Session expired' }, 401)
    }

    const user = db.query.users.findFirst({
      where: eq(users.id, session.userId)
    })

    if (!user) {
      return c.json({ error: 'User not found' }, 401)
    }

    c.set('user', user)
    c.set('sessionId', session.id)
    await next()
  } catch {
    return c.json({ error: 'Invalid token' }, 401)
  }
}