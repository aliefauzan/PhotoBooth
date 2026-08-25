import { useCallback, useEffect, useRef, useState } from 'react'
import type { FrameStyle } from '../engine/types'
import { frameClip } from '../engine/frames'
import { Display, Eyebrow, PaperPanel, PillButton } from '../components/ui'
import { useCamera } from '../hooks/useCamera'

type LensAspect = '4:3' | '16:9'

const ASPECTS: Record<LensAspect, { css: string; capW: number; capH: number; W: number; H: number }> = {
  '4:3': { css: 'aspect-[4/3]', capW: 960, capH: 720, W: 1200, H: 900 },
  '16:9': { css: 'aspect-[16/9]', capW: 960, capH: 540, W: 1600, H: 900 },
}

const LENS_MARGIN = 44

export function BoothView({ shotCount, frameStyles, onCaptured, onCancel }: {
  shotCount: number
  frameStyles: FrameStyle[]
  onCaptured: (dataUrls: string[]) => void
  onCancel: () => void
}) {
  const { videoRef, status, start, stop, capture } = useCamera()
  const [aspect, setAspect] = useState<LensAspect>('4:3')
  const [countdown, setCountdown] = useState<number | null>(null)
  const [taken, setTaken] = useState(0)
  const [running, setRunning] = useState(false)
  const [flashNonce, setFlashNonce] = useState(0)
  const [shots, setShots] = useState<string[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [review, setReview] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const timersRef = useRef<number[]>([])
  const runningRef = useRef(false)

  const live = status === 'live'
  const total = Math.max(1, shotCount)
  const dims = ASPECTS[aspect]

  const previewIndex = Math.min(selected ?? activeIndex, total - 1)
  const previewStyle = frameStyles[previewIndex] ?? 'stamp'
  const innerW = dims.W - LENS_MARGIN * 2
  const innerH = dims.H - LENS_MARGIN * 2
  const clip = frameClip(previewStyle, LENS_MARGIN, LENS_MARGIN, innerW, innerH)

  useEffect(() => {
    void start()
  }, [start])

  useEffect(() => () => {
    timersRef.current.forEach((id) => window.clearTimeout(id))
    timersRef.current = []
  }, [])

  const schedule = useCallback((fn: () => void, ms: number) => {
    timersRef.current.push(window.setTimeout(fn, ms))
  }, [])

  /** one countdown, then one capture aimed at plate `index` */
  const captureInto = useCallback(
    (index: number, aspectValue: LensAspect, onDone: (url: string | null) => void) => {
      setActiveIndex(index)
      setCountdown(3)
      schedule(() => {
        setCountdown(2)
        schedule(() => {
          setCountdown(1)
          schedule(() => {
            setCountdown(null)
            const d = ASPECTS[aspectValue]
            onDone(capture(d.capW, d.capH))
            setFlashNonce((n) => n + 1)
          }, 1000)
        }, 1000)
      }, 1000)
    },
    [capture, schedule],
  )

  const runSession = useCallback(() => {
    if (runningRef.current || status !== 'live') return
    runningRef.current = true
    setRunning(true)
    setReview(false)
    setSelected(null)
    setTaken(0)
    setShots([])

    const urls: string[] = []
    let missedInARow = 0

    // 3… 2… 1… snap — then a breath before the next plate
    const shoot = () => {
      captureInto(urls.length, aspect, (url) => {
        if (url) {
          urls.push(url)
          missedInARow = 0
          setShots(urls.slice())
        } else {
          missedInARow += 1
        }
        setTaken(urls.length)

        if (urls.length >= total || (missedInARow >= 3 && urls.length > 0)) {
          schedule(() => {
            // hold at the review step — the walker decides when the strip is ready
            runningRef.current = false
            setRunning(false)
            setReview(true)
          }, 1200)
        } else if (missedInARow < 3) {
          schedule(shoot, 1200)
        } else {
          runningRef.current = false
          setRunning(false)
        }
      })
    }
    shoot()
  }, [aspect, captureInto, schedule, status, total])

  /** retake just one plate, in place */
  const retakeSelected = useCallback(() => {
    if (selected === null || runningRef.current || status !== 'live') return
    const index = selected
    const aspectValue = aspect
    runningRef.current = true
    setRunning(true)
    setSelected(null)
    captureInto(index, aspectValue, (url) => {
      if (url) {
        setShots((prev) => prev.map((u, i) => (i === index ? url : u)))
      }
      schedule(() => {
        runningRef.current = false
        setRunning(false)
        setReview(true)
      }, 900)
    })
  }, [aspect, captureInto, schedule, selected, status])

  const finish = () => {
    if (shots.length < total) return
    stop()
    onCaptured(shots)
  }

  const exit = () => {
    stop()
    onCancel()
  }

  /** the plate rack, vertical beside the lens on lg, a filmstrip row on mobile */
  const rackSlots = (vertical: boolean) => (
    <div
      className={vertical ? 'flex flex-col gap-3' : 'flex max-w-full gap-3 overflow-x-auto px-1 py-1'}
      role="group"
      aria-label="Plates taken so far"
    >
      {Array.from({ length: total }, (_, i) => {
        const url = shots[i]
        const isSelected = review && selected === i
        const inner = url ? (
          <img
            key={url}
            src={url}
            alt={`Plate ${i + 1} of ${total}`}
            className={`h-full w-full select-none object-cover ${i % 2 === 0 ? '-rotate-1' : 'rotate-1'} seal-stamp`}
            draggable={false}
          />
        ) : (
          <span
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center font-display text-lg italic text-ring"
          >
            {i + 1}
          </span>
        )
        const slotCls = `relative ${dims.css} w-36 sm:w-44 overflow-hidden rounded-sm border-2`
        if (!review || !url) {
          return (
            <div
              key={i}
              className={`${slotCls} ${url ? 'border-umber/40 bg-paper' : 'border-dashed border-ring/70 bg-parchment/60'}`}
            >
              {inner}
            </div>
          )
        }
        return (
          <button
            key={i}
            type="button"
            onClick={() => setSelected(isSelected ? null : i)}
            aria-pressed={isSelected}
            aria-label={isSelected ? `Plate ${i + 1} picked for retake` : `Pick plate ${i + 1} to retake`}
            className={`${slotCls} cursor-pointer bg-paper transition-transform ${
              isSelected
                ? 'border-gilt ring-2 ring-gilt ring-offset-1 ring-offset-paper'
                : 'border-umber/40 hover:scale-[1.04]'
            }`}
          >
            {inner}
            {isSelected && (
              <span className="absolute inset-x-0 bottom-0 bg-expedition/90 py-0.5 font-body text-[10px] font-bold uppercase tracking-wide text-paper">
                retake
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-start justify-between px-4 pt-5">
        <button
          type="button"
          onClick={exit}
          aria-label="Leave the booth"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-ring bg-parchment font-body text-xl leading-none text-umber transition-colors hover:border-umber hover:text-ink"
        >
          ×
        </button>

        <div className="flex flex-col items-center gap-2">
          <span className="rounded-sm bg-parchment px-4 py-1.5">
            <Eyebrow>Booth Session</Eyebrow>
          </span>
          <div className="flex items-center gap-2" role="img" aria-label={`${taken} of ${total} poses taken`}>
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className={`h-2.5 w-2.5 rounded-full ${i < taken ? 'bg-expedition' : 'border border-track'}`}
              />
            ))}
          </div>
        </div>

        <span aria-hidden="true" className="h-11 w-11" />
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-5 px-4 py-5">
        <div className="flex w-full items-center justify-center gap-6">
          {/* balances the rack column so the lens stays dead-centre */}
          <div aria-hidden="true" className="hidden w-56 shrink-0 lg:block" />

          {/* camera column: window + Photo-Booth toolbar bar + status */}
          <div className="flex w-full max-w-2xl flex-col items-center lg:max-w-none">
            <div className="w-full overflow-hidden rounded-sm border-2 border-ink/50 bg-ink lg:w-auto">
              <div className={`relative w-full bg-ink ${dims.css} lg:h-[58vh] lg:max-h-[62vh] lg:w-auto`}>
                {/* lens: frame art with the live video sitting INSIDE it,
                    clipped to the frame window — same layering as the editor */}
                <svg
                  className="absolute inset-0 h-full w-full"
                  viewBox={`0 0 ${dims.W} ${dims.H}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <clipPath id="lens-window">
                      {clip.kind === 'circle' ? (
                        <circle cx={clip.cx} cy={clip.cy} r={clip.r} />
                      ) : (
                        <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} />
                      )}
                    </clipPath>
                    <mask id="lens-mat">
                      <rect x={0} y={0} width={dims.W} height={dims.H} fill="white" />
                      {clip.kind === 'circle' ? (
                        <circle cx={clip.cx} cy={clip.cy} r={clip.r} fill="black" />
                      ) : (
                        <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} fill="black" />
                      )}
                    </mask>
                  </defs>
                  {/* clean mat: one flat ring around the window, hairline edge */}
                  <rect x={0} y={0} width={dims.W} height={dims.H} fill="#F4EADD" mask="url(#lens-mat)" />
                  {clip.kind === 'circle' ? (
                    <circle cx={clip.cx} cy={clip.cy} r={clip.r} fill="none" stroke="#58453E" strokeOpacity={0.35} strokeWidth={3} />
                  ) : (
                    <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} fill="none" stroke="#58453E" strokeOpacity={0.35} strokeWidth={3} />
                  )}
                  <foreignObject x={LENS_MARGIN} y={LENS_MARGIN} width={innerW} height={innerH} clipPath="url(#lens-window)">
                    <video
                      ref={videoRef}
                      autoPlay
                      muted
                      playsInline
                      aria-hidden="true"
                      className={`h-full w-full object-cover -scale-x-100 transition-opacity duration-700 ${live ? 'opacity-100' : 'opacity-0'}`}
                    />
                  </foreignObject>
                </svg>

                {status === 'starting' && (
                  <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-6">
                    <Eyebrow className="text-paper">Warming the lamps…</Eyebrow>
                  </div>
                )}

                {(status === 'denied' || status === 'unavailable') && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center px-4">
                    <PaperPanel className="max-w-full p-5 text-center">
                      <Eyebrow>{status === 'denied' ? 'Permission needed' : 'Lens missing'}</Eyebrow>
                      <Display className="mt-2 text-2xl">
                        {status === 'denied' ? 'The camera stayed shy' : 'No camera in sight'}
                      </Display>
                      <p className="mt-3 font-body text-sm leading-relaxed text-umber">
                        {status === 'denied'
                          ? 'The booth needs your camera to take your portraits. Grant it in the prompt (or your browser settings), then knock again.'
                          : 'This device is not offering up a camera, so the booth has nothing to photograph with. Try it on another machine.'}
                      </p>
                      <div className="mt-4 flex flex-col items-center gap-2">
                        {status === 'denied' && (
                          <PillButton variant="ghost" onClick={() => void start()}>
                            Try again
                          </PillButton>
                        )}
                        <PillButton variant="ghost" onClick={exit}>
                          Step back out
                        </PillButton>
                      </div>
                    </PaperPanel>
                  </div>
                )}

                {countdown !== null && (
                  <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
                    <div className="flex h-28 w-28 items-center justify-center rounded-full bg-seal/90 sm:h-32 sm:w-32">
                      <span key={countdown} className="font-display text-7xl font-semibold text-paper sm:text-8xl">
                        {countdown}
                      </span>
                    </div>
                  </div>
                )}

                {flashNonce > 0 && (
                  <div key={flashNonce} className="booth-flash pointer-events-none absolute inset-0 z-40 bg-paper" />
                )}
              </div>

              {/* Photo-Booth toolbar: aspect picker · shutter · Done */}
              <div className="flex items-center justify-between gap-3 border-t border-umber/40 bg-parchment px-4 py-2.5">
                <div
                  className="flex rounded-full border border-ring bg-paper p-0.5"
                  role="group"
                  aria-label="Capture aspect"
                >
                  {(['4:3', '16:9'] as const).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setAspect(a)}
                      disabled={running || review}
                      aria-pressed={aspect === a}
                      className={`min-h-9 rounded-full px-3 font-body text-xs font-semibold transition-colors disabled:opacity-50 ${
                        aspect === a ? 'bg-seal text-paper' : 'text-umber hover:text-ink'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={selected !== null && review ? retakeSelected : runSession}
                  disabled={!live || running}
                  aria-label={
                    running
                      ? 'Taking your pictures'
                      : review && selected !== null
                        ? `Retake plate ${selected + 1}`
                        : 'Take the picture'
                  }
                  className={`flex h-12 w-12 items-center justify-center rounded-full border-[3px] p-0.5 transition-transform enabled:hover:scale-105 enabled:active:scale-95 disabled:opacity-60 ${
                    review && selected !== null ? 'border-expedition' : 'border-seal'
                  }`}
                >
                  <span
                    className={`h-full w-full rounded-full ${
                      running ? 'bg-track' : review && selected !== null ? 'bg-expedition' : 'bg-seal group-enabled:hover:bg-chestnut'
                    }`}
                  />
                </button>

                <div className="flex min-w-[92px] justify-end">
                  {review && (
                    <PillButton onClick={finish} disabled={shots.length < total} className="min-h-9 px-5 text-sm">
                      Done
                    </PillButton>
                  )}
                </div>
              </div>
            </div>

            <p className="mt-3 font-body text-xs uppercase tracking-[0.18em] text-umber">
              {running
                ? 'Hold that pose…'
                : review
                  ? 'Tap a plate to retake it, or seal the strip'
                  : `${total - taken} poses ahead`}
            </p>
          </div>

          {/* the rack beside the lens on lg */}
          <div className="hidden w-56 shrink-0 flex-col items-center gap-1 lg:flex">
            {rackSlots(true)}
          </div>
        </div>

        {/* filmstrip row on small screens */}
        <div className="w-full lg:hidden">
          {rackSlots(false)}
        </div>
      </main>
    </div>
  )
}
