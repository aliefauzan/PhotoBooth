import { useId } from 'react'
import type { ReactNode } from 'react'
import type { FrameStyle } from './types'
import { PALETTE, archPath, perforationPoints, tornEdge } from './geometry'

/** How far each frame's backing extends beyond the photo rect, in strip units.
 *  Mirrored by the canvas painter in compose.ts. */
export const FRAME_MARGIN = 20

interface FrameShapeProps {
  style: FrameStyle
  /** photo rect in local coordinates; frame art may draw outside it */
  x: number
  y: number
  w: number
  h: number
  seed: number
}

/** One SVG <g> painting a frame's backing around (never over) the photo.
 *  The photo itself is drawn by the caller as a clipped <image>. */
export function FrameShape({ style, x, y, w, h, seed }: FrameShapeProps): ReactNode {
  // The stamp's perforation mask needs a document-unique id: the same seed
  // shows up in every preview on the page (strip, layout cards, frame picker),
  // and duplicate ids all resolve to whichever mask rendered first.
  const uid = useId()
  switch (style) {
    case 'stamp': {
      const m = 26 // white mat width
      const fx = x - m
      const fy = y - m
      const fw = w + m * 2
      const fh = h + m * 2
      const holes = perforationPoints(fx, fy, fw, fh, 36)
      return (
        <g>
          <mask id={`perf-${uid}-${seed}`}>
            <rect x={fx} y={fy} width={fw} height={fh} fill="white" />
            {holes.map(([cx, cy], i) => (
              <circle key={i} cx={cx} cy={cy} r={8} fill="black" />
            ))}
          </mask>
          <rect
            x={fx}
            y={fy}
            width={fw}
            height={fh}
            fill="#FFFDF4"
            mask={`url(#perf-${uid}-${seed})`}
          />
        </g>
      )
    }
    case 'torn': {
      const pts = tornEdge(seed, w, h)
      const d =
        pts.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${x + px},${y + py}`).join(' ') + ' Z'
      return (
        <g>
          <path d={d} fill={PALETTE.parchment} />
          <path d={d} fill="none" stroke={PALETTE.track} strokeWidth={2} opacity={0.7} />
        </g>
      )
    }
    case 'medallion': {
      const cx = x + w / 2
      const cy = y + h / 2
      const r = Math.min(w, h) / 2
      return (
        <g>
          <circle cx={cx} cy={cy} r={r + 14} fill={PALETTE.parchment} />
          <circle cx={cx} cy={cy} r={r + 14} fill="none" stroke={PALETTE.gilt} strokeWidth={5} />
          <circle cx={cx} cy={cy} r={r + 22} fill="none" stroke={PALETTE.gilt} strokeWidth={1.5} opacity={0.8} />
          {[0, 90, 180, 270].map((deg) => {
            const rad = ((deg - 45) * Math.PI) / 180
            const dx = Math.cos(rad)
            const dy = Math.sin(rad)
            return (
              <circle
                key={deg}
                cx={cx + dx * (r + 18)}
                cy={cy + dy * (r + 18)}
                r={3}
                fill={PALETTE.expedition}
                opacity={0.85}
              />
            )
          })}
        </g>
      )
    }
    case 'plaque': {
      const p = 18
      return (
        <g>
          <rect x={x - p} y={y - p} width={w + p * 2} height={h + p * 2} rx={10} fill={PALETTE.chestnut} />
          <rect
            x={x - 6}
            y={y - 6}
            width={w + 12}
            height={h + 12}
            fill="#F6EFE0"
          />
          {[
            [x - p + 12, y - p + 12],
            [x + w + p - 12, y - p + 12],
            [x - p + 12, y + h + p - 12],
            [x + w + p - 12, y + h + p - 12],
          ].map(([sx, sy], i) => (
            <circle key={i} cx={sx} cy={sy} r={5} fill={PALETTE.gilt} />
          ))}
        </g>
      )
    }
    case 'arch': {
      const m = 28
      return (
        <g>
          <path
            d={archPath(x - m, y - m, w + m * 2, h + m * 2)}
            fill={PALETTE.parchment}
            stroke={PALETTE.seal}
            strokeWidth={5}
          />
          <path
            d={archPath(x - 10, y - 10, w + 20, h + 20)}
            fill="none"
            stroke={PALETTE.gilt}
            strokeWidth={2}
            opacity={0.9}
          />
        </g>
      )
    }
  }
}

/** The clip region that crops the photo for a given frame style. */
export function frameClip(style: FrameStyle, x: number, y: number, w: number, h: number) {
  if (style === 'medallion') {
    return { kind: 'circle' as const, cx: x + w / 2, cy: y + h / 2, r: Math.min(w, h) / 2 }
  }
  if (style === 'arch') {
    return { kind: 'path' as const, d: archPath(x, y, w, h) }
  }
  if (style === 'stamp') {
    const inset = 8
    return { kind: 'rect' as const, x: x + inset, y: y + inset, w: w - inset * 2, h: h - inset * 2 }
  }
  return { kind: 'rect' as const, x, y, w, h }
}
