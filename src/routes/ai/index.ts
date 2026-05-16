import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { getDB } from '../../db/index'
import { books, photos } from '../../db/schema'
import { eq, and, inArray } from 'drizzle-orm'
import { generateNarrative, describePhotoFromUrl } from '../../services/ai/claude'
import { getPresignedDownloadUrl } from '../../services/storage/s3'
import { authMiddleware } from '../../middleware/auth'

const aiRouter = new Hono()

aiRouter.use('/*', authMiddleware)

// ─── Generate Narrative for a Spread ─────────────────────────────────────────

aiRouter.post('/narrative', zValidator('json', z.object({
  bookId: z.string(),
  spreadIndex: z.number(),
  photoIds: z.array(z.string()).optional()
})), async (c) => {
  const user = c.get('user')
  const { bookId, spreadIndex, photoIds } = c.req.valid('json')
  const db = getDB()

  // FIX BUG-1: await was missing
  const book = await db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) return c.json({ error: 'Book not found' }, 404)

  let photoDescriptions: string[] = []

  if (photoIds && photoIds.length > 0) {
    // FIX BUG-1: await was missing
    const userPhotos = await db.query.photos.findMany({
      where: and(
        eq(photos.userId, user!.id),
        inArray(photos.id, photoIds)
      )
    })

    // Use filename as a hint if available, or fallback
    photoDescriptions = userPhotos.map(p => p.filename || 'A photo')
  }

  const narrative = await generateNarrative(
    photoDescriptions.join(', ') || 'A memorable moment',
    `Page ${spreadIndex + 1} of photo book titled "${book.title}"`
  )

  return c.json(narrative)
})

// ─── Describe a Photo via Claude Vision ──────────────────────────────────────
// FIX BUG-4: Previously called describePhoto('') with an empty string.
// Now fetches a presigned download URL from S3/R2 and passes the actual image to Claude.

aiRouter.post('/describe', zValidator('json', z.object({
  photoId: z.string()
})), async (c) => {
  const user = c.get('user')
  const { photoId } = c.req.valid('json')
  const db = getDB()

  // FIX BUG-1: await was missing
  const photo = await db.query.photos.findFirst({
    where: and(eq(photos.id, photoId), eq(photos.userId, user!.id))
  })

  if (!photo) return c.json({ error: 'Photo not found' }, 404)

  try {
    // Get a short-lived presigned URL to the image (5 min TTL is enough)
    // The image URL stored in the DB may be a public URL or we use the presigned URL approach
    let imageUrl = photo.url

    // If URL looks like a private S3/R2 key (not a full URL), generate presigned URL
    if (!photo.url.startsWith('http')) {
      const { downloadUrl } = await getPresignedDownloadUrl(photo.url, 300)
      imageUrl = downloadUrl
    }

    // FIX BUG-4: pass actual image URL to Claude — fetches + analyzes the real image
    const description = await describePhotoFromUrl(imageUrl)
    return c.json({ description })
  } catch (err) {
    console.error('[AI] Describe photo failed:', err)
    return c.json({ description: 'A beautiful photo moment.' })
  }
})

export { aiRouter as aiRoutes }
