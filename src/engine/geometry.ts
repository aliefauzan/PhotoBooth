/** Strip geometry — the single source of truth shared by the SVG/CSS preview
 *  and the canvas export. All numbers are in "strip units" (px at export scale).
 *  If you change a number here, both renderers follow; change it anywhere else
 *  and the downloaded PNG stops matching what was on screen. */

/** The plate shape a session was shot at. Chosen once in the booth and carried
 *  on the StripConfig, so the lens, the strip and the exported PNG all agree. */
export type PlateAspect = '4:5' | '3:4' | '4:3' | '16:9'

export const PLATE_ASPECTS: Record<PlateAspect, number> = {
  '4:5': 4 / 5,
  '3:4': 3 / 4,
  '4:3': 4 / 3,
  '16:9': 16 / 9,
}

export const PLATE_ASPECT_ORDER: PlateAspect[] = ['4:5', '3:4', '4:3', '16:9']

export const DEFAULT_PLATE_ASPECT: PlateAspect = '4:5'

export const STRIP = {
  width: 840,
  sidePadding: 56,
  topPadding: 64,
  photoGap: 44,
  photoWidth: 728,
  captionHeight: 150,
  bottomPadding: 48,
} as const

/** Plate height for an aspect. The plate is always the full photo width; only
 *  its height moves, so the strip stays 840 units wide whatever you shoot. */
export function photoHeight(aspect: PlateAspect): number {
  return Math.round(STRIP.photoWidth / PLATE_ASPECTS[aspect])
}

export function stripHeight(shotCount: number, aspect: PlateAspect): number {
  return (
    STRIP.topPadding +
    shotCount * photoHeight(aspect) +
    Math.max(0, shotCount - 1) * STRIP.photoGap +
    (shotCount > 0 ? STRIP.captionHeight : 0) +
    STRIP.bottomPadding
  )
}

export function photoRect(index: number, aspect: PlateAspect) {
  const h = photoHeight(aspect)
  return {
    x: (STRIP.width - STRIP.photoWidth) / 2,
    y: STRIP.topPadding + index * (h + STRIP.photoGap),
    w: STRIP.photoWidth,
    h,
  }
}

/** Baseline for the caption that sits under the last plate. */
export function captionY(shotCount: number, aspect: PlateAspect): number {
  return (
    STRIP.topPadding +
    shotCount * photoHeight(aspect) +
    Math.max(0, shotCount - 1) * STRIP.photoGap +
    STRIP.captionHeight / 2
  )
}

/** Deterministic torn-paper edge, shared by the SVG preview and the canvas
 *  painter so both tear identically. Points run clockwise from the top-left
 *  corner as [x, y] jitter pairs applied inward from the photo rect. */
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

/** Arched window outline, shared by the SVG preview and the canvas painter.
 *  The springing line drops as the plate gets wider than it is tall, so a
 *  landscape plate gets a shallow arch instead of a squashed dome. */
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

/** Palette mirrored from index.css @theme so the canvas painter never reads CSS. */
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
