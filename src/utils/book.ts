import { nanoid } from 'nanoid'
import type { Book, Photo } from '../db/schema'

// Types for spread layout
export interface PhotoPlacement {
  photoId: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  zIndex: number
}

export interface Spread {
  id: string
  leftPage: number
  rightPage: number
  templateId: string
  backgroundColor: string
  photoPlacements: PhotoPlacement[]
  narrative: string
}

export interface BookState {
  spreads: Spread[]
}

// Template definitions
export interface BookTemplate {
  id: string
  name: string
  description: string
  coverImage: string
  defaultSpreads: number
  pageSize: { width: number; height: number }
  layout: {
    name: string
    photoCount: number
  }
}

// Default templates
export const TEMPLATES: BookTemplate[] = [
  {
    id: 'classic',
    name: 'Classic',
    description: 'Timeless single-photo-per-page design',
    coverImage: '/templates/classic-cover.jpg',
    defaultSpreads: 10,
    pageSize: { width: 1800, height: 1200 },
    layout: { name: 'single', photoCount: 1 }
  },
  {
    id: 'collage',
    name: 'Collage',
    description: 'Multiple photos per page in grid layout',
    coverImage: '/templates/collage-cover.jpg',
    defaultSpreads: 10,
    pageSize: { width: 1800, height: 1200 },
    layout: { name: 'grid', photoCount: 4 }
  },
  {
    id: 'scrapbook',
    name: 'Scrapbook',
    description: 'Decorative border with multiple photos',
    coverImage: '/templates/scrapbook-cover.jpg',
    defaultSpreads: 10,
    pageSize: { width: 1800, height: 1200 },
    layout: { name: 'scrapbook', photoCount: 3 }
  }
]

export function generateSpreadId(): string {
  return nanoid(8)
}

export function createEmptySpread(pageIndex: number, templateId: string = 'classic'): Spread {
  return {
    id: generateSpreadId(),
    leftPage: pageIndex * 2,
    rightPage: pageIndex * 2 + 1,
    templateId,
    backgroundColor: '#ffffff',
    photoPlacements: [],
    narrative: ''
  }
}

export function createEmptyBookState(spreads: number = 10, templateId: string = 'classic'): BookState {
  return {
    spreads: Array.from({ length: spreads }, (_, i) => createEmptySpread(i, templateId))
  }
}

export function validateSpreadPhotoPlacement(
  placement: PhotoPlacement,
  photo: Photo,
  template: BookTemplate
): boolean {
  // Check if photo belongs to user (already validated by query)
  // Check if placement is within bounds
  if (placement.x < 0 || placement.y < 0) return false
  if (placement.x + placement.width > template.pageSize.width) return false
  if (placement.y + placement.height > template.pageSize.height) return false
  return true
}

export function serializeBookSpreads(book: Book): BookState {
  try {
    return JSON.parse(book.spreads as unknown as string)
  } catch {
    return createEmptyBookState()
  }
}

export function deserializeBookSpreads(state: BookState): string {
  return JSON.stringify(state)
}