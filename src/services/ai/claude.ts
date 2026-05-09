import Anthropic from '@anthropic-ai/sdk'
import { env } from '../../utils/env'

const client = new Anthropic({
  apiKey: env.ANTHROPIC_API_KEY
})

export interface NarrativeResult {
  text: string
  style: 'narrative' | 'poetic' | 'caption'
}

export async function generateNarrative(
  photoDescription: string,
  context?: string
): Promise<NarrativeResult> {
  const prompt = `You are writing heartfelt captions for a photo book. Based on the photo description: "${photoDescription}"${context ? `. Context: ${context}` : ''}

Write a short, warm narrative (2-3 sentences) that captures the moment.`

  const response = await client.messages.create({
    model: env.CLAUDE_MODEL,
    max_tokens: 150,
    messages: [{
      role: 'user',
      content: prompt
    }]
  })

  const text = response.content[0].type === 'text' ? response.content[0].text : ''

  return {
    text,
    style: 'narrative'
  }
}

export async function describePhoto(imageBase64: string): Promise<string> {
  const response = await client.messages.create({
    model: env.CLAUDE_MODEL,
    max_tokens: 200,
    messages: [{
      role: 'user',
      content: [{
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/jpeg',
          data: imageBase64
        }
      }, {
        type: 'text',
        text: 'Describe this photo in 2-3 sentences. Focus on the key elements, people, setting, and mood.'
      }]
    }]
  })

  return response.content[0].type === 'text' ? response.content[0].text : ''
}