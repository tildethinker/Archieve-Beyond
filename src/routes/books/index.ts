import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { books, qrCodes, orders } from '../../db/schema'
import { eq, and } from 'drizzle-orm'
import { authMiddleware } from '../../middleware/auth'
import { TEMPLATES, createEmptyBookState, BookState } from '../../utils/book'

const booksRouter = new Hono()

booksRouter.use('/*', authMiddleware)

// List user's books
booksRouter.get('/', async (c) => {
  const user = c.get('user')
  const db = getDB()

  const userBooks = db.query.books.findMany({
    where: eq(books.userId, user!.id)
  })

  return c.json(userBooks)
})

// Create new book
booksRouter.post('/', zValidator('json', z.object({
  title: z.string().optional(),
  templateId: z.string().optional()
})), async (c) => {
  const user = c.get('user')
  const { title, templateId } = c.req.valid('json')
  const db = getDB()

  const template = TEMPLATES.find(t => t.id === templateId) || TEMPLATES[0]
  const spreads = createEmptyBookState(template.defaultSpreads, template.id)

  const book = {
    id: nanoid(),
    userId: user!.id,
    title: title || 'My Photo Book',
    templateId: template.id,
    status: 'draft',
    spreads: spreads as unknown as string,
    metadata: '{}'
  }

  await db.insert(books).values(book)

  return c.json(book, 201)
})

// Get single book
booksRouter.get('/:id', async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('id')
  const db = getDB()

  const book = db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) {
    return c.json({ error: 'Book not found' }, 404)
  }

  return c.json(book)
})

// Update book state
booksRouter.patch('/:id', zValidator('json', z.object({
  title: z.string().optional(),
  templateId: z.string().optional(),
  spreads: z.any().optional(),
  status: z.enum(['draft', 'preview', 'ordered']).optional(),
  metadata: z.any().optional()
})), async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('id')
  const updates = c.req.valid('json')
  const db = getDB()

  const book = db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) {
    return c.json({ error: 'Book not found' }, 404)
  }

  const updateData: Record<string, unknown> = {
    updatedAt: new Date()
  }

  if (updates.title !== undefined) updateData.title = updates.title
  if (updates.templateId !== undefined) updateData.templateId = updates.templateId
  if (updates.status !== undefined) updateData.status = updates.status
  if (updates.spreads !== undefined) updateData.spreads = JSON.stringify(updates.spreads)
  if (updates.metadata !== undefined) updateData.metadata = JSON.stringify(updates.metadata)

  await db.update(books)
    .set(updateData)
    .where(eq(books.id, bookId))

  const updated = db.query.books.findFirst({
    where: eq(books.id, bookId)
  })

  return c.json(updated)
})

// Delete book
booksRouter.delete('/:id', async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('id')
  const db = getDB()

  const book = db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) {
    return c.json({ error: 'Book not found' }, 404)
  }

  // Delete associated QR codes
  await db.delete(qrCodes).where(eq(qrCodes.bookId, bookId))

  await db.delete(books).where(eq(books.id, bookId))

  return c.json({ success: true })
})

// Get available templates
booksRouter.get('/templates/list', async (c) => {
  return c.json(TEMPLATES)
})

// Get QR codes for a book
booksRouter.get('/:id/qr-codes', async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('id')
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

export { booksRouter as bookRoutes }