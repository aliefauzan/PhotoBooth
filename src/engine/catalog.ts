import type { FrameStyle } from './types'

export interface StickerAsset {
  id: string
  src: string
  label: string
}

const STICKER_IDS = [
  'sticker-1-04', 'sticker-1-08', 'sticker-1-21', 'sticker-1-25',
  'sticker-2-02', 'sticker-2-03', 'sticker-2-09', 'sticker-2-11',
  'sticker-2-16', 'sticker-2-18', 'sticker-2-26', 'sticker-2-28',
  'sticker-2-30', 'sticker-3-07', 'sticker-3-09', 'sticker-3-16',
  'sticker-3-18', 'sticker-3-24', 'sticker-3-26', 'sticker-3-27',
  'sticker-3-32',
] as const

const LABELS: Record<string, string> = {
  'sticker-1-04': 'Bloom',
  'sticker-1-08': 'Frond',
  'sticker-1-21': 'Parasol',
  'sticker-1-25': 'Sprig',
  'sticker-2-02': 'Temple gate',
  'sticker-2-03': 'Lantern',
  'sticker-2-09': 'Dancer',
  'sticker-2-11': 'Barong',
  'sticker-2-16': 'Offering',
  'sticker-2-18': 'Boat',
  'sticker-2-26': 'Rice terrace',
  'sticker-2-28': 'Palm',
  'sticker-2-30': 'Volcano',
  'sticker-3-07': 'Star',
  'sticker-3-09': 'Sun',
  'sticker-3-16': 'Shell',
  'sticker-3-18': 'Wave',
  'sticker-3-24': 'Fruit',
  'sticker-3-26': 'Leaf',
  'sticker-3-27': 'Moth',
  'sticker-3-32': 'Plaque',
}

export const STICKERS: StickerAsset[] = STICKER_IDS.map((id) => ({
  id,
  src: `/assets/stickers/${id}.png`,
  label: LABELS[id] ?? id,
}))

export interface FrameMeta {
  id: FrameStyle
  label: string
}

export const FRAMES: FrameMeta[] = [
  { id: 'stamp', label: 'Postage stamp' },
  { id: 'torn', label: 'Torn paper' },
  { id: 'medallion', label: 'Medallion' },
  { id: 'plaque', label: 'Plaque' },
  { id: 'arch', label: 'Temple arch' },
]
