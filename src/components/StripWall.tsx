import { useEffect, useRef, useState } from 'react'
import type { WallEntry } from '../engine/history'
import { sinceLabel } from '../engine/history'
import { Eyebrow, PaperPanel } from './ui'

/** The counter wall: the strips this booth has printed, shown the way a shop
 *  shows testimonials — the strip itself on the left, whatever the walker wrote
 *  on it as the quote. Entries come out of localStorage (engine/history.ts), so
 *  the wall is this device's own history and nobody else's.
 *
 *  It advances itself, because a wall of one card that never moves reads as a
 *  bug; it stops the moment a pointer or a keyboard focus lands on it, and it
 *  never moves at all under prefers-reduced-motion. */

const ADVANCE_MS = 6000

const NO_CAPTION = 'No notes — just the poses.'

function WallCard({ entry, now }: { entry: WallEntry; now: number }) {
  return (
    <article className="w-[290px] shrink-0 snap-center sm:w-[340px]">
      <PaperPanel className="flex h-full items-center gap-4 p-4">
        <img
          src={entry.thumb}
          alt=""
          draggable={false}
          className="max-h-[168px] w-auto max-w-[78px] shrink-0 select-none object-contain shadow-[0_10px_24px_-18px_rgba(88,69,62,0.7)]"
        />
        <div className="min-w-0 text-left">
          <p
            className={`font-display text-lg italic leading-snug ${
              entry.caption ? 'text-ink' : 'text-ring'
            }`}
          >
            {entry.caption ? `“${entry.caption}”` : NO_CAPTION}
          </p>
          <p className="mt-3 font-body text-[11px] uppercase tracking-[0.16em] text-ring">
            {entry.layoutLabel}
          </p>
          <p className="mt-1 font-body text-xs text-umber">
            {entry.plates} plate{entry.plates > 1 ? 's' : ''} · {sinceLabel(entry.takenAt, now)}
          </p>
        </div>
      </PaperPanel>
    </article>
  )
}

export function StripWall({ entries, onForget }: { entries: WallEntry[]; onForget: () => void }) {
  const [index, setIndex] = useState(0)
  const [held, setHeld] = useState(false)
  const [confirmForget, setConfirmForget] = useState(false)
  // one clock for every "3 days ago" on the wall, ticked once a minute
  const [now, setNow] = useState(() => Date.now())
  const trackRef = useRef<HTMLDivElement | null>(null)

  const count = entries.length
  const still =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (still || held || count < 2) return
    const id = window.setInterval(() => setIndex((i) => (i + 1) % count), ADVANCE_MS)
    return () => window.clearInterval(id)
  }, [still, held, count])

  // the index drives the scroll, so buttons, dots and the timer all agree
  useEffect(() => {
    const track = trackRef.current
    const card = track?.children[index] as HTMLElement | undefined
    if (!track || !card) return
    track.scrollTo({
      left: card.offsetLeft - (track.clientWidth - card.clientWidth) / 2,
      behavior: still ? 'auto' : 'smooth',
    })
  }, [index, still])

  if (count === 0) return null

  const step = (delta: number) => setIndex((i) => (i + delta + count) % count)

  return (
    <section
      aria-labelledby="wall-heading"
      className="w-full"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>From the counter</Eyebrow>
          <h2
            id="wall-heading"
            className="mt-1 font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
          >
            Strips printed here
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Previous strip"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-ring bg-paper font-body text-lg text-umber transition-colors hover:border-umber hover:text-ink"
          >
            ‹
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="Next strip"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-ring bg-paper font-body text-lg text-umber transition-colors hover:border-umber hover:text-ink"
          >
            ›
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        role="group"
        aria-label="Strips printed on this device"
        className="mt-5 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-3"
      >
        {entries.map((entry) => (
          <WallCard key={entry.id} entry={entry} now={now} />
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Choose a strip">
          {entries.map((entry, i) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Strip ${i + 1} of ${count}`}
              onClick={() => setIndex(i)}
              className="flex h-6 w-6 items-center justify-center"
            >
              <span
                className={`block h-2 w-2 rounded-full transition-colors ${
                  i === index ? 'bg-seal' : 'bg-track'
                }`}
              />
            </button>
          ))}
        </div>

        {/* the wall is this browser's own history, so wiping it is one tap and
            one confirmation, not a settings screen */}
        <button
          type="button"
          onClick={() => {
            if (!confirmForget) {
              setConfirmForget(true)
              return
            }
            onForget()
            setConfirmForget(false)
          }}
          onBlur={() => setConfirmForget(false)}
          className="min-h-11 font-body text-xs text-ring underline decoration-ring/50 underline-offset-4 transition-colors hover:text-umber"
        >
          {confirmForget ? 'Tap again to clear the wall' : 'Kept on this device · clear'}
        </button>
      </div>
    </section>
  )
}
