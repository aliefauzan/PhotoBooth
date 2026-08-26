import type { StripConfig } from '../engine/types'
import type { StripLayout } from '../engine/catalog'
import { LAYOUTS } from '../engine/catalog'
import { applyLayout, layoutFits } from '../engine/layout'
import { STRIP, stripHeight, stripSizeLabel } from '../engine/geometry'
import type { StripGrid } from '../engine/geometry'
import { StripPreview } from '../components/StripPreview'
import { Eyebrow } from '../components/ui'

/** The layout shelf, shown in the editor once the roll is in the can. Every
 *  card is the real strip — same StripPreview the editor and the export agree
 *  on — arranged by `applyLayout`, so the card is a rehearsal of the pick, not
 *  an illustration of it. Cards read the thumbnail roll (engine/thumbs.ts);
 *  nine full-resolution rehearsals would cost more memory than the session. */

const CARD_W = 150
const CARD_BOX_H = 232

const TAG_COPY: Record<NonNullable<StripLayout['tag']>, string> = {
  new: 'New',
  favourite: 'Popular',
}

function Card({
  layout,
  config,
  thumbs,
  selected,
  onPick,
}: {
  layout: StripLayout
  config: StripConfig
  thumbs: string[]
  selected: boolean
  onPick: () => void
}) {
  const fits = layoutFits(layout, thumbs.length)
  const grid: StripGrid = {
    slots: layout.slots,
    columns: layout.columns,
    aspect: config.plateAspect,
  }
  const natural = stripHeight(grid)
  const scale = Math.min(CARD_W / STRIP.width, CARD_BOX_H / natural)
  const preview = applyLayout(config, layout, thumbs)

  return (
    <button
      type="button"
      onClick={onPick}
      disabled={!fits}
      aria-pressed={selected}
      title={fits ? layout.blurb : `Needs ${layout.slots} plates — your roll has ${thumbs.length}`}
      aria-label={`${layout.label}, ${layout.slots} plate strip`}
      className={`relative flex flex-col items-center rounded-sm border p-2 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        selected ? 'border-seal bg-seal/10' : 'border-ring bg-paper enabled:hover:border-umber'
      }`}
    >
      {layout.tag && fits && (
        <span
          className={`absolute -top-2 right-1.5 rounded-full px-2 py-0.5 font-body text-[9px] font-bold uppercase tracking-[0.12em] ${
            layout.tag === 'new' ? 'bg-expedition text-paper' : 'bg-gilt text-ink'
          }`}
        >
          {TAG_COPY[layout.tag]}
        </span>
      )}

      <span
        className="block shrink-0 shadow-[0_10px_24px_-18px_rgba(88,69,62,0.7)]"
        style={{ width: STRIP.width * scale, height: natural * scale }}
      >
        <span
          className="block"
          style={{
            width: STRIP.width,
            height: natural,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          <StripPreview config={preview} />
        </span>
      </span>

      <span
        className={`mt-2 font-body text-[11px] font-semibold leading-tight ${
          selected ? 'text-seal' : 'text-ink'
        }`}
      >
        {layout.label}
      </span>
      <span className="mt-0.5 font-body text-[10px] uppercase tracking-[0.12em] text-ring">
        {layout.slots} plate{layout.slots > 1 ? 's' : ''} · {stripSizeLabel(grid)}
      </span>
    </button>
  )
}

export function LayoutPicker({
  config,
  thumbs,
  rollSize,
  onPick,
}: {
  config: StripConfig
  /** thumbnail roll, in roll order */
  thumbs: string[]
  rollSize: number
  onPick: (layout: StripLayout) => void
}) {
  const tooBig = LAYOUTS.filter((l) => !layoutFits(l, rollSize)).length
  // two shelves: the photobooth ribbon, and the contact sheet
  const shelves: Array<{ title: string; note: string; layouts: StripLayout[] }> = [
    {
      title: 'Ribbons',
      note: 'One plate per row, the way the booth prints it.',
      layouts: LAYOUTS.filter((l) => l.columns === 1),
    },
    {
      title: 'Sheets',
      note: 'The same plates ranked across the page.',
      layouts: LAYOUTS.filter((l) => l.columns > 1),
    },
  ]

  return (
    <div className="mt-5 space-y-6">
      {shelves.map((shelf) => (
        <section key={shelf.title}>
          <div className="flex items-baseline justify-between gap-3">
            <Eyebrow>{shelf.title}</Eyebrow>
            <span className="font-body text-[11px] italic text-ring">{shelf.note}</span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {shelf.layouts.map((layout) => (
              <Card
                key={layout.id}
                layout={layout}
                config={config}
                thumbs={thumbs}
                selected={config.layoutId === layout.id}
                onPick={() => onPick(layout)}
              />
            ))}
          </div>
        </section>
      ))}

      <p className="font-body text-xs italic text-ring">
        {tooBig > 0
          ? `Your roll holds ${rollSize} plates, so ${tooBig} longer layout${tooBig > 1 ? 's are' : ' is'} out of reach this time.`
          : 'Every layout fits your roll. Swap freely — your plates stay put.'}
      </p>
    </div>
  )
}
