import { useCallback, useEffect, useRef, useState } from 'react'
import type { FrameStyle } from '../engine/types'
import { FrameShape, frameClip } from '../engine/frames'
import { ROLL_CHOICES, ROLL_DEFAULT } from '../engine/layout'
import { DEFAULT_EFFECT, drawEffect, effectById, type EffectId } from '../engine/effects'
import { EffectsPanel } from '../components/EffectsPanel'
import {
  DEFAULT_PLATE_ASPECT,
  PLATE_ASPECT_ORDER,
  STRIP,
  photoHeight,
  photoRect,
  stripHeight,
  type PlateAspect,
} from '../engine/geometry'
import { Display, Eyebrow, PaperPanel, PillButton } from '../components/ui'
import { useCamera } from '../hooks/useCamera'

/** Capture resolution for a plate shape. The camera is asked for exactly the
 *  plate's ratio, so nothing is cropped on the way into the strip and the lens
 *  below is a true preview of the result. */
const CAPTURE_SCALE = 1.5

/** The booth shoots before any layout exists, so the lens wears one neutral
 *  frame. The strip's real frame is chosen in the editor, per layout. */
const LENS_FRAME: FrameStyle = 'stamp'

/** Working width of the lens canvas. The lens is a live rendering of the very
 *  painter the shutter uses, so it costs real work every frame — 480 is wide
 *  enough to read a distortion honestly and small enough to stay at 60fps. */
const LENS_WIDTH = 480

function captureSize(aspect: PlateAspect) {
  return {
    capW: Math.round(STRIP.photoWidth * CAPTURE_SCALE),
    capH: Math.round(photoHeight(aspect, 1) * CAPTURE_SCALE),
  }
}

