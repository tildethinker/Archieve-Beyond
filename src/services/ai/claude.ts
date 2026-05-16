import Anthropic from '@anthropic-ai/sdk'
import { env } from '../../utils/env'

const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })

export interface NarrativeResult {
  text: string
  style: 'narrative' | 'poetic' | 'caption'
}

// ─── Generate Narrative ───────────────────────────────────────────────────────

export async function generateNarrative(
  photoDescription: string,
  context?: string
): Promise<NarrativeResult> {
  const prompt = `You are writing heartfelt captions for a family photo book.
Based on the photo description: "${photoDescription}"${context ? `\nContext: ${context}` : ''}

Write a short, warm narrative (2-3 sentences) that captures the moment. Keep it personal, present-tense, and under 60 words.`

  const response = await client.messages.create({
    model: env.CLAUDE_MODEL,
    max_tokens: 150,
    messages: [{ role: 'user', content: prompt }]
  })

  const text = response.content[0].type === 'text' ? response.content[0].text : ''
  return { text, style: 'narrative' }
}

// ─── Describe Photo from base64 ───────────────────────────────────────────────

export async function describePhoto(imageBase64: string): Promise<string> {
  if (!imageBase64) return 'A memorable photo moment.'

  const response = await client.messages.create({
    model: env.CLAUDE_MODEL,
    max_tokens: 200,
    messages: [{
      role: 'user',
      content: [
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: 'image/jpeg',
            data: imageBase64
          }
        },
        {
          type: 'text',
          text: 'Describe this photo in 2-3 sentences. Focus on the key elements, people, setting, and mood.'
        }
      ]
    }]
  })

  return response.content[0].type === 'text' ? response.content[0].text : ''
}

// ─── Describe Photo from URL ──────────────────────────────────────────────────
// Used by the /ai/describe endpoint. Fetches the image from S3/R2 presigned URL,
// converts it to base64 in-memory, then sends to Claude vision.

export async function describePhotoFromUrl(imageUrl: string): Promise<string> {
  try {
    // Fetch the image from the presigned/public URL
    const res = await fetch(imageUrl)
    if (!res.ok) throw new Error(`Failed to fetch image: ${res.status}`)

    const arrayBuffer = await res.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    const base64 = buffer.toString('base64')

    // Detect MIME type from Content-Type header, default to jpeg
    const contentType = res.headers.get('content-type') || 'image/jpeg'
    const mediaType = contentType.startsWith('image/png')
      ? 'image/png'
      : contentType.startsWith('image/webp')
        ? 'image/webp'
        : contentType.startsWith('image/gif')
          ? 'image/gif'
          : 'image/jpeg'

    const response = await client.messages.create({
      model: env.CLAUDE_MODEL,
      max_tokens: 200,
      messages: [{
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: mediaType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
              data: base64
            }
          },
          {
            type: 'text',
            text: 'Describe this photo in 2-3 sentences. Focus on the key elements, people, setting, and mood.'
          }
        ]
      }]
    })

    return response.content[0].type === 'text' ? response.content[0].text : ''
  } catch (err) {
    console.error('[Claude] Failed to describe photo from URL:', err)
    return 'A cherished photo moment.'
  }
}
