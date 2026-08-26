import { useEffect } from 'react'
import { PROPS, homePlacement, preloadProps, type PropPlacement } from '../engine/props'
import type { TrackerStatus } from '../engine/face'
import { Eyebrow, PillButton } from './ui'

/** The props drawer: a rack of the props themselves, one tile each.
 *
 *  Deliberately *not* a live preview. Six cameras running at once is a lot of
 *  work to answer a question the walker has not asked yet — which of these do I
 *  want? — and a thumbnail of your own face wearing a hat the size of a stamp
 *  tells you less about the hat than a picture of the hat does. Pick one here;
 *  the lens behind the drawer is the preview, and it is already running.
 *
 *  Size is the face's business, not the walker's: `trackedDraw` measures every
 *  prop in head widths, so it fits whoever is in front of the lens without
 *  anybody reaching for a slider. The slider below is the fallback for when no
 *  face can be found at all, and it appears only then. */

export function PropsPanel({
  placement,
  trackerStatus,
  onSelect,
  onResize,
  onClose,
}: {
  placement: PropPlacement | null
  trackerStatus: TrackerStatus
  onSelect: (placement: PropPlacement | null) => void
  onResize: (scale: number) => void
  onClose: () => void
}) {
  // the tiles are the art itself, so pull all five down at once
  useEffect(() => {
    preloadProps()
  }, [])

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-ink/45 p-3 sm:p-6">
      <div className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-sm border border-umber/30 bg-parchment shadow-[0_30px_60px_-30px_rgba(29,29,29,0.8)]">
        <div className="flex items-center justify-between gap-4 border-b border-umber/20 px-4 py-3">
          <div>
            <Eyebrow>Props</Eyebrow>
            <p className="mt-0.5 font-display text-lg text-ink">Wear something</p>
          </div>
          <PillButton onClick={onClose} className="min-h-11 px-6">
            Done
          </PillButton>
        </div>

        <div
          className="grid grid-cols-2 gap-2.5 overflow-y-auto p-4 sm:grid-cols-3"
          role="radiogroup"
          aria-label="Booth props"
        >
          <button
            type="button"
            role="radio"
            aria-checked={placement === null}
            onClick={() => onSelect(null)}
            className={`flex flex-col items-center justify-center gap-1 rounded-sm border-2 bg-paper/60 transition-colors ${
              placement === null ? 'border-seal' : 'border-transparent hover:border-ring'
            }`}
          >
            <span className="flex h-28 items-center font-display text-3xl text-ring sm:h-32">—</span>
            <span className="block w-full px-2 py-1 font-body text-[11px] font-semibold tracking-wide text-umber">
              Nothing on
            </span>
          </button>

          {PROPS.map((prop) => {
            const isActive = placement?.id === prop.id
            return (
              <button
                key={prop.id}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => onSelect(homePlacement(prop.id))}
                className={`group relative overflow-hidden rounded-sm border-2 bg-paper/60 transition-colors ${
                  isActive ? 'border-seal' : 'border-transparent hover:border-ring'
                }`}
              >
                <img
                  src={prop.src}
                  alt=""
                  className="block h-28 w-full object-contain p-3 sm:h-32"
                />
                <span
                  className={`block px-2 py-1 font-body text-[11px] font-semibold tracking-wide ${
                    isActive ? 'bg-seal text-paper' : 'bg-paper/85 text-umber'
                  }`}
                >
                  {prop.label}
                </span>
              </button>
            )
          })}
        </div>

        {placement && trackerStatus !== 'ready' && (
          <label className="block border-t border-umber/20 px-4 py-3">
            <span className="flex items-baseline justify-between font-body text-xs font-semibold uppercase tracking-wide text-umber">
              Size
              <span>{Math.round(placement.scale * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.15}
              max={1.4}
              step={0.01}
              value={placement.scale}
              onChange={(e) => onResize(Number(e.target.value))}
              className="mt-1 w-full accent-seal"
              aria-label="Prop size"
            />
          </label>
        )}

        <p className="border-t border-umber/20 px-4 py-2.5 text-center font-body text-[11px] uppercase tracking-[0.16em] text-ring">
          {trackerStatus === 'ready'
            ? 'Sized to your face · every face in shot wears it'
            : trackerStatus === 'loading'
              ? 'Finding your face…'
              : 'No face tracking here — drag it on the lens instead'}
        </p>
      </div>
    </div>
  )
}
