import { useEffect, useMemo, useState } from 'react'
import type { StripConfig } from '../engine/types'
import { PALETTE, STRIP, stripHeight } from '../engine/geometry'
import { renderStrip } from '../engine/compose'
import { StripPreview } from '../components/StripPreview'
import { Display, Eyebrow, PillButton } from '../components/ui'

/** The reveal: the finished strip taped to the wall at a careless angle, a wax
 *  seal stamped over its corner, and two ways to take it home. The download
 *  and the share both develop the same canvas — one painter, two handoffs. */

const DOWNLOAD_NAME = 'paper-booth-strip.png'

/** Park–Miller minimal standard. Seeded rather than Math.random so every visit
 *  scatters the same fourteen bits — a re-render never reshuffles the room. */
function seededRandom(seed: number): () => number {
  let state = seed % 2147483647
  if (state <= 0) state += 2147483646
  return () => {
    state = (state * 16807) % 2147483647
    return (state - 1) / 2147483646
  }
}

const CONFETTI_COLORS: string[] = [
  PALETTE.gilt,
  PALETTE.expedition,
  PALETTE.seal,
  PALETTE.chestnut,
  PALETTE.track,
]

interface ConfettiBitSpec {
  leftPercent: number
  delaySeconds: number
  durationSeconds: number
  sizePx: number
  color: string
  round: boolean
}

function buildConfetti(count: number, seed: number): ConfettiBitSpec[] {
  const rand = seededRandom(seed)
  return Array.from({ length: count }, (_, i) => ({
    leftPercent: 3 + rand() * 94,
    // negative delays start the fall already in progress — no synchronized drop
    delaySeconds: -(rand() * 9),
    durationSeconds: 6.5 + rand() * 5,
    sizePx: Math.round(6 + rand() * 6),
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    round: i % 3 === 1,
  }))
}

export function ResultView({ config, onRetake }: { config: StripConfig; onRetake: () => void }) {
  const [developing, setDeveloping] = useState(false)
  const [status, setStatus] = useState('')
  // half size on desktop, squeezed onto whatever width a phone offers
  const [scale, setScale] = useState(() =>
    Math.max(0.24, Math.min(0.5, (window.innerWidth - 48) / STRIP.width)),
  )

  const confetti = useMemo(() => buildConfetti(14, 1971), [])
  const naturalHeight = stripHeight(Math.max(1, config.shots.length), config.plateAspect)

  useEffect(() => {
    const fit = () => {
      const budget = window.innerWidth - 48 // page padding either side
      setScale(Math.max(0.24, Math.min(0.5, budget / STRIP.width)))
    }
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  // Live regions do not announce content present at first paint — the region
  // must exist empty, then change. So this is deliberately set-after-mount,
  // which the linter reads as a cascading render.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    setStatus('Your strip is ready')
  }, [])

  async function develop(): Promise<Blob> {
    const canvas = await renderStrip(config)
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('strip encoding failed'))
      }, 'image/png')
    })
  }

  function handOffDownload(blob: Blob) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = DOWNLOAD_NAME
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  async function handleDownload() {
    if (developing) return
    setDeveloping(true)
    try {
      handOffDownload(await develop())
    } catch {
      setStatus('The darkroom jammed — try developing once more.')
    } finally {
      setDeveloping(false)
    }
  }

  async function handleShare() {
    if (developing) return
    setDeveloping(true)
    try {
      const blob = await develop()
      const file = new File([blob], DOWNLOAD_NAME, { type: 'image/png' })
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Paper Booth',
          text: 'A strip from the Paper Booth — strike a pose, lick a stamp.',
        })
      } else {
        handOffDownload(file)
      }
    } catch (err) {
      // the walker closed the share sheet — nothing to say about that
      if (err instanceof DOMException && err.name === 'AbortError') return
      setStatus('Sharing did not go through here — Download PNG still works.')
    } finally {
      setDeveloping(false)
    }
  }

  return (
    <main className="relative mx-auto flex min-h-dvh w-full max-w-3xl flex-col items-center justify-center gap-8 px-6 py-12 text-center">
      {/* sparse drift of paper-colored squares and dots over the whole reveal */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        {confetti.map((bit, i) => (
          <span
            key={i}
            className={`confetti-bit absolute top-0 ${bit.round ? 'rounded-full' : ''}`}
            style={{
              left: `${bit.leftPercent}%`,
              width: bit.sizePx,
              height: bit.sizePx,
              backgroundColor: bit.color,
              opacity: 0.85,
              animationDuration: `${bit.durationSeconds}s`,
              animationDelay: `${bit.delaySeconds}s`,
            }}
          />
        ))}
      </div>

      <header className="space-y-2">
        <Eyebrow>Fresh from the darkroom</Eyebrow>
        <Display className="text-4xl sm:text-5xl">Developed &amp; sealed</Display>
        <p aria-live="polite" className="min-h-5 font-body text-sm text-umber">
          {status}
        </p>
      </header>

      <figure className="relative m-0">
        {/* StripPreview is natural-size; this wrapper carries the scaled box */}
        <div className="relative -rotate-2">
          <div style={{ width: STRIP.width * scale, height: naturalHeight * scale }}>
            <div
              style={{
                width: STRIP.width,
                height: naturalHeight,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
              }}
            >
              <StripPreview config={config} />
            </div>
          </div>

          {/* tape at both top corners — parchment, askew, holding it to the wall */}
          <div
            aria-hidden="true"
            className="absolute -top-3 left-7 h-7 w-16 rotate-[-38deg] border border-umber/25 bg-parchment/80"
          />
          <div
            aria-hidden="true"
            className="absolute -top-3 right-7 h-7 w-16 rotate-[38deg] border border-umber/25 bg-parchment/80"
          />

          {/* the seal lands last and hardest */}
          <img
            src="/assets/seals/wax-seal.png"
            alt=""
            aria-hidden="true"
            width={90}
            height={90}
            className="seal-stamp absolute -bottom-5 -right-7 h-[90px] w-[90px]"
          />
        </div>
        <figcaption className="sr-only">Your finished photo strip.</figcaption>
      </figure>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <PillButton variant="ghost" onClick={handleDownload} disabled={developing}>
          {developing ? 'Developing…' : 'Download PNG'}
        </PillButton>
        <PillButton variant="primary" onClick={handleShare} disabled={developing}>
          {developing ? 'Developing…' : 'Share'}
        </PillButton>
      </div>

      <button
        type="button"
        onClick={onRetake}
        className="min-h-11 font-body text-sm text-ring underline decoration-ring/50 underline-offset-4 transition-colors hover:text-umber hover:decoration-umber/60"
      >
        Take another strip
      </button>
    </main>
  )
}
