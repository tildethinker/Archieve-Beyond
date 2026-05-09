import { env } from '../../utils/env'

const WHATSAPP_API_URL = env.WHATSAPP_BUSINESS_API_URL
const PHONE_NUMBER_ID = env.WHATSAPP_PHONE_NUMBER_ID
const ACCESS_TOKEN = env.WHATSAPP_ACCESS_TOKEN

export interface WhatsAppMessage {
  messagingProduct: string
  to: string
  type: string
  text?: {
    body: string
    preview_url?: boolean
  }
  image?: {
    link: string
    caption?: string
  }
}

export interface WhatsAppWebhookPayload {
  object: string
  entry: {
    id: string
    changes: {
      value: {
        messaging_product: string
        metadata: {
          display_phone_number: string
          phone_number_id: string
        }
        contacts?: {
          profile: { name: string }
          wa_id: string
        }[]
        messages?: {
          from: string
          id: string
          timestamp: string
          type: string
          text?: { body: string }
          image?: { id: string; mime_type: string; sha256: string; url: string }
        }[]
      }
      field: string
    }[]
  }[]
}

export async function sendWhatsAppMessage(to: string, message: Partial<WhatsAppMessage>): Promise<void> {
  if (!WHATSAPP_API_URL || !PHONE_NUMBER_ID || !ACCESS_TOKEN) {
    console.warn('WhatsApp not configured, skipping message send')
    return
  }

  const payload: WhatsAppMessage = {
    messagingProduct: 'whatsapp',
    to,
    type: 'text',
    ...message
  } as WhatsAppMessage

  const response = await fetch(`${WHATSAPP_API_URL}/${PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  })

  if (!response.ok) {
    throw new Error(`WhatsApp API error: ${response.statusText}`)
  }
}

export function verifyWebhook(token: string): boolean {
  return token === env.WHATSAPP_WEBHOOK_VERIFY_TOKEN
}

export function parseWhatsAppWebhook(body: WhatsAppWebhookPayload) {
  const changes = body.entry?.[0]?.changes?.[0]?.value
  if (!changes) return null

  const message = changes.messages?.[0]
  if (!message) return null

  return {
    from: message.from,
    id: message.id,
    timestamp: message.timestamp,
    type: message.type,
    text: message.text?.body,
    imageUrl: message.image?.url,
    imageMimeType: message.image?.mime_type
  }
}