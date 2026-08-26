/** The frames the strip is printed in.
 *
 *  Each layout is one artwork PNG in `public/assets/layouts` with photo windows
 *  cut into it. The windows arrived *painted* rather than transparent — the
 *  checkerboard you see in a design tool got flattened into the export — so this
 *  module finds them and makes them real: it floods the window pixels, records
 *  their boxes, and erases them from a working copy of the art. After that the
 *  rule is simple and the same everywhere: photos go down first, the frame art
 *  goes on top, and whatever the art still covers stays covered.
 *
 *  Doing it here rather than by hand means a new frame is one entry in
 *  `FRAME_LAYOUTS` plus the PNG — no measuring window coordinates in Photoshop
 *  and no numbers to keep in step when the art is redrawn.
 *
 *  A window may also be *fully transparent* rather than checkerboard; that is
 *  what `tools/stamp-trio.swift` punches when it builds the three-window stamp
 *  out of the one-window stamp. Both are windows as far as this module cares. */

export interface SlotRect {
  /** all four in fractions of the artwork */
  x: number
  y: number
  w: number
  h: number
}

export interface FrameLayout {
  id: string
  label: string
  blurb: string
  src: string
  /** how many photos it holds, for the picker and for `applyLayout` */
  slots: number
  /** A window painted in a flat colour instead of the usual checkerboard,
   *  as [r, g, b]. Only the postcard needs one. */
  windowColor?: [number, number, number]
}

export const FRAME_LAYOUTS: FrameLayout[] = [
  {
    id: 'history-explorer',
    label: 'History Explorer',
    blurb: 'Three plates on a deep red ticket.',
    src: '/assets/layouts/history-explorer.png',
    slots: 3,
  },
  {
    id: 'gallery',
    label: 'Gallery Wall',
    blurb: 'Four gilt frames, hung in a row.',
    src: '/assets/layouts/gallery.png',
    slots: 4,
  },
  {
    id: 'gold-ovals',
    label: 'Gold Ovals',
    blurb: 'A pair of oval lockets with frangipani.',
    src: '/assets/layouts/gold-ovals.png',
    slots: 2,
  },
  {
    id: 'stamp',
    label: 'Postage Stamp',
    blurb: 'One plate, perforated, sealed in wax.',
    src: '/assets/layouts/stamp.png',
    slots: 1,
  },
  {
    id: 'stamp-trio',
    label: 'Stamp Trio',
    blurb: 'Three plates on one perforated stamp.',
    src: '/assets/layouts/stamp-trio.png',
    slots: 3,
  },
  {
    id: 'postcard',
    label: 'Explorer Postcard',
    blurb: 'One big plate on illustrated paper.',
    src: '/assets/layouts/postcard.png',
    slots: 1,
    windowColor: [143, 144, 148],
  },
]

export const DEFAULT_FRAME_LAYOUT: FrameLayout = FRAME_LAYOUTS[0]

export function frameLayoutById(id: string): FrameLayout {
  return FRAME_LAYOUTS.find((l) => l.id === id) ?? DEFAULT_FRAME_LAYOUT
}

export interface PreparedFrame {
  layout: FrameLayout
  /** the artwork with its windows erased, ready to lay over the photos */
  art: HTMLCanvasElement
  width: number
  height: number
  /** window boxes, in artwork fractions, top to bottom */
  slots: SlotRect[]
}

/** Prepared frames are cached: the detection pass reads every pixel of a
 *  1700-pixel-tall PNG, which is fine once and wasteful every render. */
const prepared = new Map<string, Promise<PreparedFrame>>()

const WINDOW_MIN_AREA = 0.006
const CHECKER_MIN_BRIGHTNESS = 220
const CHECKER_MAX_SPREAD = 10
const COLOUR_TOLERANCE = 14

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`frame art failed to load: ${src}`))
    img.src = src
  })
}

export function prepareFrame(layout: FrameLayout): Promise<PreparedFrame> {
  const cached = prepared.get(layout.id)
  if (cached) return cached
  const work = detect(layout)
  prepared.set(layout.id, work)
  return work
}

async function detect(layout: FrameLayout): Promise<PreparedFrame> {
  const img = await loadImage(layout.src)
  const width = img.naturalWidth
  const height = img.naturalHeight
  const art = document.createElement('canvas')
  art.width = width
  art.height = height
  const ctx = art.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('no 2d context for frame art')
  ctx.drawImage(img, 0, 0)

  const image = ctx.getImageData(0, 0, width, height)
  const px = image.data
  const total = width * height

  /** A window pixel: already transparent, the flattened checkerboard, or the
   *  flat colour a layout declares. */
  const isWindow = (i: number): boolean => {
    const r = px[i * 4]
    const g = px[i * 4 + 1]
    const b = px[i * 4 + 2]
    const a = px[i * 4 + 3]
    if (a < 32) return true
    if (layout.windowColor) {
      const [wr, wg, wb] = layout.windowColor
      if (
        Math.abs(r - wr) <= COLOUR_TOLERANCE &&
        Math.abs(g - wg) <= COLOUR_TOLERANCE &&
        Math.abs(b - wb) <= COLOUR_TOLERANCE
      ) {
        return true
      }
    }
    if (r < CHECKER_MIN_BRIGHTNESS) return false
    return Math.max(r, g, b) - Math.min(r, g, b) < CHECKER_MAX_SPREAD
  }

  const seen = new Uint8Array(total)
  const slots: SlotRect[] = []
  const stack: number[] = []

  for (let start = 0; start < total; start++) {
    if (seen[start] || !isWindow(start)) continue
    let minX = width
    let maxX = 0
    let minY = height
    let maxY = 0
    let count = 0
    const pixels: number[] = []

    stack.length = 0
    stack.push(start)
    seen[start] = 1
    while (stack.length) {
      const p = stack.pop() as number
      const x = p % width
      const y = (p - x) / width
      pixels.push(p)
      count += 1
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      const neighbours = [
        x > 0 ? p - 1 : -1,
        x < width - 1 ? p + 1 : -1,
        y > 0 ? p - width : -1,
        y < height - 1 ? p + width : -1,
      ]
      for (const q of neighbours) {
        if (q < 0 || seen[q] || !isWindow(q)) continue
        seen[q] = 1
        stack.push(q)
      }
    }

    // Too small to be a photo window, or running off the edge of the sheet —
    // that is the art's own transparent margin, not a window.
    const touchesEdge = minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1
    if (count / total < WINDOW_MIN_AREA || touchesEdge) continue

    for (const p of pixels) px[p * 4 + 3] = 0
    slots.push({
      x: minX / width,
      y: minY / height,
      w: (maxX - minX + 1) / width,
      h: (maxY - minY + 1) / height,
    })
  }

  ctx.putImageData(image, 0, 0)
  slots.sort((a, b) => a.y - b.y || a.x - b.x)

  return { layout, art, width, height, slots }
}

/** Pixel rectangle of a slot on a strip drawn at `w` x `h`. */
export function slotRect(frame: PreparedFrame, index: number, w: number, h: number) {
  const slot = frame.slots[index]
  if (!slot) return null
  return { x: slot.x * w, y: slot.y * h, w: slot.w * w, h: slot.h * h }
}
