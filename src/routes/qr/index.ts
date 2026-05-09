import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { books, qrCodes } from '../../db/schema'
import { eq, and } from 'drizzle-orm'
import { generateQRCode, generateQRCodeBatch } from '../../services/qr'
import { authMiddleware } from '../../middleware/auth'
import { serializeBookSpreads } from '../../utils/book'

const qrRouter = new Hono()

qrRouter.use('/*', authMiddleware)

// Generate QR codes for a book
qrRouter.post('/generate', zValidator('json', z.object({
  bookId: z.string()
})), async (c) => {
  const user = c.get('user')
  const { bookId } = c.req.valid('json')
  const db = getDB()

  const book = db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) {
    return c.json({ error: 'Book not found' }, 404)
  }

  const spreadState = serializeBookSpreads(book)
  const pageCount = spreadState.spreads.length * 2 // Each spread = 2 pages

  // Delete existing QR codes
  await db.delete(qrCodes).where(eq(qrCodes.bookId, bookId))

  // Generate new QR codes
  const qrs = await generateQRCodeBatch(pageCount, bookId)

  // Store in database
  for (const qr of qrs) {
    await db.insert(qrCodes).values({
      id: qr.id,
      bookId,
      pageIndex: qrs.indexOf(qr),
      url: qr.url,
      imageData: qr.dataUrl
    })
  }

  return c.json(qrs)
})

// Get QR codes for a book
qrRouter.get('/:bookId', async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('bookId')
  const db = getDB()

  const book = db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) {
    return c.json({ error: 'Book not found' }, 404)
  }

  const codes = db.query.qrCodes.findMany({
    where: eq(qrCodes.bookId, bookId)
  })

  return c.json(codes)
})

export { qrRouter as qrRoutes }