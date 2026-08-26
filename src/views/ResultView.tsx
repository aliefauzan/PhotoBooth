import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { StripConfig } from '../engine/types'
import { PALETTE, STRIP, stripHeight } from '../engine/geometry'
import { renderStrip } from '../engine/compose'
import { HandoffUnavailable, publishStrip, type Handoff } from '../engine/handoff'
import { rememberStrip } from '../engine/history'
import { shrinkCanvas } from '../engine/thumbs'
import { LAYOUTS } from '../engine/catalog'
import { StripPreview } from '../components/StripPreview'
import { Display, Eyebrow, PaperPanel, PillButton } from '../components/ui'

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

/** Fit the whole strip on screen: a six-plate strip is more than twice the
 *  height of a two-plate one, so width alone is not enough of a budget. */
function fitScale(config: StripConfig): number {
  const natural = stripHeight({
    slots: Math.max(1, config.shots.length),
    columns: config.columns,
    aspect: config.plateAspect,
  })
  // On lg the strip has a column of its own beside the pickup card; below that
  // it has the page. Either way it has to fit the viewport without scrolling —
  // a six-plate strip is more than twice the height of a two-plate one.
  const wide = window.innerWidth >= 1024
  const widthBudget = wide ? Math.min(520, window.innerWidth * 0.4) : window.innerWidth - 48
  // Stacked, the strip shares the screen with the pickup card, so it takes a
  // little under half the viewport rather than all the room it can get.
  const heightBudget = wide ? window.innerHeight - 250 : window.innerHeight * 0.42
  return Math.max(0.14, Math.min(0.5, Math.min(widthBudget / STRIP.width, heightBudget / natural)))
}

