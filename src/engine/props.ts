import type { FaceReading } from './face'

/** Live props — things the walker wears while the shutter runs.
 *
 *  The set is Balinese ceremonial dress plus the expedition hat the booth is
 *  named after: a gebogan offering tower, a gilded gelungan crown, the pith
 *  helmet, a frangipani behind the ear and an udeng headcloth. Everything but
 *  the flower rides the head; the flower rides an ear.
 *
 *  Each prop is one cut-out PNG in `public/assets/props`: photographed art with
 *  its background lifted away and the sheet trimmed to the artwork's own
 *  bounding box — so the box a placement talks about *is* the prop, and no
 *  attachment number is measured against empty margin. The cutting is done once,
 *  outside the app, because a prop must arrive without a background and the
 *  booth should not spend a frame budget discovering that.
 *
 *  A prop is painted into a box in *plate* coordinates, on top of whatever the
 *  effect produced, by the same painter the lens and the shutter both run — so
 *  the crown sits where it looked like it sat.
 *
 *  Placement comes from the faces the tracker can see (engine/face.ts) — every
 *  one of them, so a pair leaning into the lens both get crowned. Each prop
 *  declares which feature it hangs off, how wide it is relative to the head and
 *  which part of its own art lands on that feature. When no face is found the
 *  prop falls back to a spot on the plate that the walker can drag, so the booth
 *  still works without the model. */

export type PropId = 'gebogan' | 'gelungan' | 'pith-helmet' | 'melati' | 'udeng'

/** Which feature of the face a prop hangs off. */
export type FacePoint = 'forehead' | 'eyes' | 'nose' | 'chin' | 'ear'

export interface FaceAttachment {
  point: FacePoint
  /** which ear, for `point: 'ear'`. Screen sides, not the subject's. */
  side?: 'left' | 'right'
  /** prop width as a multiple of the head's width */
  widthOfFace: number
  /** which fraction down its own art lands on that point — the helmet's brim is
   *  at 0.72, so anchoring the brim to the forehead puts the crown above it */
  originY: number
  /** nudge along the head's own vertical axis, in head widths, positive down.
   *  Measured from the landmark, and the `forehead` landmark sits at the
   *  *hairline* — the skull keeps going about 0.4 head widths above it, so a
   *  thing that rests on top of the head needs a negative offset, not a
   *  positive one. */
  offsetY: number
  /** nudge along the head's own horizontal axis, in head widths, away from the
   *  centre of the face — how a flower clears the ear it is tucked behind */
  offsetX?: number
}

export interface BoothProp {
  id: PropId
  label: string
  /** the cut-out artwork; its own pixel ratio is the prop's aspect */
  src: string
  /** how it rides a tracked face */
  attach: FaceAttachment
  /** where it lands when there is no face: centre x, centre y and width, all as
   *  fractions of the plate */
  home: { x: number; y: number; scale: number }
}

/** Placement of the chosen prop on the plate, in fractions of the plate box —
 *  the same convention stickers use, so a prop survives a change of plate
 *  shape without moving. */
export interface PropPlacement {
  id: PropId
  x: number
  y: number
  /** width as a fraction of plate width */
  scale: number
}

/** A prop resolved to pixels on the frame being painted. Both the tracked and
 *  the hand-placed paths end here, so `paintProp` has one job. */
export interface PropDraw {
  id: PropId
  /** centre, in pixels */
  cx: number
  cy: number
  /** width, in pixels */
  width: number
  /** radians, clockwise */
  rotation: number
}

export const PROPS: BoothProp[] = [
  {
    id: 'gebogan',
    label: 'Gebogan',
    src: '/assets/props/gebogan.png',
    // A gebogan is *carried on the crown of the head*, not worn over the brow:
    // the bottom of the tray is the anchor (originY 0.99), and it is lifted
    // clear of the skull, because the forehead landmark sits at the hairline
    // and the top of a head is roughly half a head width above it.
    attach: { point: 'forehead', widthOfFace: 2.1, originY: 0.99, offsetY: -0.42 },
    home: { x: 0.5, y: 0.3, scale: 0.55 },
  },
  {
    id: 'gelungan',
    label: 'Gelungan',
    src: '/assets/props/gelungan.png',
    attach: { point: 'forehead', widthOfFace: 2.05, originY: 0.68, offsetY: -0.02 },
    home: { x: 0.5, y: 0.24, scale: 0.9 },
  },
  {
    id: 'pith-helmet',
    label: 'Pith helmet',
    src: '/assets/props/pith-helmet.png',
    attach: { point: 'forehead', widthOfFace: 1.55, originY: 0.72, offsetY: 0.02 },
    home: { x: 0.5, y: 0.22, scale: 0.72 },
  },
  {
    id: 'melati',
    label: 'Frangipani',
    src: '/assets/props/melati.png',
    // behind the ear on the screen-right side, nudged clear of the head
    attach: {
      point: 'ear',
      side: 'right',
      widthOfFace: 0.58,
      originY: 0.5,
      offsetY: 0.12,
      offsetX: 0.14,
    },
    home: { x: 0.72, y: 0.4, scale: 0.26 },
  },
  {
    id: 'udeng',
    label: 'Udeng',
    src: '/assets/props/udeng.png',
    attach: { point: 'forehead', widthOfFace: 2.3, originY: 0.9, offsetY: 0.05 },
    home: { x: 0.5, y: 0.26, scale: 0.8 },
  },
]

