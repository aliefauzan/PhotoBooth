import type { FrameStyle, Shot, StripConfig } from '../engine/types'
import { STRIP, stripHeight } from '../engine/geometry'
import { Display, PillButton } from '../components/ui'
import { StripPreview } from '../components/StripPreview'

/** How much the sample strips are shrunk out of their natural 840-unit width.
 *  StripPreview always renders at natural size, so every wrapper below is a
 *  fixed-size box of exactly `natural * SCALE` with the preview scaled inside. */
const SAMPLE_SCALE = 0.28
const SHOTS_PER_STRIP = 2

const WRAPPER_W = Math.round(STRIP.width * SAMPLE_SCALE)
const WRAPPER_H = Math.round(stripHeight(SHOTS_PER_STRIP) * SAMPLE_SCALE)

function sampleStrip(id: string, frameStyle: FrameStyle, caption: string): StripConfig {
  const shots: Shot[] = Array.from({ length: SHOTS_PER_STRIP }, (_, i) => ({
    id: `${id}-shot-${i}`,
    // Remote URL, not a captured data URL — fine for the SVG <image href>.
    dataUrl: `https://picsum.photos/seed/${id}-${i + 1}/960/1200`,
    frameStyle,
    stickers: [],
  }))
  return { shots, caption }
}

interface SampleStripPlacement {
  config: StripConfig
  rotation: number
  left: string
  top: string
  z: number
}

/** Three fanned strips: tilted, slightly overlapping, edges bleeding past the
 *  collage window. The middle one sits highest and on top. */
const SAMPLE_STRIPS: SampleStripPlacement[] = [
  {
    config: sampleStrip('booth1', 'stamp', 'the classics'),
    rotation: -6,
    left: 'calc(50% - 200px)',
    top: '47%',
    z: 10,
  },
  {
    config: sampleStrip('booth2', 'torn', 'no notes'),
    rotation: 3,
    left: '50%',
    top: '43%',
    z: 20,
  },
  {
    config: sampleStrip('booth3', 'medallion', 'highly professional'),
    rotation: -2,
    left: 'calc(50% + 200px)',
    top: '48%',
    z: 10,
  },
]

export function LandingView({ onStart }: { onStart: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col items-center justify-center px-6 py-16 text-center sm:py-20">
      <img
        src="/assets/seals/wax-seal.png"
        alt=""
        aria-hidden
        draggable={false}
        className="seal-stamp w-16 select-none"
      />

      <Display className="mt-4 text-5xl sm:text-6xl">Paper Booth</Display>

      <p className="mt-6 font-display text-2xl leading-snug text-ink sm:text-3xl">
        Strike a pose, lick a stamp.
      </p>
      <p className="mt-3 font-display text-lg italic text-umber sm:text-xl">
        A little paper booth for very serious poses.
      </p>

      {/* Collage window: clips the fanned strips on all four sides so their
          tilt never widens the page. */}
      <div
        role="group"
        aria-label="Sample photo strips from the booth"
        className="relative mt-12 h-[540px] w-full overflow-hidden sm:mt-14 sm:h-[600px]"
      >
        {SAMPLE_STRIPS.map((strip) => (
          <div
            key={strip.config.shots[0]?.id}
            className="absolute bg-paper"
            style={{
              width: WRAPPER_W,
              height: WRAPPER_H,
              left: strip.left,
              top: strip.top,
              zIndex: strip.z,
              transform: `translate(-50%, -50%) rotate(${strip.rotation}deg)`,
            }}
          >
            <div style={{ transform: `scale(${SAMPLE_SCALE})`, transformOrigin: 'top left' }}>
              <StripPreview config={strip.config} />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-12 flex flex-col items-center gap-4 sm:mt-14">
        <PillButton onClick={onStart} className="min-h-14 px-12 text-base">
          Enter the booth
        </PillButton>
        <p className="font-body text-sm tracking-wide text-ring underline decoration-track underline-offset-4">
          No account. No queue. Just paper.
        </p>
      </div>

      <img
        src="/assets/ornaments/story-divider.png"
        alt=""
        aria-hidden
        draggable={false}
        loading="lazy"
        className="mt-14 w-40 select-none sm:mt-16"
      />
    </main>
  )
}
