import { useState } from 'react'
import type { CSSProperties } from 'react'
import type { Shot, StickerPlacement, StripConfig } from '../engine/types'
import { Display, PillButton } from '../components/ui'
import { StripPreview } from '../components/StripPreview'
import { StripWall } from '../components/StripWall'
import { forgetWall, loadWall } from '../engine/history'

/** The samples on the front door are real strips: the same painter, the same
 *  frame artwork, the same sticker maths the booth uses. Only the photography
 *  is borrowed — grayscale placeholders, so it reads as booth output rather
 *  than stock landscapes. */

function sampleShots(id: string, count: number, stickers: StickerPlacement[][]): Shot[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${id}-shot-${i}`,
    dataUrl: `https://picsum.photos/seed/${id}-${i + 1}/720/900?grayscale`,
    sourceIndex: i,
    stickers: stickers[i] ?? [],
  }))
}

function sticker(name: string, x: number, y: number, scale: number, rotation: number): StickerPlacement {
  return { id: `${name}-${x}-${y}`, src: `/assets/stickers/${name}.png`, x, y, scale, rotation }
}

interface StripPlacement {
  config: StripConfig
  /** aspect of the frame art, so the card is the right shape before it loads */
  aspect: number
  rotation: number
  /** percentage of the collage box, from its left edge */
  left: number
  top: number
  z: number
}

/** Three strips dropped on a table: overlapping, each at its own angle, the
 *  middle one landing on top. Deliberately asymmetric — the fan reads as a
 *  handful of paper, not a three-column card row. */
const SAMPLE_STRIPS: StripPlacement[] = [
  {
    config: {
      shots: sampleShots('booth-gallery', 4, [
        [sticker('sticker-3-09', 0.78, 0.19, 0.3, 12)],
        [],
        [],
        [],
      ]),
      plateAspect: '4:5',
      layoutId: 'gallery',
    },
    aspect: 670 / 1729,
    rotation: -7,
    left: 1,
    top: 4,
    z: 10,
  },
  {
    config: {
      shots: sampleShots('booth-ticket', 3, [[], [sticker('sticker-2-30', 0.22, 0.8, 0.3, -9)], []]),
      plateAspect: '4:5',
      layoutId: 'history-explorer',
    },
    aspect: 585 / 1797,
    rotation: 3,
    left: 36,
    top: 0,
    z: 20,
  },
  {
    config: {
      shots: sampleShots('booth-ovals', 2, [[], [sticker('sticker-1-04', 0.76, 0.74, 0.26, 16)]]),
      plateAspect: '4:5',
      layoutId: 'gold-ovals',
    },
    aspect: 670 / 1729,
    rotation: 6,
    left: 66,
    top: 10,
    z: 15,
  },
]

/** The fan's own height; each card is sized from it and its frame's aspect. */
const FAN_VARS = { '--fan-h': '460px' } as CSSProperties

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
        className="relative mx-auto h-[calc(var(--fan-h)+5rem)] w-full max-w-[620px]"
        style={FAN_VARS}
      >
        {SAMPLE_STRIPS.map((strip, i) => (
          <div
            key={strip.config.layoutId}
            className="strip-drop absolute transition-transform duration-300 hover:-translate-y-1.5"
            style={
              {
                left: `${strip.left}%`,
                top: `${strip.top}%`,
                zIndex: strip.z,
                rotate: `${strip.rotation}deg`,
                animationDelay: `${i * 110}ms`,
                height: 'var(--fan-h)',
                aspectRatio: strip.aspect,
                filter: 'drop-shadow(0 18px 26px rgba(88,69,62,0.35))',
              } as CSSProperties
            }
          >
            <StripPreview config={strip.config} />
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
