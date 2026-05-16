import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { getDB } from '../../db/index'
import { books, qrCodes } from '../../db/schema'
import { eq, and } from 'drizzle-orm'
import { generateQRCodeBatch } from '../../services/qr'
import { authMiddleware } from '../../middleware/auth'
import { serializeBookSpreads } from '../../utils/book'
import { env } from '../../utils/env'

const qrRouter = new Hono()

// ─── Public: QR Shortcode Redirect ───────────────────────────────────────────
// FEAT-3: Registered BEFORE authMiddleware — no auth needed.
// Scanned QR code → looks up DB → redirects to frontend flipbook viewer.

qrRouter.get('/redirect/:id', async (c) => {
  const id = c.req.param('id')
  const db = getDB()

  const qr = await db.query.qrCodes.findFirst({
    where: eq(qrCodes.id, id)
  })

  if (!qr) return c.json({ error: 'QR code not found' }, 404)

  // Redirect to flipbook preview page with page index
  const redirectUrl = `${env.FRONTEND_URL}/flipbook/${qr.bookId}?page=${qr.pageIndex}`
  return c.redirect(redirectUrl, 302)
})

// ─── Protected Routes ─────────────────────────────────────────────────────────

// Generate QR Codes for a Book
qrRouter.post('/generate', authMiddleware, zValidator('json', z.object({
  bookId: z.string()
})), async (c) => {
  const user = c.get('user')
  const { bookId } = c.req.valid('json')
  const db = getDB()

  // FIX BUG-1: await was missing
  const book = await db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) return c.json({ error: 'Book not found' }, 404)

  const spreadState = serializeBookSpreads(book)
  const pageCount = spreadState.spreads.length * 2 // each spread = 2 pages

  // Delete existing QR codes for this book
  await db.delete(qrCodes).where(eq(qrCodes.bookId, bookId))

  // Generate fresh QR codes
  const qrs = await generateQRCodeBatch(pageCount, bookId)

  // Store in DB
  for (let i = 0; i < qrs.length; i++) {
    await db.insert(qrCodes).values({
      id: qrs[i].id,
      bookId,
      pageIndex: i,
      url: qrs[i].url,
      imageData: qrs[i].dataUrl
    })
  }

  return c.json(qrs)
})

// Get QR Codes for a Book
qrRouter.get('/:bookId', authMiddleware, async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('bookId')
  const db = getDB()

  // FIX BUG-1: await was missing on both queries
  const book = await db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) return c.json({ error: 'Book not found' }, 404)

  const codes = await db.query.qrCodes.findMany({
    where: eq(qrCodes.bookId, bookId)
  })

  return c.json(codes)
})

export { qrRouter as qrRoutes }
