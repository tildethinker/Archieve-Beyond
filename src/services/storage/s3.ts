import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { env } from '../../utils/env'
import { nanoid } from 'nanoid'

const s3Client = new S3Client({
  region: env.AWS_REGION,
  credentials: env.R2_ACCOUNT_ID ? {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY
  } : {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY
  },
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

export async function getPresignedUploadUrl(
  userId: string,
  filename: string,
  mimeType: string,
  expiresIn = 3600
): Promise<PresignedUploadResult> {
  const fileKey = `photos/${userId}/${nanoid()}-${filename}`

  const command = new PutObjectCommand({
    Bucket: env.R2_BUCKET_NAME || env.AWS_BUCKET_NAME,
    Key: fileKey,
    ContentType: mimeType
  })

  const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn })
  const publicUrl = `https://${env.R2_BUCKET_NAME || env.AWS_BUCKET_NAME}.s3.${env.AWS_REGION}.amazonaws.com/${fileKey}`

  return { uploadUrl, fileKey, publicUrl }
}

export async function getPresignedDownloadUrl(
  fileKey: string,
  expiresIn = 3600
): Promise<PresignedDownloadResult> {
  const command = new GetObjectCommand({
    Bucket: env.R2_BUCKET_NAME || env.AWS_BUCKET_NAME,
    Key: fileKey
  })

  const downloadUrl = await getSignedUrl(s3Client, command, { expiresIn })
  return { downloadUrl }
}

export async function deleteFile(fileKey: string): Promise<void> {
  const command = new DeleteObjectCommand({
    Bucket: env.R2_BUCKET_NAME || env.AWS_BUCKET_NAME,
    Key: fileKey
  })

  await s3Client.send(command)
}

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