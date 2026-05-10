import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { books, orders } from '../../db/schema'
import { eq, and } from 'drizzle-orm'
import { storefrontClient } from '../../services/shopify/storefront'
import { shopifyAdmin } from '../../services/shopify/admin'
import { authMiddleware } from '../../middleware/auth'
import { env } from '../../utils/env'

const shopifyRouter = new Hono()

// Get available products/variants - PUBLIC endpoint (no auth needed)
shopifyRouter.get('/products', async (c) => {
  try {
    // Try to fetch from Shopify Storefront API if credentials are configured
    if (env.SHOPIFY_STOREFRONT_ACCESS_TOKEN && env.SHOPIFY_STORE_URL) {
      const products = await storefrontClient.getProducts()
      return c.json({ products })
    }

    // Return mock products if no Shopify credentials
    return c.json({
      products: [{
        id: 'gid://shopify/Product/1',
        title: 'Photo Book',
        handle: 'photo-book',
        description: 'Create a custom photo book',
        variants: [
          {
            id: 'gid://shopify/ProductVariant/1',
            title: '10 Page Book',
            price: '999.00',
            currency: 'INR',
            sku: 'PB-10',
            selectedOptions: [{ name: 'Pages', value: '10' }]
          },
          {
            id: 'gid://shopify/ProductVariant/2',
            title: '20 Page Book',
            price: '1799.00',
            currency: 'INR',
            sku: 'PB-20',
            selectedOptions: [{ name: 'Pages', value: '20' }]
          }
        ]
      }]
    })
  } catch (err) {
    console.error('Shopify products error:', err)
    return c.json({ error: 'Failed to fetch products', details: String(err) }, 500)
  }
})

// All other Shopify routes require auth
shopifyRouter.use('/*', authMiddleware)

// Create checkout session
shopifyRouter.post('/checkout', zValidator('json', z.object({
  bookId: z.string(),
  variantId: z.string(),
  customerInfo: z.object({
    email: z.string().email().optional(),
    phone: z.string().optional()
  }).optional()
})), async (c) => {
  const user = c.get('user')
  const { bookId, variantId } = c.req.valid('json')
  const db = getDB()

  const book = db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) {
    return c.json({ error: 'Book not found' }, 404)
  }

  // Get variant details
  const variants = await shopifyAdmin.getProductVariants('gid://shopify/Product/1')
  const variant = variants.find(v => v.id === variantId)

  if (!variant) {
    return c.json({ error: 'Invalid variant' }, 400)
  }

  // Create draft order
  const draftOrder = await shopifyAdmin.createDraftOrder({
    customerId: user!.shopifyCustomerId || '',
    lineItems: [{
      variantId,
      quantity: 1,
      title: `Custom Photo Book - ${book.title}`
    }],
    note: `Book ID: ${bookId}`,
    metafields: [{
      key: 'book_id',
      value: bookId,
      namespace: 'photobook',
      type: 'single_line_text_field'
    }]
  })

  // Store draft order ID in our orders table
  await db.insert(orders).values({
    id: nanoid(),
    userId: user!.id,
    bookId,
    shopifyDraftOrderId: draftOrder.id,
    status: 'pending',
    totalAmount: parseFloat(variant.price),
    currency: variant.currency
  })

  // Update book status
  await db.update(books)
    .set({ status: 'ordered', shopifyVariantId: variantId })
    .where(eq(books.id, bookId))

  return c.json({
    checkoutUrl: `https://${env.SHOPIFY_STORE_URL}/checkout/draft/${draftOrder.id}`,
    draftOrderId: draftOrder.id
  })
})

// Get order status from Shopify
shopifyRouter.get('/order/:orderId', async (c) => {
  const orderId = c.req.param('orderId')

  try {
    const order = await shopifyAdmin.getOrder(orderId)
    return c.json(order)
  } catch {
    return c.json({ error: 'Failed to fetch order from Shopify' }, 500)
  }
})

// Complete draft order (mark as paid after webhook confirmation)
shopifyRouter.post('/complete-order', zValidator('json', z.object({
  draftOrderId: z.string()
})), async (c) => {
  const { draftOrderId } = c.req.valid('json')

  try {
    const order = await shopifyAdmin.completeDraftOrder(draftOrderId)

    // Update our local order record
    const db = getDB()
    await db.update(orders)
      .set({
        shopifyOrderId: order.id,
        status: 'paid',
        updatedAt: Math.floor(Date.now() / 1000)
      })
      .where(eq(orders.shopifyDraftOrderId, draftOrderId))

    return c.json(order)
  } catch {
    return c.json({ error: 'Failed to complete order' }, 500)
  }
})

export { shopifyRouter as shopifyRoutes }