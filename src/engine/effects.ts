/** Booth effects.
 *
 *  One painter drives everything: the lens the walker looks at, the twelve
 *  thumbnails in the effects drawer, and the plate that actually gets captured
 *  all call `drawEffect`. There is no second implementation to drift — what the
 *  lens shows is literally the frame the shutter keeps, effect and all.
 *
 *  Two kinds of effect, both plain canvas work with no model to download:
 *   - a colour pass, expressed as a `ctx.filter` string;
 *   - a geometric pass, drawn as concentric rings or bands of the frame, each
 *     redrawn at its own scale, rotation or mirroring. Cheap enough for a dozen
 *     live thumbnails, and identical at capture resolution. */

export type EffectId =
  | 'normal'
  | 'noir'
  | 'sepia'
  | 'negative'
  | 'fever'
  | 'overexposed'
  | 'bugout'
  | 'pinhead'
  | 'whirlpool'
  | 'funhouse'
  | 'symmetry'
  | 'kaleidoscope'

type Warp = 'bugout' | 'pinhead' | 'whirlpool' | 'funhouse' | 'symmetry' | 'kaleidoscope'

export interface BoothEffect {
  id: EffectId
  label: string
  /** canvas filter string; 'none' leaves the colour alone */
  filter: string
  /** optional geometric pass, applied after the colour pass */
  warp?: Warp
}

export const EFFECTS: BoothEffect[] = [
  { id: 'normal', label: 'As you are', filter: 'none' },
  { id: 'noir', label: 'Noir', filter: 'grayscale(1) contrast(1.35) brightness(0.95)' },
  { id: 'sepia', label: 'Old Sepia', filter: 'sepia(0.85) contrast(1.1) brightness(1.05)' },
  { id: 'negative', label: 'Negative', filter: 'invert(1) hue-rotate(180deg)' },
  { id: 'fever', label: 'Fever Chart', filter: 'saturate(3) hue-rotate(-35deg) contrast(1.3)' },
  // no blur here on purpose: a blur samples past the edge of the frame and
  // leaves the border semi-transparent, which on a strip means paper showing
  // through the plate
  { id: 'overexposed', label: 'Overexposed', filter: 'brightness(1.4) contrast(0.8) saturate(0.85)' },
  { id: 'bugout', label: 'Bug Out', filter: 'none', warp: 'bugout' },
  { id: 'pinhead', label: 'Pinhead', filter: 'none', warp: 'pinhead' },
  { id: 'whirlpool', label: 'Whirlpool', filter: 'none', warp: 'whirlpool' },
  { id: 'funhouse', label: 'Funhouse', filter: 'none', warp: 'funhouse' },
  { id: 'symmetry', label: 'Symmetry', filter: 'none', warp: 'symmetry' },
  { id: 'kaleidoscope', label: 'Kaleidoscope', filter: 'none', warp: 'kaleidoscope' },
]

export const DEFAULT_EFFECT: EffectId = 'normal'

export function effectById(id: EffectId): BoothEffect {
  return EFFECTS.find((e) => e.id === id) ?? EFFECTS[0]
}

/** Anything the booth can paint from: a live video, or a canvas. */
export type EffectSource = HTMLVideoElement | HTMLCanvasElement

function sourceSize(source: EffectSource): { w: number; h: number } {
  return source instanceof HTMLVideoElement
    ? { w: source.videoWidth, h: source.videoHeight }
    : { w: source.width, h: source.height }
}

/** The scratch sheet a warp reads from. One per document — warps run inside a
 *  single animation frame, so nothing else can be using it. */
let scratch: HTMLCanvasElement | null = null

function scratchFor(w: number, h: number): HTMLCanvasElement {
  if (!scratch) scratch = document.createElement('canvas')
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w
    scratch.height = h
  }
  return scratch
}

/** How many rings or bands a warp is drawn from. Scales with the target: a
 *  thumbnail does not need forty rings, and a capture would band without them. */
function steps(h: number): number {
  // more rings means finer seams between them; a plate can afford them, a
  // 130-pixel thumbnail cannot
  return Math.max(10, Math.min(64, Math.round(h / 12)))
}

/** Paint `source` into `ctx` at w x h, cover-cropped, mirrored selfie-style,
 *  with `effect` applied. The whole booth goes through here. */
