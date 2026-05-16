import { Hono } from 'hono'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { orders, books, photos, users } from '../../db/schema'
import { eq } from 'drizzle-orm'
import { parseWhatsAppWebhook, verifyWebhook, sendWhatsAppMessage } from '../../services/whatsapp/index'
import { env } from '../../utils/env'

const webhooksRouter = new Hono()

// ─── Shopify Webhook ──────────────────────────────────────────────────────────

webhooksRouter.post('/shopify', async (c) => {
  // FEAT-6: HMAC verification — read raw body first, then parse
  const rawBody = await c.req.text()
  const hmacHeader = c.req.header('X-Shopify-Hmac-Sha256') || ''

  if (!(await verifyShopifyHmac(rawBody, hmacHeader))) {
    console.warn('[Webhook] Invalid Shopify HMAC signature')
    return c.json({ error: 'Unauthorized' }, 401)
  }

  const body = JSON.parse(rawBody)
  const topic = c.req.header('X-Shopify-Topic')
  const domain = c.req.header('X-Shopify-Shop-Domain')

  console.log(`[Webhook] Shopify ${topic} from ${domain}`)

  switch (topic) {
    case 'orders/paid':
      await handleOrderPaid(body)
      break
    case 'orders/fulfilled':
      await handleOrderFulfilled(body)
      break
    case 'orders/cancelled':
      // FEAT-12: handle order cancellations
      await handleOrderCancelled(body)
      break
    case 'fulfillment_orders/fulfillment_request_accepted':
      console.log('[Webhook] Fulfillment request accepted:', body?.id)
      break
    default:
      console.log(`[Webhook] Unhandled topic: ${topic}`)
  }

  return c.json({ received: true })
})

// ─── orders/paid ─────────────────────────────────────────────────────────────

async function handleOrderPaid(order: any) {
  const db = getDB()

  const bookId = order.note_attributes?.find((a: any) => a.name === 'book_project_id')?.value
    || order.metafields?.find((m: any) => m.key === 'book_id')?.value

  if (!bookId) {
    console.warn('[Webhook] orders/paid — no bookId found in order', order.id)
    return
  }

  // FEAT-8: Idempotency — if already processed with a Shopify order ID, skip
  const existing = await db.query.orders.findFirst({
    where: eq(orders.bookId, bookId)
  })

  if (existing?.shopifyOrderId === String(order.id)) {
    console.log('[Webhook] orders/paid already processed for', order.id)
    return
  }

  // FIX BUG-5: updatedAt uses new Date() — schema uses mode:'timestamp' (Date object)
  await db.update(orders)
    .set({
      shopifyOrderId: String(order.id),
      status: 'paid',
      totalAmount: parseFloat(order.total_price),
      currency: order.currency,
      updatedAt: new Date()
    })
    .where(eq(orders.bookId, bookId))

  // FIX BUG-3: books schema only allows 'draft'|'preview'|'ordered' — NOT 'paid'
  await db.update(books)
    .set({ status: 'ordered', updatedAt: new Date() })
    .where(eq(books.id, bookId))

  console.log('[Webhook] Order paid processed for book:', bookId)
}

// ─── orders/fulfilled ─────────────────────────────────────────────────────────

async function handleOrderFulfilled(order: any) {
  const db = getDB()

  const bookId = order.note_attributes?.find((a: any) => a.name === 'book_project_id')?.value
    || order.metafields?.find((m: any) => m.key === 'book_id')?.value

  const fulfillment = order.fulfillments?.[0]

  if (bookId && fulfillment?.tracking_number) {
    // FIX BUG-5: updatedAt is Date object
    await db.update(orders)
      .set({
        status: 'fulfilled',
        trackingNumber: fulfillment.tracking_number,
        trackingUrl: fulfillment.tracking_url || null,
        fulfillmentStatus: 'fulfilled',
        updatedAt: new Date()
      })
      .where(eq(orders.bookId, bookId))

    console.log('[Webhook] Order fulfilled for book:', bookId, '| tracking:', fulfillment.tracking_number)
  }
}

// ─── orders/cancelled ────────────────────────────────────────────────────────

