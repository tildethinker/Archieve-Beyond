import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { books, qrCodes } from '../../db/schema'
import { eq, and } from 'drizzle-orm'
import { authMiddleware } from '../../middleware/auth'
import { TEMPLATES, createEmptyBookState } from '../../utils/book'

const booksRouter = new Hono()

booksRouter.use('/*', authMiddleware)

// ─── List Books ───────────────────────────────────────────────────────────────

booksRouter.get('/', async (c) => {
  const user = c.get('user')
  const db = getDB()

  // FIX BUG-1: await was missing
  const userBooks = await db.query.books.findMany({
    where: eq(books.userId, user!.id)
  })

  return c.json(userBooks)
})

// ─── Get Available Templates ──────────────────────────────────────────────────
// NOTE: must be registered before /:id to avoid being swallowed by the param route.
// Hono prefers static segments over params so this is safe, but explicit ordering helps.

booksRouter.get('/templates/list', async (c) => {
  return c.json(TEMPLATES)
})

// ─── Create Book ──────────────────────────────────────────────────────────────

booksRouter.post('/', zValidator('json', z.object({
  title: z.string().optional(),
  templateId: z.string().optional()
})), async (c) => {
  const user = c.get('user')
  const { title, templateId } = c.req.valid('json')
  const db = getDB()

  const template = TEMPLATES.find(t => t.id === templateId) || TEMPLATES[0]
  // createEmptyBookState returns an array — pass object directly, Drizzle handles JSON.stringify
  const spreads = createEmptyBookState(template.defaultSpreads, template.id)

  const bookId = nanoid()

  // FIX: spreads is an object — don't cast to string; Drizzle mode:'json' serializes it
  await db.insert(books).values({
    id: bookId,
    userId: user!.id,
    title: title || 'My Photo Book',
    templateId: template.id,
    status: 'draft',
    spreads,
    metadata: {}
  })

  const book = await db.query.books.findFirst({ where: eq(books.id, bookId) })
  return c.json(book, 201)
})

// ─── Get Single Book ──────────────────────────────────────────────────────────

booksRouter.get('/:id', async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('id')
  const db = getDB()

  // FIX BUG-1: await was missing
  const book = await db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) return c.json({ error: 'Book not found' }, 404)
  return c.json(book)
})

// ─── Update Book ──────────────────────────────────────────────────────────────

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

  // FIX BUG-1: await was missing
  const book = await db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) return c.json({ error: 'Book not found' }, 404)

  const updateData: Record<string, unknown> = { updatedAt: new Date() }

  if (updates.title !== undefined) updateData.title = updates.title
  if (updates.templateId !== undefined) updateData.templateId = updates.templateId
  if (updates.status !== undefined) updateData.status = updates.status
  // FIX: pass object directly — Drizzle mode:'json' handles stringify, don't double-stringify
  if (updates.spreads !== undefined) updateData.spreads = updates.spreads
  if (updates.metadata !== undefined) updateData.metadata = updates.metadata

  await db.update(books).set(updateData).where(eq(books.id, bookId))

  // FIX BUG-1: await was missing
  const updated = await db.query.books.findFirst({ where: eq(books.id, bookId) })
  return c.json(updated)
})

// ─── Delete Book ──────────────────────────────────────────────────────────────

booksRouter.delete('/:id', async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('id')
  const db = getDB()

  // FIX BUG-1: await was missing
  const book = await db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) return c.json({ error: 'Book not found' }, 404)

  await db.delete(qrCodes).where(eq(qrCodes.bookId, bookId))
  await db.delete(books).where(eq(books.id, bookId))

  return c.json({ success: true })
})

// ─── Get QR Codes for Book ────────────────────────────────────────────────────

booksRouter.get('/:id/qr-codes', async (c) => {
  const user = c.get('user')
  const bookId = c.req.param('id')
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

export { booksRouter as bookRoutes }
