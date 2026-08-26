import type { FrameStyle } from './types'
import type { PaperTone } from './geometry'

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

/** A layout: how many plates the strip holds, how they are ranked across the
 *  page, what frame they wear and what paper they print on. Picked in the editor
 *  AFTER the booth roll is shot, so it can never decide the plate shape — that
 *  is fixed by the camera and lives on StripConfig.plateAspect.
 *
 *  `columns` is what separates a ribbon from a contact sheet: one column is the
 *  classic photobooth strip, two or three tile the same plates into a sheet.
 *  Everything about the drawing follows from geometry.ts's StripGrid. */
export interface StripLayout {
  id: string
  label: string
  /** one line of museum-postcard copy under the name */
  blurb: string
  /** plates on the strip; a layout needs at least this many plates on the roll */
  slots: number
  /** plates per row */
  columns: number
  frameStyle: FrameStyle
  paper: PaperTone
  /** optional shelf tag on the card */
  tag?: 'new' | 'favourite'
}

/** Ribbons first, then sheets — the picker groups on this. */
export const LAYOUTS: StripLayout[] = [
  // ---- one column: the classic ribbon -----------------------------------
  {
    id: 'single-plate',
    label: 'Single Plate',
    blurb: 'One pose, one medallion, no committee.',
    slots: 1,
    columns: 1,
    frameStyle: 'medallion',
    paper: 'seal',
  },
  {
    id: 'calling-card',
    label: 'Calling Card',
    blurb: 'One arched portrait on ivory stock.',
    slots: 1,
    columns: 1,
    frameStyle: 'arch',
    paper: 'ivory',
  },
  {
    id: 'medallion-pair',
    label: 'Medallion Pair',
    blurb: 'Two gilt roundels, one above the other.',
    slots: 2,
    columns: 1,
    frameStyle: 'medallion',
    paper: 'ivory',
  },
  {
    id: 'double-feature',
    label: 'Double Feature',
    blurb: 'Two brass plaques on ink-dark stock.',
    slots: 2,
    columns: 1,
    frameStyle: 'plaque',
    paper: 'ink',
  },
  {
    id: 'classics',
    label: 'The Classics',
    blurb: 'Three portraits, perforated like postage.',
    slots: 3,
    columns: 1,
    frameStyle: 'stamp',
    paper: 'ivory',
    tag: 'favourite',
  },
  {
    id: 'field-notes',
    label: 'Field Notes',
    blurb: 'Three plates torn from the notebook.',
    slots: 3,
    columns: 1,
    frameStyle: 'torn',
    paper: 'parchment',
  },
  {
    id: 'temple-arch',
    label: 'Temple Arch',
    blurb: 'Three arched windows, sealed in red.',
    slots: 3,
    columns: 1,
    frameStyle: 'arch',
    paper: 'ivory',
  },
  {
    id: 'night-post',
    label: 'Night Post',
    blurb: 'Three stamps on the darkest stock we keep.',
    slots: 3,
    columns: 1,
    frameStyle: 'stamp',
    paper: 'ink',
    tag: 'new',
  },
  {
    id: 'quartet',
    label: 'Quartet',
    blurb: 'Four poses, one long ribbon of paper.',
    slots: 4,
    columns: 1,
    frameStyle: 'stamp',
    paper: 'parchment',
    tag: 'favourite',
  },
  {
    id: 'brass-plaque',
    label: 'Brass Plaque',
    blurb: 'Four plates screwed onto sealing wax.',
    slots: 4,
    columns: 1,
    frameStyle: 'plaque',
    paper: 'seal',
  },
  {
    id: 'five-act',
    label: 'Five Act',
    blurb: 'Five torn plates, top to bottom.',
    slots: 5,
    columns: 1,
    frameStyle: 'torn',
    paper: 'parchment',
  },
  {
    id: 'long-six',
    label: 'The Long Six',
    blurb: 'Six stamps for the whole roll.',
    slots: 6,
    columns: 1,
    frameStyle: 'stamp',
    paper: 'ivory',
  },

  // ---- two columns and up: the contact sheet ----------------------------
  {
    id: 'diptych',
    label: 'Diptych',
    blurb: 'Two plates side by side, like a locket.',
    slots: 2,
    columns: 2,
    frameStyle: 'plaque',
    paper: 'parchment',
    tag: 'new',
  },
  {
    id: 'twin-arches',
    label: 'Twin Arches',
    blurb: 'A pair of arched windows, shoulder to shoulder.',
    slots: 2,
    columns: 2,
    frameStyle: 'arch',
    paper: 'seal',
  },
  {
    id: 'contact-four',
    label: 'Contact Sheet',
    blurb: 'Four plates in a two-by-two block.',
    slots: 4,
    columns: 2,
    frameStyle: 'stamp',
    paper: 'ivory',
    tag: 'favourite',
  },
  {
    id: 'coin-set',
    label: 'Coin Set',
    blurb: 'Four medallions ranked two by two.',
    slots: 4,
    columns: 2,
    frameStyle: 'medallion',
    paper: 'seal',
  },
  {
    id: 'pinboard',
    label: 'Pinboard',
    blurb: 'Six torn plates, three rows of two.',
    slots: 6,
    columns: 2,
    frameStyle: 'torn',
    paper: 'parchment',
    tag: 'new',
  },
  {
    id: 'full-sheet',
    label: 'Full Sheet',
    blurb: 'All eight plates, four rows of two.',
    slots: 8,
    columns: 2,
    frameStyle: 'stamp',
    paper: 'ivory',
  },
  {
    id: 'triptych',
    label: 'Triptych',
    blurb: 'Three plates across, one row.',
    slots: 3,
    columns: 3,
    frameStyle: 'plaque',
    paper: 'ink',
    tag: 'new',
  },
  {
    id: 'proof-six',
    label: 'Proof Sheet',
    blurb: 'Six small stamps, three across.',
    slots: 6,
    columns: 3,
    frameStyle: 'stamp',
    paper: 'parchment',
  },
]

/** The layout the editor opens on. Three plates fits every legal roll (4-8). */
export const DEFAULT_LAYOUT: StripLayout =
  LAYOUTS.find((l) => l.id === 'classics') ?? LAYOUTS[0]