export function drawEffect(
  ctx: CanvasRenderingContext2D,
  source: EffectSource,
  w: number,
  h: number,
  effect: BoothEffect,
): boolean {
  const size = sourceSize(source)
  if (!size.w || !size.h) return false

  // cover-crop: take the biggest centred rect of the source with the target's
  // shape, so nothing is squashed on the way in
  const targetAspect = w / h
  let sw = size.w
  let sh = size.w / targetAspect
  if (sh > size.h) {
    sh = size.h
    sw = size.h * targetAspect
  }
  const sx = (size.w - sw) / 2
  const sy = (size.h - sh) / 2

  // A warp that turns or shrinks a ring reads pixels from further out than the
  // ring it fills, and at the frame's edge "further out" is past the picture.
  // Those two get a scratch sheet larger than the target — the extra margin is
  // real picture to read, and cropping back to w x h at the end simply frames a
  // little tighter.
  const margin = effect.warp === 'whirlpool' || effect.warp === 'pinhead' ? 1.2 : 1
  const warped = effect.warp !== undefined
  const bw = Math.round(w * margin)
  const bh = Math.round(h * margin)
  const base = warped ? scratchFor(bw, bh) : null
  const baseCtx = base ? base.getContext('2d') : ctx
  if (!baseCtx) return false

  if (base) baseCtx.clearRect(0, 0, bw, bh)
  baseCtx.save()
  baseCtx.filter = effect.filter
  baseCtx.translate(base ? bw : w, 0)
  baseCtx.scale(-1, 1) // mirror, selfie-style
  baseCtx.drawImage(source, sx, sy, sw, sh, 0, 0, base ? bw : w, base ? bh : h)
  baseCtx.restore()

  if (base && effect.warp) {
    ctx.clearRect(0, 0, w, h)
    applyWarp(ctx, base, w, h, (bw - w) / 2, (bh - h) / 2, effect.warp)
  }
  return true
}

/** Paint the scratch sheet into the target through `warp`. `ox`/`oy` are the
 *  margin the sheet carries on each side, so the two centres line up. */
function applyWarp(
  ctx: CanvasRenderingContext2D,
  base: HTMLCanvasElement,
  w: number,
  h: number,
  ox: number,
  oy: number,
  warp: Warp,
) {
  switch (warp) {
    case 'symmetry':
      // the left half of the frame, and its reflection
      ctx.drawImage(base, ox, oy, w / 2, h, 0, 0, w / 2, h)
      ctx.save()
      ctx.translate(w, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(base, ox, oy, w / 2, h, 0, 0, w / 2, h)
      ctx.restore()
      return

    case 'kaleidoscope': {
      // one quadrant, flipped into the other three
      const halfW = w / 2
      const halfH = h / 2
      ctx.drawImage(base, ox, oy, halfW, halfH, 0, 0, halfW, halfH)
      for (const [fx, fy] of [
        [-1, 1],
        [1, -1],
        [-1, -1],
      ] as const) {
        ctx.save()
        ctx.translate(fx < 0 ? w : 0, fy < 0 ? h : 0)
        ctx.scale(fx, fy)
        ctx.drawImage(base, ox, oy, halfW, halfH, 0, 0, halfW, halfH)
        ctx.restore()
      }
      return
    }

    case 'funhouse': {
      // horizontal bands, the middle ones drawn wider than they were shot
      const bands = steps(h)
      const amplitude = 0.42
      for (let i = 0; i < bands; i++) {
        const y = (i * h) / bands
        const bh = h / bands + 1
        const t = (i + 0.5) / bands
        const stretch = 1 + amplitude * Math.sin(Math.PI * t) ** 2
        const dw = w * stretch
        ctx.drawImage(base, ox, oy + y, w, bh, (w - dw) / 2, y, dw, bh)
      }
      return
    }

    // the radial family: each ring of the result is the whole frame, scaled
    // (or turned) by however much that radius should move
    case 'bugout':
    case 'pinhead':
    case 'whirlpool': {
      const rings = steps(h)
      const cx = w / 2
      const cy = h / 2
      const radius = Math.hypot(cx, cy)
      for (let i = rings; i >= 1; i--) {
        const outer = (radius * i) / rings
        const inner = (radius * (i - 1)) / rings
        const t = (i - 0.5) / rings

        ctx.save()
        ctx.beginPath()
        ctx.arc(cx, cy, outer, 0, Math.PI * 2)
        if (inner > 0) {
          ctx.arc(cx, cy, inner, 0, Math.PI * 2, true)
        }
        ctx.clip()
        ctx.translate(cx, cy)
        if (warp === 'whirlpool') {
          // The middle turns hardest and the turn is over well before the rim:
          // a ring still rotating out there would swing its corners past the
          // edge of the frame and drag the border across them.
          const turn = Math.max(0, 1 - t / 0.72)
          ctx.rotate(2.4 * turn ** 2)
        } else if (warp === 'bugout') {
          // magnify the middle and let it fall back to 1:1 by the rim. Scaling
          // UP only ever crops inward, so this can never run out of frame.
          ctx.scale(1 + 0.85 * (1 - t) ** 1.6, 1 + 0.85 * (1 - t) ** 1.6)
        } else {
          // Pinhead scales DOWN, which asks for pixels further out than the
          // ring it fills — past the rim that means past the edge of a
          // rectangular frame, and the corners come back empty. So the pinch
          // lives entirely inside the middle 60% and the outer rings are 1:1.
          const reach = 0.66
          const inner = Math.min(1, t / reach)
          const shrink = 1 - 0.62 * (1 - inner) ** 1.5
          ctx.scale(shrink, shrink)
        }
        ctx.translate(-cx, -cy)
        ctx.drawImage(base, -ox, -oy)
        ctx.restore()
      }
      return
    }
  }
}
