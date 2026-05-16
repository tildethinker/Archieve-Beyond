import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core'

// Users table - synced with Shopify customer
export const users = sqliteTable('users', {
  id: text('id').primaryKey(), // nanoid
  phone: text('phone').unique().notNull(),
  email: text('email'),
  name: text('name'),
  googleId: text('google_id').unique(),           // Google OAuth sub
  shopifyCustomerId: text('shopify_customer_id'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date())
})

// Sessions table
export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date())
})

// OTP table for phone verification
export const otps = sqliteTable('otps', {
  id: text('id').primaryKey(),
  phone: text('phone').notNull(),
  code: text('code').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  verified: integer('verified', { mode: 'boolean' }).default(false),
  attempts: integer('attempts').default(0),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date())
})

// Magic link tokens for email auth
export const magicLinkTokens = sqliteTable('magic_link_tokens', {
  id: text('id').primaryKey(),              // jti (JWT ID)
  email: text('email').notNull(),
  tokenHash: text('token_hash').notNull(),  // sha256 of the signed JWT
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  consumedAt: integer('consumed_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date())
})

// Photos table
export const photos = sqliteTable('photos', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  thumbnailUrl: text('thumbnail_url'),
  filename: text('filename'),
  mimeType: text('mime_type'),
  size: integer('size'),
  width: integer('width'),
  height: integer('height'),
  source: text('source').default('upload'),       // 'upload' | 'whatsapp'
  whatsappMessageId: text('whatsapp_message_id'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date())
})

// Books table
export const books = sqliteTable('books', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').default('My Photo Book'),
  templateId: text('template_id'),
  shopifyProductId: text('shopify_product_id'),
  shopifyVariantId: text('shopify_variant_id'),
  status: text('status').default('draft'),        // 'draft' | 'preview' | 'ordered'
  spreads: text('spreads', { mode: 'json' }).$defaultFn(() => []),
  metadata: text('metadata', { mode: 'json' }).$defaultFn(() => ({})),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date())
})

// QR Codes table
export const qrCodes = sqliteTable('qr_codes', {
  id: text('id').primaryKey(),
  bookId: text('book_id').notNull().references(() => books.id, { onDelete: 'cascade' }),
  pageIndex: integer('page_index').notNull(),
  url: text('url').notNull(),
  imageData: text('image_data'),                  // base64 encoded QR image
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date())
})

// Orders table
export const orders = sqliteTable('orders', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  bookId: text('book_id').notNull().references(() => books.id, { onDelete: 'cascade' }),
  shopifyOrderId: text('shopify_order_id'),
  shopifyDraftOrderId: text('shopify_draft_order_id'),
  status: text('status').default('pending'),      // 'pending' | 'paid' | 'fulfilled' | 'delivered' | 'cancelled'
  totalAmount: real('total_amount'),
  currency: text('currency').default('INR'),
  pdfUrl: text('pdf_url'),
  trackingNumber: text('tracking_number'),
  trackingUrl: text('tracking_url'),
  fulfillmentStatus: text('fulfillment_status'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date())
})

// ─── Type Exports ────────────────────────────────────────────────────────────

export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type Session = typeof sessions.$inferSelect
export type Photo = typeof photos.$inferSelect
export type NewPhoto = typeof photos.$inferInsert
export type Book = typeof books.$inferSelect
export type NewBook = typeof books.$inferInsert
export type QRCode = typeof qrCodes.$inferSelect
export type Order = typeof orders.$inferSelect
export type NewOrder = typeof orders.$inferInsert
export type OTP = typeof otps.$inferSelect
export type MagicLinkToken = typeof magicLinkTokens.$inferSelect
