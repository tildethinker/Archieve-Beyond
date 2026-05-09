import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { getDB } from '../../db/index'
import { books, photos } from '../../db/schema'
import { eq, and, inArray } from 'drizzle-orm'
import { generateNarrative, describePhoto } from '../../services/ai/claude'
import { authMiddleware } from '../../middleware/auth'

const aiRouter = new Hono()

aiRouter.use('/*', authMiddleware)

// Generate narrative for a spread
aiRouter.post('/narrative', zValidator('json', z.object({
  bookId: z.string(),
  spreadIndex: z.number(),
  photoIds: z.array(z.string()).optional()
})), async (c) => {
  const user = c.get('user')
  const { bookId, spreadIndex, photoIds } = c.req.valid('json')
  const db = getDB()

  const book = db.query.books.findFirst({
    where: and(eq(books.id, bookId), eq(books.userId, user!.id))
  })

  if (!book) {
    return c.json({ error: 'Book not found' }, 404)
  }

  let photoDescriptions: string[] = []

  if (photoIds && photoIds.length > 0) {
    const userPhotos = db.query.photos.findMany({
      where: and(
        eq(photos.userId, user!.id),
        inArray(photos.id, photoIds)
      )
    })

    photoDescriptions = userPhotos.map((p: typeof photos.$inferSelect) => p.filename || 'A photo')
  }

  const narrative = await generateNarrative(
    photoDescriptions.join(', ') || 'A memorable photo',
    `This is page ${spreadIndex + 1} of your photo book titled "${book.title}"`
  )

  return c.json(narrative)
})

// Describe a photo using vision
aiRouter.post('/describe', zValidator('json', z.object({
  photoId: z.string()
})), async (c) => {
  const user = c.get('user')
  const { photoId } = c.req.valid('json')
  const db = getDB()

  const photo = db.query.photos.findFirst({
    where: and(eq(photos.id, photoId), eq(photos.userId, user!.id))
  })

  if (!photo) {
    return c.json({ error: 'Photo not found' }, 404)
  }

  // For actual vision analysis, you'd need to fetch the image and convert to base64
  // For now, return a placeholder
  const description = await describePhoto('')

  return c.json({ description })
})

export { aiRouter as aiRoutes }