async function handleOrderCancelled(order: any) {
  const db = getDB()

  const bookId = order.note_attributes?.find((a: any) => a.name === 'book_project_id')?.value
    || order.metafields?.find((m: any) => m.key === 'book_id')?.value

  if (!bookId) return

  await db.update(orders)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(eq(orders.bookId, bookId))

  // Reset book to draft so user can re-order
  await db.update(books)
    .set({ status: 'draft', updatedAt: new Date() })
    .where(eq(books.id, bookId))

  console.log('[Webhook] Order cancelled for book:', bookId)
}

// ─── WhatsApp Webhook Verification (GET) ─────────────────────────────────────

webhooksRouter.get('/whatsapp', async (c) => {
  const mode = c.req.query('hub.mode')
  const token = c.req.query('hub.verify_token')
  const challenge = c.req.query('hub.challenge')

  if (!verifyWebhook(token || '')) {
    return c.json({ error: 'Forbidden' }, 403)
  }

  if (mode === 'subscribe') {
    return c.text(challenge || 'ok')
  }

  return c.json({ error: 'Unknown mode' }, 400)
})

// ─── WhatsApp Webhook Handler (POST) ─────────────────────────────────────────

webhooksRouter.post('/whatsapp', async (c) => {
  // FEAT-7: WhatsApp signature verification
  const rawBody = await c.req.text()
  const sigHeader = c.req.header('X-Hub-Signature-256') || ''

  if (!(await verifyWhatsAppSignature(rawBody, sigHeader))) {
    console.warn('[Webhook] Invalid WhatsApp signature')
    return c.json({ error: 'Forbidden' }, 403)
  }

  const body = JSON.parse(rawBody)
  const messageData = parseWhatsAppWebhook(body)

  if (!messageData) return c.json({ received: true })

  console.log('[Webhook] WhatsApp message:', messageData.type, 'from', messageData.from)

  // Process image messages — store in user's photo library
  if (messageData.type === 'image' && messageData.imageUrl) {
    const db = getDB()

    // FIX BUG-1: await was missing
    const user = await db.query.users.findFirst({
      where: eq(users.phone, messageData.from)
    })

    if (user) {
      await db.insert(photos).values({
        id: nanoid(),
        userId: user.id,
        url: messageData.imageUrl,
        source: 'whatsapp',
        whatsappMessageId: messageData.id
      })

      await sendWhatsAppMessage(user.phone, {
        text: { body: '📸 Photo received! Find it in your photo book library.' }
      })

      console.log('[Webhook] WhatsApp photo saved for user:', user.id)
    } else {
      console.warn('[Webhook] WhatsApp message from unknown phone:', messageData.from)
    }
  }

  return c.json({ received: true })
})

// ─── Security Helpers ─────────────────────────────────────────────────────────

// FEAT-6: Verify Shopify HMAC-SHA256 signature
async function verifyShopifyHmac(rawBody: string, hmacHeader: string): Promise<boolean> {
  if (!env.SHOPIFY_API_SECRET) {
    if (env.NODE_ENV === 'production') {
      console.error('[Webhook] SHOPIFY_API_SECRET not set — rejecting all Shopify webhooks in prod')
      return false
    }
    return true // Skip verification in dev if secret not configured
  }

  if (!hmacHeader) return false

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.SHOPIFY_API_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )

    const signature = await crypto.subtle.sign(
      'HMAC', key,
      new TextEncoder().encode(rawBody)
    )

    const computed = btoa(String.fromCharCode(...new Uint8Array(signature)))
    return computed === hmacHeader
  } catch {
    return false
  }
}

// FEAT-7: Verify WhatsApp X-Hub-Signature-256 header
async function verifyWhatsAppSignature(rawBody: string, sigHeader: string): Promise<boolean> {
  if (!env.WHATSAPP_APP_SECRET) return true // Skip if not configured

  const expected = sigHeader.replace('sha256=', '')
  if (!expected) return false

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.WHATSAPP_APP_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )

    const signature = await crypto.subtle.sign(
      'HMAC', key,
      new TextEncoder().encode(rawBody)
    )

    const computed = Array.from(new Uint8Array(signature))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('')

    return computed === expected
  } catch {
    return false
  }
}

export { webhooksRouter as webhookRoutes }