export function BoothView({ onCaptured, onCancel }: {
  /** the whole roll, in the order it was shot, plus the plate shape it was shot at */
  onCaptured: (dataUrls: string[], plateAspect: PlateAspect) => void
  onCancel: () => void
}) {
  const { videoRef, status, start, stop, capture } = useCamera()
  const [aspect, setAspect] = useState<PlateAspect>(DEFAULT_PLATE_ASPECT)
  /** how many plates this session shoots — the walker's call, 4 to 8 */
  const [total, setTotal] = useState(ROLL_DEFAULT)
  const [effectId, setEffectId] = useState<EffectId>(DEFAULT_EFFECT)
  const [effectsOpen, setEffectsOpen] = useState(false)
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
  const lensRef = useRef<HTMLCanvasElement | null>(null)
  /** the loop reads the effect through a ref so picking one never restarts it */
  const effectRef = useRef(effectById(DEFAULT_EFFECT))

  const live = status === 'live'
  // the lens is always one full-width plate, whatever grid the strip ends up in
  const lensGrid = { slots: 1, columns: 1, aspect }
  const plate = photoRect(0, lensGrid)
  const cellH = stripHeight(lensGrid) - STRIP.captionHeight

  const previewIndex = Math.min(selected ?? activeIndex, total - 1)
  const clip = frameClip(LENS_FRAME, plate.x, plate.y, plate.w, plate.h)

  useEffect(() => {
    void start()
  }, [start])

  useEffect(() => {
    effectRef.current = effectById(effectId)
  }, [effectId])

  // The lens is not a <video> with a filter on it: it is the booth's painter,
  // running live. Whatever it shows, the shutter keeps — see engine/effects.ts.
  useEffect(() => {
    let frame = window.requestAnimationFrame(function tick() {
      frame = window.requestAnimationFrame(tick)
      const canvas = lensRef.current
      const video = videoRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !video || !ctx) return
      drawEffect(ctx, video, canvas.width, canvas.height, effectRef.current)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [videoRef])

  useEffect(() => () => {
    timersRef.current.forEach((id) => window.clearTimeout(id))
    timersRef.current = []
  }, [])

  const schedule = useCallback((fn: () => void, ms: number) => {
    timersRef.current.push(window.setTimeout(fn, ms))
  }, [])

  /** one countdown, then one capture aimed at plate `index` */
  const captureInto = useCallback(
    (index: number, aspectValue: PlateAspect, onDone: (url: string | null) => void) => {
      setActiveIndex(index)
      setCountdown(3)
      schedule(() => {
        setCountdown(2)
        schedule(() => {
          setCountdown(1)
          schedule(() => {
            setCountdown(null)
            const d = captureSize(aspectValue)
            onDone(
              capture(d.capW, d.capH, (ctx, video, w, h) =>
                drawEffect(ctx, video, w, h, effectRef.current),
              ),
            )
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
    onCaptured(shots, aspect)
  }

  const exit = () => {
    stop()
    onCancel()
  }

  /** the plate rack, vertical beside the lens on lg, a filmstrip row on mobile.
   *  Slots carry the session's plate shape, so the rack reshapes with it. */
  const slotStyle = { aspectRatio: `${plate.w} / ${plate.h}` }

  const rackSlots = (vertical: boolean) => (
    <div
      className={
        vertical
          ? 'flex flex-col items-center gap-3 lg:h-[58vh] lg:max-h-[62vh] xl:h-[62vh] 2xl:h-[64vh]'
          : 'flex max-w-full gap-3 overflow-x-auto px-1 py-1'
      }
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
            className="plate-land h-full w-full select-none object-cover"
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
        // a slight alternating tilt, so the rack reads as loose plates on a table
        // rather than a list of UI boxes
        const sizeCls = vertical
          ? 'h-full min-h-0 w-auto flex-1'
          : 'w-28 shrink-0 sm:w-32'
        const slotCls = `relative ${sizeCls} overflow-hidden rounded-sm border-2 ${
          i % 2 === 0 ? '-rotate-1' : 'rotate-1'
        }`
        if (!review || !url) {
          return (
            <div
              key={i}
              style={slotStyle}
              className={`${slotCls} ${url ? 'border-umber/25 bg-paper shadow-[0_18px_40px_-22px_rgba(88,69,62,0.55)]' : 'border-dashed border-ring/60 bg-parchment/50'}`}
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
            style={slotStyle}
            aria-pressed={isSelected}
            aria-label={isSelected ? `Plate ${i + 1} picked for retake` : `Pick plate ${i + 1} to retake`}
            className={`${slotCls} cursor-pointer bg-paper transition-transform ${
              isSelected
                ? 'border-expedition ring-2 ring-expedition ring-offset-2 ring-offset-paper'
                : 'border-umber/25 hover:scale-[1.04]'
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
    <div className="booth-room relative flex min-h-dvh flex-col overflow-hidden">
      {/* Same lockup and the same loose sticker the landing page sets out, so
          walking into the booth feels like staying on the same table. */}
      <div className="pointer-events-none absolute bottom-6 left-6 hidden select-none items-center gap-2.5 lg:flex">
        <img src="/assets/seals/wax-seal.png" alt="" aria-hidden draggable={false} className="w-7" />
        <span className="font-display text-base tracking-tight text-umber">Paper Booth</span>
      </div>
      <img
        src="/assets/stickers/sticker-3-27.png"
        alt=""
        aria-hidden
        draggable={false}
        loading="lazy"
        className="pointer-events-none absolute bottom-8 right-8 hidden w-16 rotate-12 select-none drop-shadow-[0_12px_18px_rgba(88,69,62,0.35)] lg:block 2xl:w-20"
      />

      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-start justify-between px-4 pt-5 xl:max-w-7xl">
        <button
          type="button"
          onClick={exit}
          aria-label="Leave the booth"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-ring bg-parchment font-body text-xl leading-none text-umber transition-colors hover:border-umber hover:text-ink"
        >
          ×
        </button>

        <div className="flex flex-col items-center gap-2">
          <span className="rounded-sm border border-umber/25 bg-parchment px-4 py-1.5">
            <Eyebrow>Booth Session</Eyebrow>
          </span>
          <div className="flex items-center gap-2" role="img" aria-label={`${taken} of ${total} poses taken`}>
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className={`h-2.5 w-2.5 rounded-full ${i < taken ? 'bg-seal' : 'border border-track'}`}
              />
            ))}
          </div>
        </div>

        <span aria-hidden="true" className="h-11 w-11" />
      </header>

      {effectsOpen && (
        <EffectsPanel
          videoRef={videoRef}
          selected={effectId}
          plateAspect={plate.w / plate.h}
          onSelect={setEffectId}
          onClose={() => setEffectsOpen(false)}
        />
      )}

      <main className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-5 px-4 py-5 xl:max-w-7xl">
        <div className="flex w-full items-center justify-center gap-6">
          {/* balances the rack column so the lens stays dead-centre */}
          <div aria-hidden="true" className="hidden w-56 shrink-0 lg:block 2xl:w-64" />

          {/* camera column: window + Photo-Booth toolbar bar + status */}
          <div className="flex w-full max-w-2xl flex-col items-center lg:max-w-none">
            {/* The lens is sized by height everywhere, so the plate rack stays
                on screen under it on a phone instead of below the fold. */}
            <div className="overflow-hidden rounded-sm border border-umber/25 bg-parchment shadow-[0_18px_40px_-22px_rgba(88,69,62,0.55)]">
              <div
                className="relative mx-auto h-[42vh] w-auto max-w-[92vw] sm:h-[48vh] lg:h-[58vh] lg:max-h-[62vh] xl:h-[62vh] 2xl:h-[64vh]"
                style={{ aspectRatio: `${STRIP.width} / ${cellH}` }}
              >
                {/* One strip cell, rendered with the same geometry and frame
                    art the editor uses, with the live camera standing in for
                    the photo. What you see here is the plate you get. */}
                <svg
                  className="absolute inset-0 h-full w-full"
                  viewBox={`0 0 ${STRIP.width} ${cellH}`}
                  aria-hidden="true"
                >
                  <rect x={0} y={0} width={STRIP.width} height={cellH} fill="#F4EADD" />
                  <defs>
                    <clipPath id="lens-window">
                      {clip.kind === 'path' ? (
                        <path d={clip.d} />
                      ) : clip.kind === 'circle' ? (
                        <circle cx={clip.cx} cy={clip.cy} r={clip.r} />
                      ) : (
                        <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} />
                      )}
                    </clipPath>
                  </defs>
                  <FrameShape
                    style={LENS_FRAME}
                    x={plate.x}
                    y={plate.y}
                    w={plate.w}
                    h={plate.h}
                    seed={previewIndex + 1}
                  />
                  <g clipPath="url(#lens-window)">
                    <foreignObject x={plate.x} y={plate.y} width={plate.w} height={plate.h}>
                      <div className="relative h-full w-full overflow-hidden bg-track/45">
                        {/* the picture the walker sees, painted by the booth */}
                        <canvas
                          ref={lensRef}
                          width={LENS_WIDTH}
                          height={Math.round((LENS_WIDTH * plate.h) / plate.w)}
                          aria-hidden="true"
                          className={`h-full w-full object-cover transition-opacity duration-700 ${live ? 'opacity-100' : 'opacity-0'}`}
                        />
                        {/* the camera itself never shows: it is only the source
                            the painter reads, and it has to stay in the document
                            for the browser to keep decoding frames */}
                        <video
                          ref={videoRef}
                          autoPlay
                          muted
                          playsInline
                          aria-hidden="true"
                          className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0"
                        />
                      </div>
                    </foreignObject>
                  </g>
                </svg>

                {status === 'starting' && (
                  <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-6">
                    <Eyebrow className="text-umber">Warming the lamps…</Eyebrow>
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

              {/* Photo-Booth toolbar. The plate is portrait, so the aspect
                  picker gets its own row rather than crowding the shutter. */}
              <div className="border-t border-umber/40 bg-parchment px-3 py-2.5">
                {/* One settings row: how many plates, and what shape they are.
                    Wraps to two lines on a narrow phone rather than shrinking
                    the targets. */}
                <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-body text-[10px] font-bold uppercase tracking-[0.16em] text-ring">
                      Poses
                    </span>
                    <div
                      className="flex rounded-full border border-ring bg-paper p-0.5"
                      role="group"
                      aria-label="Poses in this roll"
                    >
                      {ROLL_CHOICES.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setTotal(n)}
                          disabled={running || review}
                          aria-pressed={total === n}
                          aria-label={`Shoot ${n} poses`}
                          className={`min-h-8 min-w-8 rounded-full px-2 font-body text-xs font-semibold transition-colors disabled:opacity-50 ${
                            total === n ? 'bg-seal text-paper' : 'text-umber hover:text-ink'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-body text-[10px] font-bold uppercase tracking-[0.16em] text-ring">
                      Effect
                    </span>
                    <button
                      type="button"
                      onClick={() => setEffectsOpen(true)}
                      disabled={running || review}
                      aria-haspopup="dialog"
                      className="min-h-8 rounded-full border border-ring bg-paper px-3 font-body text-xs font-semibold text-umber transition-colors hover:border-umber hover:text-ink disabled:opacity-50"
                    >
                      {effectById(effectId).label}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-body text-[10px] font-bold uppercase tracking-[0.16em] text-ring">
                      Shape
                    </span>
                    <div
                      className="flex rounded-full border border-ring bg-paper p-0.5"
                      role="group"
                      aria-label="Capture aspect"
                    >
                      {PLATE_ASPECT_ORDER.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => setAspect(a)}
                          disabled={running || review}
                          aria-pressed={aspect === a}
                          className={`min-h-8 rounded-full px-2.5 font-body text-xs font-semibold transition-colors disabled:opacity-50 ${
                            aspect === a ? 'bg-seal text-paper' : 'text-umber hover:text-ink'
                          }`}
                        >
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* equal-width flanks keep the shutter on the plate's centre */}
                <div className="flex items-center justify-between gap-3">
                  <span aria-hidden="true" className="w-[76px] shrink-0" />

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
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[3px] p-0.5 transition-transform enabled:hover:scale-105 enabled:active:scale-95 disabled:opacity-60 ${
                      review && selected !== null ? 'border-expedition' : 'border-seal'
                    }`}
                  >
                    <span
                      className={`h-full w-full rounded-full ${
                        running ? 'bg-track' : review && selected !== null ? 'bg-expedition' : 'bg-seal'
                      }`}
                    />
                  </button>

                  <div className="flex w-[76px] shrink-0 justify-end">
                    {review && (
                      <PillButton onClick={finish} disabled={shots.length < total} className="min-h-9 px-4 text-sm">
                        Done
                      </PillButton>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <p className="mt-3 font-body text-xs uppercase tracking-[0.18em] text-ring">
              {running
                ? 'Hold that pose…'
                : review
                  ? 'Tap a plate to retake it, or seal the strip'
                  : `${total} poses — pick your layout after`}
            </p>
          </div>

          {/* the rack beside the lens on lg */}
          <div className="hidden w-56 shrink-0 flex-col items-center gap-1 lg:flex 2xl:w-64">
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
