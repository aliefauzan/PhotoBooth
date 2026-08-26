import { useState } from 'react'
import type { CSSProperties } from 'react'
import type { FrameStyle, Shot, StickerPlacement, StripConfig } from '../engine/types'
import { STRIP, stripHeight } from '../engine/geometry'
import { Display, PillButton } from '../components/ui'
import { StripPreview } from '../components/StripPreview'
import { StripWall } from '../components/StripWall'
import { forgetWall, loadWall } from '../engine/history'

/** The samples are rendered by the same engine the editor uses, so what the
 *  landing page promises is literally what the booth produces — frames,
 *  torn edges, stickers and all. */
const SHOTS_PER_STRIP = 2


/** Grayscale so the random placeholder photography reads as booth output
 *  instead of stock landscapes. */
function sampleShots(id: string, frameStyle: FrameStyle, stickers: StickerPlacement[][]): Shot[] {
  return Array.from({ length: SHOTS_PER_STRIP }, (_, i) => ({
    id: `${id}-shot-${i}`,
    dataUrl: `https://picsum.photos/seed/${id}-${i + 1}/960/1200?grayscale`,
    sourceIndex: i,
    frameStyle,
    stickers: stickers[i] ?? [],
  }))
}

function sticker(name: string, x: number, y: number, scale: number, rotation: number): StickerPlacement {
  return { id: `${name}-${x}-${y}`, src: `/assets/stickers/${name}.png`, x, y, scale, rotation }
}

interface StripPlacement {
  config: StripConfig
  rotation: number
  /** percentage of the collage box, from its left edge */
  left: number
  top: number
  z: number
}

/** Three strips dropped on a table: overlapping, each at its own angle, the
 *  middle one landing on top. Deliberately asymmetric - the fan reads as a
 *  handful of paper, not a three-column card row. */
const SAMPLE_STRIPS: StripPlacement[] = [
  {
    config: {
      shots: sampleShots('booth-classics', 'stamp', [
        [sticker('sticker-3-09', 0.78, 0.19, 0.3, 12)],
        [],
      ]),
      caption: 'the classics',
      plateAspect: '4:5',
      columns: 1,
      paper: 'ivory',
      layoutId: 'classics',
    },
    rotation: -7,
    left: 2,
    top: 6,
    z: 10,
  },
  {
    config: {
      shots: sampleShots('booth-nonotes', 'torn', [
        [],
        [sticker('sticker-2-30', 0.22, 0.8, 0.34, -9)],
      ]),
      caption: 'no notes',
      plateAspect: '4:5',
      columns: 1,
      paper: 'parchment',
      layoutId: 'field-notes',
    },
    rotation: 3,
    left: 33,
    top: 0,
    z: 20,
  },
  {
    config: {
      shots: sampleShots('booth-serious', 'medallion', [
        [],
        [sticker('sticker-1-04', 0.76, 0.74, 0.28, 16)],
      ]),
      caption: 'highly professional',
      plateAspect: '4:3',
      columns: 1,
      paper: 'seal',
      layoutId: 'brass-plaque',
    },
    rotation: 6,
    left: 62,
    top: 12,
    z: 15,
  },
]

/** Natural strip size handed to CSS, which picks the display scale per
 *  breakpoint. See `.strip-fan` in index.css. Each card carries its own height
 *  (a landscape plate makes for a much shorter strip); the box takes the
 *  tallest so the fan is never clipped. */
const FAN_VARS = {
  '--strip-w': `${STRIP.width}px`,
  '--strip-h': `${Math.max(
    ...SAMPLE_STRIPS.map((s) =>
      stripHeight({ slots: SHOTS_PER_STRIP, columns: 1, aspect: s.config.plateAspect }),
    ),
  )}px`,
} as CSSProperties

export function LandingView({ onStart }: { onStart: () => void }) {
  // the booth's own history, read once on arrival — see engine/history.ts
  const [wall, setWall] = useState(loadWall)

  return (
    <main className="relative mx-auto w-full max-w-[1400px] overflow-x-clip px-6 py-14 lg:px-10 lg:py-16">
    <div className="grid min-h-[calc(100dvh-7rem)] grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-8">
      <div className="max-w-xl lg:pr-6">
        <div className="flex items-center gap-3">
          <img
            src="/assets/seals/wax-seal.png"
            alt=""
            aria-hidden
            draggable={false}
            className="seal-stamp w-11 select-none sm:w-12"
          />
          <span className="font-display text-xl tracking-tight text-umber sm:text-2xl">Paper Booth</span>
        </div>

        <Display className="mt-7 text-[2.75rem] leading-[1.05] sm:text-6xl lg:text-[4.25rem]">
          Strike a pose,
          <br />
          lick a stamp.
        </Display>

        <p className="mt-6 max-w-[36ch] font-body text-base leading-relaxed text-umber sm:text-lg">
          Shoot four to eight poses, then pick the layout they land in. No account, no queue.
        </p>

        <PillButton onClick={onStart} className="mt-9 min-h-14 px-11 text-base">
          Enter the booth
        </PillButton>
      </div>

      {/* The collage box is sized to hold the whole fan, so no strip is ever
          clipped by its own tilt. */}
      <div
        role="group"
        aria-label="Sample photo strips from the booth"
        className="strip-fan relative mx-auto w-full max-w-[620px]"
        style={FAN_VARS}
      >
        {SAMPLE_STRIPS.map((strip, i) => (
          <div
            key={strip.config.shots[0]?.id}
            className="strip-drop strip-fan-card absolute bg-paper shadow-[0_18px_40px_-22px_rgba(88,69,62,0.55)] transition-transform duration-300 hover:-translate-y-1.5"
            style={{
              '--strip-h': `${stripHeight({ slots: SHOTS_PER_STRIP, columns: 1, aspect: strip.config.plateAspect })}px`,
              left: `${strip.left}%`,
              top: `${strip.top}%`,
              zIndex: strip.z,
              rotate: `${strip.rotation}deg`,
              animationDelay: `${i * 110}ms`,
            } as CSSProperties}
          >
            <div>
              <StripPreview config={strip.config} />
            </div>
          </div>
        ))}
      </div>

      {/* One sticker still loose on the table, waiting to be stuck down. */}
      <img
        src="/assets/stickers/sticker-3-27.png"
        alt=""
        aria-hidden
        draggable={false}
        loading="lazy"
        className="strip-drop pointer-events-none absolute bottom-16 left-16 hidden w-20 -rotate-12 select-none drop-shadow-[0_12px_18px_rgba(88,69,62,0.35)] lg:block xl:left-24 xl:w-24"
        style={{ animationDelay: '380ms' }}
      />
    </div>

      {wall.length > 0 && (
        <div className="mt-16 border-t border-umber/20 pt-10 lg:mt-20">
          <StripWall
            entries={wall}
            onForget={() => {
              forgetWall()
              setWall([])
            }}
          />
        </div>
      )}
    </main>
  )
}
