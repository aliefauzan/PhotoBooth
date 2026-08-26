import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { EFFECTS, drawEffect, type EffectId } from '../engine/effects'
import { Eyebrow, PillButton } from './ui'

/** The effects drawer: every effect the booth has, each one running on the
 *  walker's own face rather than on a swatch. One animation loop paints all
 *  twelve thumbnails from the same live video — a tile is a small canvas, and
 *  `drawEffect` is the same painter the lens and the shutter use, so a tile can
 *  never promise something the plate will not keep.
 *
 *  Thumbnails are deliberately small and deliberately slow: a dozen ringed
 *  warps at full rate would cost more than the lens itself. */

const TILE_W = 168
const TILE_FPS = 10

export function EffectsPanel({
  videoRef,
  selected,
  plateAspect,
  onSelect,
  onClose,
}: {
  videoRef: RefObject<HTMLVideoElement | null>
  selected: EffectId
  /** the tile shape follows the plate being shot, so it previews the real crop */
  plateAspect: number
  onSelect: (id: EffectId) => void
  onClose: () => void
}) {
  const tileRefs = useRef<Array<HTMLCanvasElement | null>>([])

  useEffect(() => {
    let frame = 0
    let last = 0
    const tick = (now: number) => {
      frame = window.requestAnimationFrame(tick)
      if (now - last < 1000 / TILE_FPS) return
      last = now
      const video = videoRef.current
      if (!video || !video.videoWidth) return
      EFFECTS.forEach((effect, i) => {
        const canvas = tileRefs.current[i]
        const ctx = canvas?.getContext('2d')
        if (!canvas || !ctx) return
        drawEffect(ctx, video, canvas.width, canvas.height, effect)
      })
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [videoRef])

  const tileH = Math.round(TILE_W / plateAspect)

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-ink/45 p-3 sm:p-6">
      <div className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-sm border border-umber/30 bg-parchment shadow-[0_30px_60px_-30px_rgba(29,29,29,0.8)]">
        <div className="flex items-center justify-between gap-4 border-b border-umber/20 px-4 py-3">
          <div>
            <Eyebrow>Effects</Eyebrow>
            <p className="mt-0.5 font-display text-lg text-ink">Pick your distortion</p>
          </div>
          <PillButton onClick={onClose} className="min-h-11 px-6">
            Done
          </PillButton>
        </div>

        <div
          className="grid grid-cols-2 gap-2.5 overflow-y-auto p-4 sm:grid-cols-3"
          role="radiogroup"
          aria-label="Booth effects"
        >
          {EFFECTS.map((effect, i) => {
            const isActive = effect.id === selected
            return (
              <button
                key={effect.id}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => onSelect(effect.id)}
                className={`group relative overflow-hidden rounded-sm border-2 transition-colors ${
                  isActive ? 'border-seal' : 'border-transparent hover:border-ring'
                }`}
              >
                <canvas
                  ref={(el) => {
                    tileRefs.current[i] = el
                  }}
                  width={TILE_W}
                  height={tileH}
                  className="block h-auto w-full bg-track/40"
                />
                <span
                  className={`absolute inset-x-0 bottom-0 px-2 py-1 font-body text-[11px] font-semibold tracking-wide ${
                    isActive ? 'bg-seal text-paper' : 'bg-paper/85 text-umber'
                  }`}
                >
                  {effect.label}
                </span>
              </button>
            )
          })}
        </div>

        <p className="border-t border-umber/20 px-4 py-2.5 text-center font-body text-[11px] uppercase tracking-[0.16em] text-ring">
          Live on your own face · the effect is baked into the plate
        </p>
      </div>
    </div>
  )
}
