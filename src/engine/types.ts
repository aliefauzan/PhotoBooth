import type { PlateAspect } from './geometry'

export type { PlateAspect }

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
  /** captured frame as PNG data URL */
  dataUrl: string | null
  frameStyle: FrameStyle
  stickers: StickerPlacement[]
}

export interface StripConfig {
  shots: Shot[]
  caption: string
  /** the plate shape this session was shot at */
  plateAspect: PlateAspect
}
