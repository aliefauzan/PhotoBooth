import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cutout } from '../engine/cutout'
import { StripPreview } from '../components/StripPreview'
import type { StripConfig } from '../engine/types'
import { Display, Eyebrow, PillButton } from '../components/ui'

/** The moment the strip comes out.
 *
 *  Between the desk and the download there is one beat where nothing is asked
 *  of the walker: the camera pushes the finished strip out of its slot. It is
 *  the same strip the download will be — `StripPreview`, the real painter — so
 *  this is a reveal, not an illustration.
 *
 *  It moves on by itself; a tap only skips ahead. Under
 *  `prefers-reduced-motion` the strip is simply already out.
 *
 *  Two things make the eject read as an eject rather than as a card sliding out
 *  from behind a photograph:
 *
 *  1. **The strip is clipped to the slot, not to the camera's silhouette.** Its
 *     window starts exactly on the slot line, so the leading edge appears *at
 *     the slot* and the print then lies over the camera's front lip, which is
 *     where a print that has just been pushed out actually is. Hiding the strip
 *     behind the whole camera instead makes it surface below the body, several
 *     centimetres south of the opening it supposedly came from.
 *  2. **Every position here is a pixel, not a percentage.** Centring by
 *     `translateX(-50%)` and animating `transform` at the same time is how the
 *     strip ended up half its own width to the left of the camera: Tailwind's
 *     `-translate-x-1/2` sets the CSS `translate` property, the keyframes set
 *     `transform`, and the two compose. The animation owns `transform` alone,
 *     and centring is arithmetic.
 *  3. **It comes out in steps, one per plate.** A single eased glide is what a
 *     card being pulled looks like; a print being *fed* moves in shoves with a
 *     beat of stillness between them, because a motor is advancing it one frame
 *     at a time. The step count is the strip's own plate count, so a three-plate
 *     ticket takes three shoves and an eight-plate roll takes eight — the
 *     animation is built in JS for exactly that reason: CSS keyframes cannot
 *     count the shots. */

/** Where the film slot sits on the camera artwork, as fractions of the art —
 *  and the art is what `cutout` returns, trimmed, so these land where they read.
 *  `y` is the mouth of the dark slot band; `width` is the print, not the slot. */
const SLOT = { y: 0.84, width: 0.36 }

/** The page's own padding and the gaps above the scene and above the button —
 *  the part of the chrome that is fixed. The heading and the button are
 *  *measured*, because a heading that wraps to two lines on a narrow window is
 *  100px the scene no longer has, and guessing it is how the strip ends up
 *  hanging past the bottom of the screen. */
const PAGE_GAPS_PX = 112
const CAMERA_MAX_PX = 460
const CAMERA_MIN_PX = 240

/** One shove and the pause after it. The whole feed is aimed at this many
 *  milliseconds and then clamped per step, so a three-plate ticket does not
 *  finish in an eyeblink and an eight-plate roll does not outstay the beat. */
const FEED_TARGET_MS = 4200
const STEP_MIN_MS = 420
const STEP_MAX_MS = 900
/** how much of a step is the shove; the rest is the print sitting still */
const SHOVE_SHARE = 0.62
/** the print hangs there a moment before the page moves on */
const HOLD_MS = 1400

interface CameraArt {
  src: string
  aspect: number
}