export function propById(id: PropId): BoothProp | undefined {
  return PROPS.find((p) => p.id === id)
}

/* ---- the artwork ------------------------------------------------------- */

/** Loaded prop art, one image per prop, kept for the life of the page: the lens
 *  asks for it sixty times a second and the shutter asks again at plate size. */
const images = new Map<PropId, HTMLImageElement>()

/** The prop's artwork if it is decoded and ready to paint, else null — asking
 *  starts the load. Nothing is drawn until the art lands, which is the honest
 *  answer: half a hat is worse than no hat for the frame or two it takes. */
function artwork(id: PropId): HTMLImageElement | null {
  let image = images.get(id)
  if (!image) {
    const prop = propById(id)
    if (!prop) return null
    image = new Image()
    image.decoding = 'async'
    image.src = prop.src
    images.set(id, image)
  }
  return image.complete && image.naturalWidth > 0 ? image : null
}

/** Pull every prop's art down ahead of time. The booth calls this when the
 *  drawer opens, so the tiles fill in together rather than one at a time. */
export function preloadProps() {
  for (const prop of PROPS) artwork(prop.id)
}

/** Width ÷ height of the art. It comes out of the image rather than a number
 *  kept beside it, so re-cutting a prop can never leave the two disagreeing. */
function aspectOf(id: PropId): number | null {
  const image = artwork(id)
  return image ? image.naturalWidth / image.naturalHeight : null
}

export function homePlacement(id: PropId): PropPlacement | null {
  const prop = propById(id)
  return prop ? { id, ...prop.home } : null
}

/** Where a prop sits on one tracked face. Everything is derived from the head's
 *  own width and tilt, so leaning in, backing off or tipping your head takes
 *  the prop with you. */
export function trackedDraw(
  id: PropId,
  face: FaceReading,
  w: number,
  h: number,
  /** the walker's own size tweak, 1 being the size the face asks for */
  sizeAdjust = 1,
): PropDraw | null {
  const prop = propById(id)
  const aspect = aspectOf(id)
  if (!prop || !aspect) return null

  const { point, side = 'right' } = prop.attach
  const anchorPoint =
    point === 'eyes'
      ? face.eyes
      : point === 'nose'
        ? face.nose
        : point === 'chin'
          ? face.chin
          : point === 'ear'
            ? side === 'left'
              ? face.earLeft
              : face.earRight
            : face.forehead

  // work in pixels: the face is in frame fractions, and x and y fractions are
  // not the same length unless the frame happens to be square
  const width = prop.attach.widthOfFace * face.faceWidth * w * sizeAdjust
  const height = width / aspect
  const anchorX = anchorPoint.x * w
  const anchorY = anchorPoint.y * h

  // both offsets and the origin run along the head's own axes, so they turn
  // with it — a tipped head keeps its crown on, and a flower stays by its ear
  const down = prop.attach.offsetY * face.faceWidth * w - (prop.attach.originY - 0.5) * height
  const outward = (prop.attach.offsetX ?? 0) * face.faceWidth * w * (side === 'left' ? -1 : 1)
  const sin = Math.sin(face.roll)
  const cos = Math.cos(face.roll)

  return {
    id,
    cx: anchorX + cos * outward - sin * down,
    cy: anchorY + sin * outward + cos * down,
    width,
    rotation: face.roll,
  }
}

/** Every face in the frame wears the prop — a booth is rarely one person, and a
 *  crown on only the first head found is worse than no crown at all. */
export function trackedDraws(
  id: PropId,
  faces: FaceReading[],
  w: number,
  h: number,
  sizeAdjust = 1,
): PropDraw[] {
  const draws: PropDraw[] = []
  for (const face of faces) {
    const draw = trackedDraw(id, face, w, h, sizeAdjust)
    if (draw) draws.push(draw)
  }
  return draws
}

/** Where a prop sits with no face to go by: the placement the walker dragged. */
export function manualDraw(placement: PropPlacement | null, w: number, h: number): PropDraw | null {
  if (!placement) return null
  if (!propById(placement.id) || !aspectOf(placement.id)) return null
  return {
    id: placement.id,
    cx: placement.x * w,
    cy: placement.y * h,
    width: placement.scale * w,
    rotation: 0,
  }
}

/** Paint a resolved prop. The lens loop, the drawer's thumbnails and the
 *  shutter all end up here, so the crown lands where it looked like it landed. */
export function paintProp(ctx: CanvasRenderingContext2D, draw: PropDraw | null) {
  if (!draw) return
  const image = artwork(draw.id)
  if (!image) return
  const height = (draw.width * image.naturalHeight) / image.naturalWidth
  ctx.save()
  ctx.translate(draw.cx, draw.cy)
  ctx.rotate(draw.rotation)
  ctx.drawImage(image, -draw.width / 2, -height / 2, draw.width, height)
  ctx.restore()
}

/** Paint a whole frame's worth of props — one per face. */
export function paintProps(ctx: CanvasRenderingContext2D, draws: PropDraw[]) {
  for (const draw of draws) paintProp(ctx, draw)
}