export function ResultView({
  config,
  onRetake,
  onEdit,
}: {
  config: StripConfig
  onRetake: () => void
  /** back to the desk with the same roll — relayout, restick, recaption */
  onEdit: () => void
}) {
  const [developing, setDeveloping] = useState(false)
  const [status, setStatus] = useState('')
  /** the phone handoff: PNG in the booth machine's locker, QR of its URL */
  const [handoff, setHandoff] = useState<Handoff | null>(null)
  const [handoffError, setHandoffError] = useState<string | null>(null)
  const [handingOff, setHandingOff] = useState(false)
  // StrictMode mounts effects twice in dev; one strip, one locker slot
  const handoffStarted = useRef(false)
  // retrying the QR must not pin the same strip to the wall twice
  const remembered = useRef(false)
  // half size on desktop, squeezed onto whatever width a phone offers
  const [scale, setScale] = useState(() => fitScale(config))

  const confetti = useMemo(() => buildConfetti(14, 1971), [])
  const naturalHeight = stripHeight({
    slots: Math.max(1, config.shots.length),
    columns: config.columns,
    aspect: config.plateAspect,
  })

  useEffect(() => {
    const fit = () => setScale(fitScale(config))
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [config])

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

  /** Put this strip on the counter for phones: stash the PNG, draw its QR. */
  const makeHandoff = useCallback(async () => {
    setHandingOff(true)
    setHandoffError(null)
    try {
      const canvas = await renderStrip(config)

      // pin a small copy to the counter wall the landing page shows — same
      // canvas, so the wall can never show a strip the booth did not print
      if (!remembered.current) {
        remembered.current = true
        rememberStrip({
          id: `strip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          thumb: shrinkCanvas(canvas, 200),
          caption: config.caption.trim(),
          layoutLabel: LAYOUTS.find((l) => l.id === config.layoutId)?.label ?? 'Custom',
          plates: config.shots.length,
          takenAt: Date.now(),
        })
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((made) => {
          if (made) resolve(made)
          else reject(new Error('strip encoding failed'))
        }, 'image/png')
      })
      setHandoff(await publishStrip(blob))
    } catch (err) {
      setHandoffError(
        err instanceof HandoffUnavailable
          ? `No pickup counter here — ${err.message}. Download the PNG instead.`
          : 'The QR would not develop. Try once more, or download the PNG.',
      )
    } finally {
      setHandingOff(false)
    }
  }, [config])

  // The QR is the main way out of the booth, so it develops on arrival rather
  // than waiting for a tap.
  useEffect(() => {
    if (handoffStarted.current) return
    handoffStarted.current = true
    void makeHandoff()
  }, [makeHandoff])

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
    <main className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col items-center justify-center gap-8 px-6 py-10 text-center lg:gap-7 lg:py-8">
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
        <Display className="text-3xl sm:text-5xl lg:text-[2.75rem]">Developed &amp; sealed</Display>
        <p aria-live="polite" className="min-h-5 font-body text-sm text-umber">
          {status}
        </p>
      </header>

      {/* The strip hangs on the left, the pickup counter stands on the right.
          Below lg they stack, strip first — it is what the walker came for. */}
      <div className="grid w-full items-center justify-items-center gap-10 lg:w-auto lg:grid-cols-[auto_minmax(0,340px)] lg:justify-center lg:gap-14">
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
          {/* the seal lands off the strip's corner, clear of the caption */}
          <img
            src="/assets/seals/wax-seal.png"
            alt=""
            aria-hidden="true"
            width={90}
            height={90}
            className="seal-stamp absolute -bottom-7 -right-9 h-16 w-16 sm:h-[90px] sm:w-[90px]"
          />
        </div>
        <figcaption className="sr-only">Your finished photo strip.</figcaption>
      </figure>

      <div className="flex w-full max-w-sm flex-col gap-5 lg:text-left">
      <PaperPanel className="w-full p-5">
        <Eyebrow>Take it with you</Eyebrow>
        {handoff ? (
          <>
            <img
              src={handoff.qr}
              alt={`QR code for ${handoff.url}`}
              width={208}
              height={208}
              className="mx-auto mt-3 w-44 rounded-sm border border-umber/20 sm:w-52"
            />
            <p className="mt-3 font-body text-sm leading-relaxed text-umber">
              Point your phone camera at this. Your strip opens, ready to save.
            </p>
            <p className="mt-2 break-all font-body text-[11px] tracking-wide text-ring">
              {handoff.url}
            </p>
            {handoff.expiresInMs > 0 && (
              <p className="mt-1 font-body text-[11px] italic text-ring">
                Good for {Math.round(handoff.expiresInMs / 60000)} minutes, on this network only.
              </p>
            )}
          </>
        ) : handoffError ? (
          <>
            <p className="mt-3 font-body text-sm leading-relaxed text-umber">{handoffError}</p>
            <PillButton
              variant="ghost"
              onClick={() => void makeHandoff()}
              disabled={handingOff}
              className="mt-4"
            >
              {handingOff ? 'Trying…' : 'Try the QR again'}
            </PillButton>
          </>
        ) : (
          <>
            {/* the QR's own footprint, held open so the panel does not jump */}
            <div
              aria-hidden="true"
              className="mx-auto mt-3 w-44 rounded-sm border border-dashed border-track bg-paper/60 sm:w-52"
              style={{ aspectRatio: '1 / 1' }}
            />
            <p className="mt-3 font-body text-sm italic text-ring">Developing your QR…</p>
          </>
        )}
      </PaperPanel>

      <div className="flex flex-wrap items-center justify-center gap-3 lg:justify-start">
        <PillButton variant="ghost" onClick={handleDownload} disabled={developing}>
          {developing ? 'Developing…' : 'Download PNG'}
        </PillButton>
        <PillButton variant="primary" onClick={handleShare} disabled={developing}>
          {developing ? 'Developing…' : 'Share'}
        </PillButton>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-6 lg:justify-start">
        <button
          type="button"
          onClick={onEdit}
          className="min-h-11 font-body text-sm text-ring underline decoration-ring/50 underline-offset-4 transition-colors hover:text-umber hover:decoration-umber/60"
        >
          Back to the desk
        </button>
        <button
          type="button"
          onClick={onRetake}
          className="min-h-11 font-body text-sm text-ring underline decoration-ring/50 underline-offset-4 transition-colors hover:text-umber hover:decoration-umber/60"
        >
          Shoot a new roll
        </button>
      </div>
      </div>
      </div>
    </main>
  )
}