export function DevelopView({ config, onDone }: { config: StripConfig; onDone: () => void }) {
  const [camera, setCamera] = useState<CameraArt | null>(null)
  /** the strip's own width ÷ height, reported by the painter once the art lands */
  const [aspect, setAspect] = useState(0.4)
  const [viewport, setViewport] = useState(() => window.innerHeight)
  const stripRef = useRef<HTMLDivElement | null>(null)
  /** measured height of the heading and the button block */
  const [chrome, setChrome] = useState(250)
  const headerRef = useRef<HTMLElement | null>(null)
  const footerRef = useRef<HTMLDivElement | null>(null)
  const doneRef = useRef(onDone)
  useEffect(() => {
    doneRef.current = onDone
  }, [onDone])

  const still =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  useEffect(() => {
    let live = true
    void cutout('/assets/booth/camera.png')
      .then((art) => {
        if (live) {
          setCamera({ src: art.toDataURL('image/png'), aspect: art.width / art.height })
        }
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  useLayoutEffect(() => {
    const measure = () => {
      setViewport(window.innerHeight)
      setChrome(
        (headerRef.current?.offsetHeight ?? 0) +
          (footerRef.current?.offsetHeight ?? 0) +
          PAGE_GAPS_PX,
      )
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // one shove per plate, plus a last one to clear the strip's own footer
  const steps = Math.min(10, Math.max(3, config.shots.length + 1))
  const stepMs = Math.min(STEP_MAX_MS, Math.max(STEP_MIN_MS, Math.round(FEED_TARGET_MS / steps)))
  const ejectMs = steps * stepMs

  useEffect(() => {
    const wait = still ? 600 : ejectMs + HOLD_MS
    const id = window.setTimeout(() => doneRef.current(), wait)
    return () => window.clearTimeout(id)
  }, [still, ejectMs])

  // The feed itself. Each step is a shove to the next plate's worth of travel
  // and then a pair of keyframes holding that position, which is what makes the
  // pause between shoves — a `steps()` easing would teleport instead of shove.
  useEffect(() => {
    const el = stripRef.current
    if (!el || still) return
    const frames: Keyframe[] = []
    for (let i = 0; i < steps; i += 1) {
      frames.push({
        offset: i / steps,
        transform: `translateY(${-100 + (100 * i) / steps}%)`,
        easing: 'cubic-bezier(0.38, 0.35, 0.4, 1)',
      })
      frames.push({
        offset: (i + SHOVE_SHARE) / steps,
        transform: `translateY(${-100 + (100 * (i + 1)) / steps}%)`,
        easing: 'linear',
      })
    }
    frames.push({ offset: 1, transform: 'translateY(0%)' })
    const animation = el.animate(frames, { duration: ejectMs, fill: 'both' })
    return () => animation.cancel()
  }, [steps, ejectMs, still])

  // a stable callback: a fresh one every render would restart the painter's
  // effect, and with it the eject animation, forever
  const handleReady = useCallback((size: { width: number; height: number }) => {
    setAspect(size.width / size.height)
  }, [])

  // The whole scene is sized off the viewport: the camera *plus* the strip it is
  // about to push out have to fit without scrolling, and a three-plate ticket
  // hangs a lot further out of the slot than a stamp does.
  const cameraAspect = camera?.aspect ?? 1.356
  const cameraWidth = Math.max(
    CAMERA_MIN_PX,
    Math.min(
      CAMERA_MAX_PX,
      (viewport - chrome) / (SLOT.y / cameraAspect + SLOT.width / aspect),
    ),
  )
  const cameraHeight = cameraWidth / cameraAspect
  const stripWidth = cameraWidth * SLOT.width
  const stripHeight = stripWidth / aspect
  const slotTop = cameraHeight * SLOT.y
  const sceneHeight = Math.max(cameraHeight, slotTop + stripHeight)

  return (
    <main
      onClick={onDone}
      className="relative flex min-h-dvh cursor-pointer flex-col items-center overflow-hidden px-4 py-8"
    >
      <header ref={headerRef} className="text-center">
        <Eyebrow>Your memory is ready</Eyebrow>
        <Display className="mt-2 text-3xl uppercase sm:text-5xl">Your photo is coming out!</Display>
        <p className="mt-3 font-body text-sm text-umber sm:text-base">
          Take a piece of your journey home.
        </p>
      </header>

      <div className="relative mt-6 flex w-full flex-1 justify-center">
        {/* the box is exactly the camera art plus the room the strip needs below
            it, so the slot's fraction lands on the slot */}
        <div
          className="relative self-start"
          style={{ width: cameraWidth, height: sceneHeight }}
        >
          {camera ? (
            <img
              src={camera.src}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="absolute left-0 top-0 block w-full select-none drop-shadow-[0_28px_40px_rgba(88,69,62,0.35)]"
            />
          ) : (
            <div aria-hidden="true" className="absolute left-0 top-0 w-full" style={{ height: cameraHeight }} />
          )}

          {/* the slot itself: a window that begins on the slot line, so the
              print can only ever appear out of the opening */}
          <div
            className="absolute overflow-hidden"
            style={{
              top: slotTop,
              left: (cameraWidth - stripWidth) / 2,
              width: stripWidth,
              height: stripHeight,
              zIndex: 10,
            }}
          >
            <div
              ref={stripRef}
              className="h-full w-full"
              style={{
                // parked inside the camera until the feed takes over, so there
                // is never a frame with the print already out
                transform: still ? undefined : 'translateY(-100%)',
                filter: 'drop-shadow(0 18px 26px rgba(88,69,62,0.35))',
              }}
            >
              <StripPreview config={config} onReady={handleReady} />
            </div>
          </div>
        </div>
      </div>

      <div ref={footerRef} className="relative z-20 mt-6 flex flex-col items-center">
        <PillButton onClick={onDone}>Take it</PillButton>
        <p className="mt-3 font-body text-[11px] uppercase tracking-[0.18em] text-ring">
          Or wait a moment
        </p>
      </div>
    </main>
  )
}
