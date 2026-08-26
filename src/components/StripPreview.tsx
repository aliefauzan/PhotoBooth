import { useId } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { StripConfig } from '../engine/types'
import { EMPTY_SLOT_ALPHA, PAPERS, STRIP, captionY, photoRect, stripHeight } from '../engine/geometry'
import type { StripGrid } from '../engine/geometry'
import { FrameShape, frameClip } from '../engine/frames'

interface StripPreviewProps {
  config: StripConfig
  /** Renders at natural size (840 × H strip units); the parent scales it with CSS.
   *  Stickers are HTML <img>s laid over the SVG so their natural aspect drives
   *  their height — exactly like the canvas painter does. */
  onStickerPointerDown?: (
    e: ReactPointerEvent<HTMLImageElement>,
    shotIndex: number,
    stickerId: string,
  ) => void
  selectedStickerId?: string | null
}

/** The DOM rendering of a photo strip. Shares geometry.ts with compose.ts;
 *  if screen and download ever disagree, one of those two files drifted. */
export function StripPreview({ config, onStickerPointerDown, selectedStickerId }: StripPreviewProps) {
  const n = Math.max(1, config.shots.length)
  const grid: StripGrid = { slots: n, columns: config.columns, aspect: config.plateAspect }
  const H = stripHeight(grid)
  const stock = PAPERS[config.paper]
  // Slot ids survive a layout swap, so several previews on one page (the strip
  // plus every layout card) would otherwise mint the same clipPath id and all
  // resolve to whichever landed in the DOM first — a medallion card cropping
  // itself square. One instance prefix keeps each preview's clips its own.
  const uid = useId()
  const clipId = (shotId: string) => `clip-${uid}-${shotId}`
  return (
    <div className="relative" style={{ width: STRIP.width, height: H }}>
      <svg
        width={STRIP.width}
        height={H}
        viewBox={`0 0 ${STRIP.width} ${H}`}
        className="absolute inset-0"
        role="img"
        aria-label="Photo strip preview"
      >
        <defs>
          {config.shots.map((shot, i) => {
            const r = photoRect(i, grid)
            const clip = frameClip(shot.frameStyle, r.x, r.y, r.w, r.h)
            if (clip.kind === 'path') {
              return (
                <clipPath key={shot.id} id={clipId(shot.id)}>
                  <path d={clip.d} />
                </clipPath>
              )
            }
            return clip.kind === 'circle' ? (
              <clipPath key={shot.id} id={clipId(shot.id)}>
                <circle cx={clip.cx} cy={clip.cy} r={clip.r} />
              </clipPath>
            ) : (
              <clipPath key={shot.id} id={clipId(shot.id)}>
                <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} />
              </clipPath>
            )
          })}
        </defs>

        {/* the strip's own ground, so the paper the layout picked travels with
            the SVG instead of leaking in from whatever div sits behind it —
            compose.ts fills the same colour before its speckle */}
        <rect x={0} y={0} width={STRIP.width} height={H} fill={stock.bg} />

        {config.shots.map((shot, i) => {
          const r = photoRect(i, grid)
          return (
            <g key={shot.id}>
              <FrameShape style={shot.frameStyle} x={r.x} y={r.y} w={r.w} h={r.h} seed={i + 1} />
              <g clipPath={`url(#${clipId(shot.id)})`}>
                {shot.dataUrl ? (
                  <image
                    href={shot.dataUrl}
                    x={r.x}
                    y={r.y}
                    width={r.w}
                    height={r.h}
                    preserveAspectRatio="xMidYMid slice"
                  />
                ) : (
                  /* an empty slot: a wash of the caption ink, so the gap reads
                     as deliberate on ivory and on ink alike. compose.ts paints
                     the same wash at the same alpha. */
                  <rect
                    x={r.x}
                    y={r.y}
                    width={r.w}
                    height={r.h}
                    fill={stock.caption}
                    opacity={EMPTY_SLOT_ALPHA}
                  />
                )}
              </g>
            </g>
          )
        })}

        {config.caption.trim() && (
          <text
            x={STRIP.width / 2}
            y={captionY(grid)}
            textAnchor="middle"
            dominantBaseline="central"
            fontFamily="Fraunces, Georgia, serif"
            fontStyle="italic"
            fontSize={Math.round(STRIP.photoWidth * 0.07)}
            fill={stock.caption}
          >
            {config.caption.trim()}
          </text>
        )}
      </svg>

      {/* sticker layer — plain DOM so each keeps its natural aspect. The layer
          itself never catches the pointer (later shots would wall off earlier
          stickers); only the sticker imgs do. */}
      {config.shots.map((shot, i) => {
        const r = photoRect(i, grid)
        return (
          <div key={`stickers-${shot.id}`} className="pointer-events-none absolute inset-0">
            {shot.stickers.map((s) => {
              const w = s.scale * r.w
              return (
                <img
                  key={s.id}
                  src={s.src}
                  alt=""
                  draggable={false}
                  width={w}
                  className="pointer-events-auto absolute select-none"
                  style={{
                    // x/y are fractions of the owning photo box (types.ts), so
                    // anchor on the photo rect's origin — same math as compose
                    left: r.x + s.x * r.w,
                    top: r.y + s.y * r.h,
                    transformOrigin: 'center',
                    transform: `translate(-50%, -50%) rotate(${s.rotation}deg)`,
                    cursor: onStickerPointerDown ? 'grab' : undefined,
                    boxShadow:
                      selectedStickerId === s.id ? '0 0 0 3px rgba(224,179,65,0.9)' : undefined,
                  }}
                  onPointerDown={
                    onStickerPointerDown ? (e) => onStickerPointerDown(e, i, s.id) : undefined
                  }
                />
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
