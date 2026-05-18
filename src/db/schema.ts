import { pgTable, text, integer, boolean, timestamp, real, jsonb } from 'drizzle-orm/pg-core'

// Users table - synced with Shopify customer
export const users = pgTable('users', {
  id: text('id').primaryKey(), // nanoid
  phone: text('phone').unique().notNull(),
  email: text('email'),
  name: text('name'),
  googleId: text('google_id').unique(),           // Google OAuth sub
  shopifyCustomerId: text('shopify_customer_id'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
})

// Sessions table
export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow()
})

// OTP table for phone verification
export const otps = pgTable('otps', {
  id: text('id').primaryKey(),
  phone: text('phone').notNull(),
  code: text('code').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  verified: boolean('verified').default(false),
  attempts: integer('attempts').default(0),
  createdAt: timestamp('created_at').notNull().defaultNow()
})

// Magic link tokens for email auth
export const magicLinkTokens = pgTable('magic_link_tokens', {
  id: text('id').primaryKey(),              // jti (JWT ID)
  email: text('email').notNull(),
  tokenHash: text('token_hash').notNull(),  // sha256 of the signed JWT
  expiresAt: timestamp('expires_at').notNull(),
  consumedAt: timestamp('consumed_at'),
  createdAt: timestamp('created_at').notNull().defaultNow()
})

// Photos table
export const photos = pgTable('photos', {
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
  createdAt: timestamp('created_at').notNull().defaultNow()
})

// Books table
export const books = pgTable('books', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').default('My Photo Book'),
  templateId: text('template_id'),
  shopifyProductId: text('shopify_product_id'),
  shopifyVariantId: text('shopify_variant_id'),
  status: text('status').default('draft'),        // 'draft' | 'preview' | 'ordered'
  spreads: jsonb('spreads').$defaultFn(() => ({})),
  metadata: jsonb('metadata').$defaultFn(() => ({})),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
})

// QR Codes table
export const qrCodes = pgTable('qr_codes', {
  id: text('id').primaryKey(),
  bookId: text('book_id').notNull().references(() => books.id, { onDelete: 'cascade' }),
  pageIndex: integer('page_index').notNull(),
  url: text('url').notNull(),
  imageData: text('image_data'),                  // base64 encoded QR image
  createdAt: timestamp('created_at').notNull().defaultNow()
})

// Orders table
export const orders = pgTable('orders', {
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
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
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
