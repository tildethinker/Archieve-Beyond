import type { Context } from 'hono'

export function errorHandler(err: Error, c: Context) {
  console.error('Error:', err)

  if (err.name === 'ZodError') {
    return c.json({
      error: 'Validation error',
      details: err.message
    }, 400)
  }

  if (err.name === ' ShopifyError' || err.message.includes('Shopify')) {
    return c.json({
      error: 'Shopify API error',
      details: err.message
    }, 502)
  }

  return c.json({
    error: 'Internal server error',
    details: process.env.NODE_ENV === 'development' ? err.message : undefined
  }, 500)
}