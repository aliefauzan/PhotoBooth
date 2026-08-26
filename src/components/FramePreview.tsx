import type { FrameStyle, PlateAspect } from '../engine/types'
import { FrameShape, frameClip } from '../engine/frames'
import { cellWidth, photoHeight } from '../engine/geometry'

/** A frame drawn at plate proportions with the strip's own art, so the picker
 *  shows the shape you get instead of naming it. Frame art overhangs the photo
 *  rect, so the viewBox carries a margin on every side. */
const MARGIN = 34

export function FramePreview({
  style,
  plateAspect,
  columns,
  dataUrl,
}: {
  style: FrameStyle
  plateAspect: PlateAspect
  /** the layout's column count, so the swatch has the cell's real proportions */
  columns: number
  dataUrl?: string | null
}) {
  const w = cellWidth(columns)
  const h = photoHeight(plateAspect, columns)
  const clip = frameClip(style, MARGIN, MARGIN, w, h)
  const clipId = `frame-preview-${style}`

  return (
    <svg
      viewBox={`0 0 ${w + MARGIN * 2} ${h + MARGIN * 2}`}
      className="h-full w-full"
      role="img"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          {clip.kind === 'path' ? (
            <path d={clip.d} />
          ) : clip.kind === 'circle' ? (
            <circle cx={clip.cx} cy={clip.cy} r={clip.r} />
          ) : (
            <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} />
          )}
        </clipPath>
      </defs>

      <FrameShape style={style} x={MARGIN} y={MARGIN} w={w} h={h} seed={2} />

      <g clipPath={`url(#${clipId})`}>
        {dataUrl ? (
          <image
            href={dataUrl}
            x={MARGIN}
            y={MARGIN}
            width={w}
            height={h}
            preserveAspectRatio="xMidYMid slice"
          />
        ) : (
          <rect x={MARGIN} y={MARGIN} width={w} height={h} fill="#D9D0BF" />
        )}
      </g>
    </svg>
  )
}
