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
import { errorHandler } from './middleware/error'
import { rateLimit } from './middleware/rateLimit'

const app = new Hono()

app.use('*', logger())
app.use('*', prettyJSON())
app.use('*', cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true
}))
app.use('*', rateLimit)

app.route('/api/auth', authRoutes)
app.route('/api/photos', photoRoutes)
app.route('/api/books', bookRoutes)
app.route('/api/orders', orderRoutes)
app.route('/api/shopify', shopifyRoutes)
app.route('/api/webhooks', webhookRoutes)
app.route('/api/ai', aiRoutes)
app.route('/api/qr', qrRoutes)

app.get('/api/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }))

app.notFound((c) => c.json({ error: 'Not Found' }, 404))
app.onError(errorHandler)

export default {
  port: Number(process.env.PORT) || 3000,
  fetch: app.fetch
}