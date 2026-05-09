import QRCode from 'qrcode'
import { env } from '../../utils/env'
import { nanoid } from 'nanoid'

export interface QRCodeResult {
  id: string
  dataUrl: string
  url: string
}

export async function generateQRCode(
  pageIndex: number,
  bookId: string
): Promise<QRCodeResult> {
  const id = nanoid(8)
  const url = `${env.QR_CODE_BASE_URL}/${bookId}/page/${pageIndex}`

  const dataUrl = await QRCode.toDataURL(url, {
    width: 300,
    margin: 2,
    color: {
      dark: '#000000',
      light: '#ffffff'
    }
  })

  return { id, dataUrl, url }
}

export async function generateQRCodeBatch(
  pageCount: number,
  bookId: string
): Promise<QRCodeResult[]> {
  return Promise.all(
    Array.from({ length: pageCount }, (_, i) => generateQRCode(i, bookId))
  )
}