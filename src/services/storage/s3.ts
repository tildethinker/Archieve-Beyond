import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { env } from '../../utils/env'
import { nanoid } from 'nanoid'

const bucket = env.R2_BUCKET_NAME || env.AWS_BUCKET_NAME

const s3Client = new S3Client({
  region: env.AWS_REGION,
  credentials: env.R2_ACCOUNT_ID
    ? { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY }
    : { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY },
  ...(env.R2_ACCOUNT_ID && {
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    tls: true
  })
})

export interface PresignedUploadResult {
  uploadUrl: string
  fileKey: string
  publicUrl: string
}

export interface PresignedDownloadResult {
  downloadUrl: string
}

// ─── Presigned Upload URL ────────────────────────────────────────────────────

export async function getPresignedUploadUrl(
  userId: string,
  filename: string,
  mimeType: string,
  expiresIn = 3600
): Promise<PresignedUploadResult> {
  const fileKey = `photos/${userId}/${nanoid()}-${filename}`

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: fileKey,
    ContentType: mimeType
  })

  const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn })
  const publicUrl = buildPublicUrl(fileKey)

  return { uploadUrl, fileKey, publicUrl }
}

// ─── Presigned Download URL ──────────────────────────────────────────────────

export async function getPresignedDownloadUrl(
  fileKey: string,
  expiresIn = 3600
): Promise<PresignedDownloadResult> {
  const command = new GetObjectCommand({ Bucket: bucket, Key: fileKey })
  const downloadUrl = await getSignedUrl(s3Client, command, { expiresIn })
  return { downloadUrl }
}

// ─── Download File to Buffer ─────────────────────────────────────────────────
// Used internally by the backend to process images (EXIF strip, thumbnails, AI vision).
// The image was uploaded by the user directly to S3/R2 — the backend fetches it
// here for server-side processing only.

export async function downloadFile(fileKey: string): Promise<Buffer> {
  const command = new GetObjectCommand({ Bucket: bucket, Key: fileKey })
  const response = await s3Client.send(command)

  const chunks: Uint8Array[] = []
  for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}

// ─── Upload Buffer to S3/R2 ──────────────────────────────────────────────────

export async function uploadFile(
  fileKey: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: fileKey,
    Body: buffer,
    ContentType: mimeType
  })

  await s3Client.send(command)
  return buildPublicUrl(fileKey)
}

// ─── Delete File ─────────────────────────────────────────────────────────────

export async function deleteFile(fileKey: string): Promise<void> {
  const command = new DeleteObjectCommand({ Bucket: bucket, Key: fileKey })
  await s3Client.send(command)
}

// ─── Thumbnail Generation ─────────────────────────────────────────────────────

export async function generateThumbnail(
  imageBuffer: Buffer,
  width = 400,
  height = 400
): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  return sharp(imageBuffer)
    .resize(width, height, { fit: 'cover' })
    .jpeg({ quality: 80 })
    .toBuffer()
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildPublicUrl(fileKey: string): string {
  if (env.R2_ACCOUNT_ID) {
    // Cloudflare R2 public URL (if custom domain configured via R2_PUBLIC_BASE)
    const base = process.env.R2_PUBLIC_BASE
    if (base) return `${base}/${fileKey}`
  }
  return `https://${bucket}.s3.${env.AWS_REGION}.amazonaws.com/${fileKey}`
}

/** Extract the S3 file key from a full public URL */
export function extractFileKey(url: string): string {
  if (url.includes('.amazonaws.com/')) {
    return url.split('.amazonaws.com/')[1]
  }
  // R2 or custom CDN — take last two path segments (folder/filename)
  const parts = url.split('/')
  return parts.slice(-2).join('/')
}
