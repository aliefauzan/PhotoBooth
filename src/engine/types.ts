import type { PaperTone, PlateAspect } from './geometry'

export type { PaperTone, PlateAspect }

/** Shared contracts for the Paper Booth app.
 *  Coordinates are fractions of the photo box (0..1), so previews and the
 *  export renderer can never disagree about pixel sizes. */

export type FrameStyle = 'stamp' | 'torn' | 'medallion' | 'plaque' | 'arch'

export interface StickerPlacement {
  /** unique within a shot */
  id: string
  /** public asset path, e.g. /assets/stickers/sticker-2-09.png */
  src: string
  /** center position — x as fraction of photo width, y as fraction of photo height */
  x: number
  y: number
  /** width as fraction of photo box width */
  scale: number
  /** degrees, clockwise */
  rotation: number
}

export interface Shot {
  id: string
  /** captured frame as PNG data URL — a copy of roll[sourceIndex] */
  dataUrl: string | null
  /** which plate of the booth roll fills this slot, or null while it is empty.
   *  The roll is shot first and lives on the session; a layout only decides how
   *  many slots there are and which roll plate each one shows. */
  sourceIndex: number | null
  frameStyle: FrameStyle
  stickers: StickerPlacement[]
}

export interface StripConfig {
  shots: Shot[]
  caption: string
  /** the plate shape this session was shot at */
  plateAspect: PlateAspect
  /** plates per row; 1 is the classic ribbon, 2+ makes a contact sheet */
  columns: number
  /** the paper stock the layout picked; both renderers ground the strip in it */
  paper: PaperTone
  /** which catalog layout the strip is currently arranged in */
  layoutId: string
}
