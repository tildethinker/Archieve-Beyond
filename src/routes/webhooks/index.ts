import { Hono } from 'hono'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { orders, books, photos, users } from '../../db/schema'
import { eq } from 'drizzle-orm'
import { shopifyAdmin } from '../../services/shopify/admin'
import { parseWhatsAppWebhook, verifyWebhook, sendWhatsAppMessage } from '../../services/whatsapp/index'

const webhooksRouter = new Hono()

// Shopify webhook handler
webhooksRouter.post('/shopify', async (c) => {
  const topic = c.req.header('X-Shopify-Topic')
  const domain = c.req.header('X-Shopify-Shop-Domain')
  const body = await c.req.json()

  console.log(`Shopify webhook: ${topic} from ${domain}`)

  switch (topic) {
    case 'orders/paid':
      await handleOrderPaid(body)
      break
    case 'orders/fulfilled':
      await handleOrderFulfilled(body)
      break
    case 'fulfillment_orders/fulfillment_request_accepted':
      await handleFulfillmentRequestAccepted(body)
      break
  }

  return c.json({ received: true })
})

async function handleOrderPaid(order: any) {
  const db = getDB()

  // Find our order by Shopify order ID or metafield
  const bookId = order.metafields?.find((m: any) => m.key === 'book_id')?.value

  if (bookId) {
    await db.update(orders)
      .set({
        shopifyOrderId: order.id,
        status: 'paid',
        totalAmount: parseFloat(order.total_price),
        currency: order.currency,
        updatedAt: new Date()
      })
      .where(eq(orders.bookId, bookId))

    await db.update(books)
      .set({ status: 'paid' })
      .where(eq(books.id, bookId))
  }
}

async function handleOrderFulfilled(order: any) {
  const db = getDB()

  // Extract tracking info
  const lineItems = order.line_items || []
  const fulfillment = order.fulfillments?.[0]

  if (fulfillment?.tracking_number) {
    const bookId = order.metafields?.find((m: any) => m.key === 'book_id')?.value

    if (bookId) {
      await db.update(orders)
        .set({
          status: 'fulfilled',
          trackingNumber: fulfillment.tracking_number,
          trackingUrl: fulfillment.tracking_url,
          fulfillmentStatus: 'fulfilled',
          updatedAt: new Date()
        })
        .where(eq(orders.bookId, bookId))
    }
  }
}

async function handleFulfillmentRequestAccepted(body: any) {
  console.log('Fulfillment request accepted:', body)
}

// WhatsApp webhook verification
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

// WhatsApp webhook handler
webhooksRouter.post('/whatsapp', async (c) => {
  const body = await c.req.json()
  const messageData = parseWhatsAppWebhook(body)

  if (!messageData) {
    return c.json({ received: true })
  }

  console.log('WhatsApp message received:', messageData)

  // Process the message - match by phone number to user
  if (messageData.type === 'image' && messageData.imageUrl) {
    const db = getDB()

    // Find user by phone
    const user = db.query.users.findFirst({
      where: eq(users.phone, messageData.from)
    })

    if (user) {
      // Store the image as a photo in user's library
      await db.insert(photos).values({
        id: nanoid(),
        userId: user.id,
        url: messageData.imageUrl,
        source: 'whatsapp',
        whatsappMessageId: messageData.id
      })

      // Optionally send confirmation back via WhatsApp
      await sendWhatsAppMessage(user.phone, {
        text: {
          body: 'Photo received! You can find it in your photo book library.'
        }
      })
    }
  }

  return c.json({ received: true })
})

export { webhooksRouter as webhookRoutes }