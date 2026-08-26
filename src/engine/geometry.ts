/** Booth geometry.
 *
 *  What is left in here belongs to the *camera*, not to the strip: the plate
 *  shape a session is shot at, the cell the lens renders, and the shapes the
 *  lens's frame art is drawn from. The strip's own layout moved out — it is
 *  read off the frame artwork now, in engine/layouts.ts. */

/** The plate shape a session was shot at. Chosen once in the booth and carried
 *  on the StripConfig, so the lens and the plates agree. */
export type PlateAspect = '4:5' | '3:4' | '4:3' | '16:9'

export const PLATE_ASPECTS: Record<PlateAspect, number> = {
  '4:5': 4 / 5,
  '3:4': 3 / 4,
  '4:3': 4 / 3,
  '16:9': 16 / 9,
}

export const PLATE_ASPECT_ORDER: PlateAspect[] = ['4:5', '3:4', '4:3', '16:9']

export const DEFAULT_PLATE_ASPECT: PlateAspect = '4:5'

/** The working sheet the lens is composed on, in "strip units". Only the booth
 *  uses these now; the printed strip takes its size from the frame art. */
export const STRIP = {
  width: 840,
  topPadding: 64,
  photoWidth: 728,
} as const

/** Plate height for an aspect, at the booth's working plate width. */
export function photoHeight(aspect: PlateAspect): number {
  return Math.round(STRIP.photoWidth / PLATE_ASPECTS[aspect])
}

/** The lens cell: one plate, centred on the working sheet, with room above it
 *  for the frame art the lens wears. */
export function plateRect(aspect: PlateAspect) {
  return {
    x: (STRIP.width - STRIP.photoWidth) / 2,
    y: STRIP.topPadding,
    w: STRIP.photoWidth,
    h: photoHeight(aspect),
  }
}

/** Deterministic torn-paper edge. Points run clockwise from the top-left corner
 *  as [x, y] jitter pairs applied inward from the photo rect. */
export function tornEdge(seed: number, w: number, h: number): Array<[number, number]> {
  const rand = mulberry32(seed * 7919 + 13)
  const step = 46
  const pts: Array<[number, number]> = []
  const jitter = () => rand() * 16
  // top edge, left→right
  for (let x = 0; x <= w; x += step) pts.push([x, -jitter()])
  // right edge, top→bottom
  for (let y = step; y <= h; y += step) pts.push([w + jitter(), y])
  // bottom edge, right→left
  for (let x = w - step; x >= 0; x -= step) pts.push([x, h + jitter()])
  // left edge, bottom→top
  for (let y = h - step; y > 0; y -= step) pts.push([-jitter(), y])
  return pts
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Arched window outline. The springing line drops as the plate gets wider than
 *  it is tall, so a landscape plate gets a shallow arch instead of a squashed
 *  dome. */
export function archRise(w: number, h: number): number {
  return Math.min(w / 2, h * 0.55)
}

export function archPath(x: number, y: number, w: number, h: number): string {
  const r = archRise(w, h)
  return [
    `M ${x} ${y + h}`,
    `L ${x} ${y + r}`,
    `A ${w / 2} ${r} 0 0 1 ${x + w} ${y + r}`,
    `L ${x + w} ${y + h}`,
    'Z',
  ].join(' ')
}

/** Perforation punch positions for the stamp frame: evenly spaced along the
 *  mat's outer rectangle, corners included once. */
export function perforationPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  spacing: number,
): Array<[number, number]> {
  const pts: Array<[number, number]> = []
  const nx = Math.max(2, Math.round(w / spacing))
  const ny = Math.max(2, Math.round(h / spacing))
  for (let i = 0; i <= nx; i++) pts.push([x + (w * i) / nx, y])
  for (let i = 1; i < ny; i++) pts.push([x + w, y + (h * i) / ny])
  for (let i = nx - 1; i >= 0; i--) pts.push([x + (w * i) / nx, y + h])
  for (let i = ny - 1; i > 0; i--) pts.push([x, y + (h * i) / ny])
  return pts
}

/** Palette mirrored from index.css @theme so canvas painters never read CSS. */
export const PALETTE = {
  paper: '#FDF2DE',
  parchment: '#F4EADD',
  seal: '#6E2D26',
  chestnut: '#6E3B26',
  ink: '#1D1D1D',
  umber: '#58453E',
  track: '#C3BAAB',
  ring: '#8F8B88',
  expedition: '#B44934',
  gilt: '#E0B341',
} as const
