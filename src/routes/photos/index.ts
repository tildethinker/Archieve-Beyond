import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { getDB } from '../../db/index'
import { photos } from '../../db/schema'
import { eq, and } from 'drizzle-orm'
import {
  getPresignedUploadUrl,
  downloadFile,
  uploadFile,
  deleteFile,
  extractFileKey
} from '../../services/storage/s3'
import { authMiddleware } from '../../middleware/auth'

const photosRouter = new Hono()

photosRouter.use('/*', authMiddleware)

// ─── Presigned Upload URL ─────────────────────────────────────────────────────

photosRouter.post('/upload-url', zValidator('json', z.object({
  filename: z.string(),
  mimeType: z.string()
})), async (c) => {
  const user = c.get('user')
  const { filename, mimeType } = c.req.valid('json')
  const result = await getPresignedUploadUrl(user!.id, filename, mimeType)
  return c.json(result)
})

// ─── Register Photo After Direct Upload ───────────────────────────────────────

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
  const db = getDB()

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

  await db.insert(photos).values(photo)
  return c.json(photo, 201)
})

// ─── List Photos ──────────────────────────────────────────────────────────────

photosRouter.get('/', async (c) => {
  const user = c.get('user')
  const db = getDB()

  // FIX BUG-1: await was missing — returned a Promise, not the data
  const userPhotos = await db.query.photos.findMany({
    where: eq(photos.userId, user!.id)
  })

  return c.json(userPhotos)
})

// ─── Get Single Photo ─────────────────────────────────────────────────────────

photosRouter.get('/:id', async (c) => {
  const user = c.get('user')
  const photoId = c.req.param('id')
  const db = getDB()

  // FIX BUG-1: await was missing
  const photo = await db.query.photos.findFirst({
    where: and(eq(photos.id, photoId), eq(photos.userId, user!.id))
  })

  if (!photo) return c.json({ error: 'Photo not found' }, 404)
  return c.json(photo)
})

// ─── Finalize Photo (EXIF strip + thumbnail) ──────────────────────────────────
// Called after frontend uploads directly to S3/R2.
// Backend: fetches image from S3/R2 → strips EXIF/GPS via sharp
//          → creates 400×400 thumbnail → uploads thumbnail to S3/R2
//          → updates DB with thumbnailUrl + dimensions.

photosRouter.post('/:id/finalize', async (c) => {
  const user = c.get('user')
  const photoId = c.req.param('id')
  const db = getDB()

  const photo = await db.query.photos.findFirst({
    where: and(eq(photos.id, photoId), eq(photos.userId, user!.id))
  })

  if (!photo) return c.json({ error: 'Photo not found' }, 404)

  try {
    const fileKey = extractFileKey(photo.url)

    // Download image from S3/R2 into server memory
    const imageBuffer = await downloadFile(fileKey)

    const sharp = (await import('sharp')).default

    // Auto-rotate based on EXIF orientation, strip GPS + sensitive EXIF
    const cleanBuffer = await sharp(imageBuffer)
      .rotate()
      .withMetadata({ exif: {} })
      .toBuffer()

    const meta = await sharp(cleanBuffer).metadata()

    // Create 400×400 thumbnail
    const thumbnailBuffer = await sharp(cleanBuffer)
      .resize(400, 400, { fit: 'cover' })
      .jpeg({ quality: 80 })
      .toBuffer()

    // Upload thumbnail back to S3/R2
    const thumbKey = fileKey
      .replace(/^photos\//, 'thumbs/')
      .replace(/(\.[^.]+)$/, '_thumb.jpg')

    const thumbnailUrl = await uploadFile(thumbKey, thumbnailBuffer, 'image/jpeg')

    await db.update(photos)
      .set({ thumbnailUrl, width: meta.width, height: meta.height })
      .where(eq(photos.id, photoId))

    const updated = await db.query.photos.findFirst({ where: eq(photos.id, photoId) })
    return c.json(updated)
  } catch (err) {
    console.error('[Photos] Finalize failed:', err)
    return c.json({ error: 'Failed to process photo' }, 500)
  }
})

// ─── Delete Photo ─────────────────────────────────────────────────────────────

photosRouter.delete('/:id', async (c) => {
  const user = c.get('user')
  const photoId = c.req.param('id')
  const db = getDB()

  const photo = await db.query.photos.findFirst({
    where: and(eq(photos.id, photoId), eq(photos.userId, user!.id))
  })

  if (!photo) return c.json({ error: 'Photo not found' }, 404)

  try {
    await deleteFile(extractFileKey(photo.url))
    if (photo.thumbnailUrl) {
      await deleteFile(extractFileKey(photo.thumbnailUrl)).catch(() => {})
    }
  } catch (err) {
    console.warn('[Photos] Storage delete failed:', err)
  }

  await db.delete(photos).where(eq(photos.id, photoId))
  return c.json({ success: true })
})

export { photosRouter as photoRoutes }
