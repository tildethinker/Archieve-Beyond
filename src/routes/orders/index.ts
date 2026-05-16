import { Hono } from 'hono'
import { getDB } from '../../db/index'
import { orders } from '../../db/schema'
import { eq, and, desc } from 'drizzle-orm'
import { authMiddleware } from '../../middleware/auth'

const ordersRouter = new Hono()

ordersRouter.use('/*', authMiddleware)

// ─── List Orders ──────────────────────────────────────────────────────────────

ordersRouter.get('/', async (c) => {
  const user = c.get('user')
  const db = getDB()

  // FIX BUG-1: await was missing
  const userOrders = await db.query.orders.findMany({
    where: eq(orders.userId, user!.id),
    orderBy: [desc(orders.createdAt)]
  })

  return c.json(userOrders)
})

// ─── Get Single Order ─────────────────────────────────────────────────────────

ordersRouter.get('/:id', async (c) => {
  const user = c.get('user')
  const orderId = c.req.param('id')
  const db = getDB()

  // FIX BUG-1: await was missing
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, orderId), eq(orders.userId, user!.id))
  })

  if (!order) return c.json({ error: 'Order not found' }, 404)
  return c.json(order)
})

// ─── Get Order by Book ID ─────────────────────────────────────────────────────

ordersRouter.get('/book/:bookId', async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('bookId')
  const db = getDB()

  // FIX BUG-1: await was missing
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.bookId, bookId), eq(orders.userId, user!.id))
  })

  if (!order) return c.json({ error: 'Order not found' }, 404)
  return c.json(order)
})

export { ordersRouter as orderRoutes }
