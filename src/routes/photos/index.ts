import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { photos } from '../../db/schema'
import { eq } from 'drizzle-orm'
import { getPresignedUploadUrl, deleteFile } from '../../services/storage/s3'
import { authMiddleware } from '../../middleware/auth'

const photosRouter = new Hono()

photosRouter.use('/*', authMiddleware)

const uploadPresignSchema = z.object({
  filename: z.string(),
  mimeType: z.string()
})

// Get presigned upload URL
photosRouter.post('/upload-url', zValidator('json', uploadPresignSchema), async (c) => {
  const user = c.get('user')
  const { filename, mimeType } = c.req.valid('json')

  const result = await getPresignedUploadUrl(user!.id, filename, mimeType)

  return c.json(result)
})

// Create photo record after upload
photosRouter.post('/', zValidator('json', z.object({
  url: z.string(),
  filename: z.string().optional(),
  mimeType: z.string().optional(),
  size: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  source: z.enum(['upload', 'whatsapp']).optional()
})), async (c) => {
  const user = c.get('user')
  const data = c.req.valid('json')

  const photo = {
    id: nanoid(),
    userId: user!.id,
    url: data.url,
    filename: data.filename,
    mimeType: data.mimeType,
    size: data.size,
    width: data.width,
    height: data.height,
    source: data.source || 'upload'
  }

  const db = getDB()
  await db.insert(photos).values(photo)

  return c.json(photo, 201)
})

// List user's photos
photosRouter.get('/', async (c) => {
  const user = c.get('user')
  const db = getDB()

  const userPhotos = db.query.photos.findMany({
    where: eq(photos.userId, user!.id)
  })

  return c.json(userPhotos)
})

// Get single photo
photosRouter.get('/:id', async (c) => {
  const user = c.get('user')
  const photoId = c.req.param('id')
  const db = getDB()

  const photo = db.query.photos.findFirst({
    where: eq(photos.id, photoId)
  })

  if (!photo || photo.userId !== user!.id) {
    return c.json({ error: 'Photo not found' }, 404)
  }

  return c.json(photo)
})

// Delete photo
photosRouter.delete('/:id', async (c) => {
  const user = c.get('user')
  const photoId = c.req.param('id')
  const db = getDB()

  const photo = db.query.photos.findFirst({
    where: eq(photos.id, photoId)
  })

  if (!photo || photo.userId !== user!.id) {
    return c.json({ error: 'Photo not found' }, 404)
  }

  // Extract file key from URL (simple approach)
  const fileKey = photo.url.split('/').slice(-2).join('/')
  try {
    await deleteFile(fileKey)
  } catch (err) {
    console.warn('Failed to delete file from storage:', err)
  }

  await db.delete(photos).where(eq(photos.id, photoId))

  return c.json({ success: true })
})

export { photosRouter as photoRoutes }