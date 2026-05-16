import { Hono } from 'hono'
import { getDB } from '../../db/index'
import { books, qrCodes, photos } from '../../db/schema'
import { eq, inArray } from 'drizzle-orm'

const flipbookRouter = new Hono()

// ─── Public Flipbook Preview ──────────────────────────────────────────────────
// FEAT-4: No auth required — accessible via QR code scan.
// Returns the book's spread data with photo URLs for the frontend to render
// a digital flip-book viewer.
// Only 'preview' and 'ordered' books are publicly visible (not drafts).

flipbookRouter.get('/:bookId', async (c) => {
  const bookId = c.req.param('bookId')
  const db = getDB()

  const book = await db.query.books.findFirst({
    where: eq(books.id, bookId)
  })

  if (!book) return c.json({ error: 'Book not found' }, 404)

  // Only expose books that are explicitly shared (not drafts)
  if (book.status === 'draft') {
    return c.json({ error: 'This book is not available for preview yet' }, 403)
  }

  // Parse spreads — Drizzle mode:'json' returns the parsed object as-is.
  // Books store spreads as a BookState object { spreads: Spread[] }, NOT a flat array.
  // Handle all cases: BookState object, flat array, JSON string, or empty.
  const rawSpreads = book.spreads as any
  let spreadsData: any[]
  if (Array.isArray(rawSpreads)) {
    // Flat array (legacy or direct)
    spreadsData = rawSpreads
  } else if (rawSpreads && Array.isArray(rawSpreads.spreads)) {
    // BookState object: { spreads: Spread[] }
    spreadsData = rawSpreads.spreads
  } else if (typeof rawSpreads === 'string') {
    try {
      const parsed = JSON.parse(rawSpreads)
      spreadsData = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.spreads) ? parsed.spreads : [])
    } catch {
      spreadsData = []
    }
  } else {
    spreadsData = []
  }

  // Collect all photoIds referenced in spreads for bulk lookup
  const photoIds: string[] = []
  for (const spread of spreadsData as any[]) {
    if (spread.placements) {
      for (const p of spread.placements) {
        if (p.photoId) photoIds.push(p.photoId)
      }
    }
  }

  // Fetch photo URLs in bulk (so frontend can render images)
  let photoMap: Record<string, string> = {}
  if (photoIds.length > 0) {
    const photoRecords = await db.query.photos.findMany({
      where: inArray(photos.id, photoIds)
    })
    for (const p of photoRecords) {
      photoMap[p.id] = p.thumbnailUrl || p.url
    }
  }

  // Get QR codes for this book (for embedding in flipbook pages)
  const qrs = await db.query.qrCodes.findMany({
    where: eq(qrCodes.bookId, bookId)
  })

  return c.json({
    id: book.id,
    title: book.title,
    templateId: book.templateId,
    status: book.status,
    pageCount: spreadsData.length * 2,
    spreads: spreadsData,
    photoUrls: photoMap,
    qrCodes: qrs.map(q => ({
      pageIndex: q.pageIndex,
      imageData: q.imageData,
      url: q.url
    }))
  })
})

export { flipbookRouter as flipbookRoutes }
