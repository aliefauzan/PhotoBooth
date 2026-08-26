import type { Shot, StripConfig } from './types'
import type { StripLayout } from './catalog'
import type { PlateAspect } from './geometry'

/** Arranging the roll.
 *
 *  A booth session shoots a *roll* — 4 to 8 plates, all at one PlateAspect. A
 *  layout then says how many of them the strip shows, in what frame and on what
 *  paper. Nothing here reshoots anything: slots only ever point at roll indices,
 *  so switching layouts or swapping plates is free and reversible. */

const newSlotId = (index: number): string =>
  `slot-${index}-${Math.random().toString(36).slice(2, 8)}`

/** Sensible smallest and largest booth roll. The booth's pose picker and every
 *  layout's slot count live inside this range. */
export const ROLL_MIN = 4
export const ROLL_MAX = 8
export const ROLL_DEFAULT = 4
export const ROLL_CHOICES: number[] = Array.from(
  { length: ROLL_MAX - ROLL_MIN + 1 },
  (_, i) => ROLL_MIN + i,
)

/** Can this layout be filled from a roll of `rollSize` plates? */
export function layoutFits(layout: StripLayout, rollSize: number): boolean {
  return layout.slots <= rollSize
}

/** Rebuild the strip for a layout, keeping every plate assignment, sticker and
 *  slot identity that still has somewhere to live. Slots the previous layout
 *  did not have are filled from the roll in order, skipping plates already
 *  placed — so picking a bigger layout adds plates instead of reshuffling. */
export function applyLayout(
  config: StripConfig,
  layout: StripLayout,
  roll: string[],
): StripConfig {
  const used = new Set<number>()
  const shots: Shot[] = Array.from({ length: layout.slots }, (_, i) => {
    const prev = config.shots[i]
    let source = prev?.sourceIndex ?? null
    if (source === null || source >= roll.length || used.has(source)) source = null
    if (source !== null) used.add(source)
    return {
      id: prev?.id ?? newSlotId(i),
      sourceIndex: source,
      dataUrl: source === null ? null : roll[source],
      frameStyle: layout.frameStyle,
      stickers: prev?.stickers ?? [],
    }
  })

  let cursor = 0
  for (const shot of shots) {
    if (shot.sourceIndex !== null) continue
    while (cursor < roll.length && used.has(cursor)) cursor += 1
    if (cursor >= roll.length) break
    shot.sourceIndex = cursor
    shot.dataUrl = roll[cursor]
    used.add(cursor)
  }

  return { ...config, shots, columns: layout.columns, paper: layout.paper, layoutId: layout.id }
}

/** Put roll plate `rollIndex` in slot `slotIndex`. If another slot already
 *  shows that plate the two swap, so the same photo never appears twice. */
export function setSlotPhoto(
  config: StripConfig,
  slotIndex: number,
  rollIndex: number,
  roll: string[],
): StripConfig {
  const target = config.shots[slotIndex]
  if (!target) return config
  const holder = config.shots.findIndex((s) => s.sourceIndex === rollIndex)
  const displaced = target.sourceIndex

  const shots = config.shots.map((shot, i) => {
    if (i === slotIndex) {
      return { ...shot, sourceIndex: rollIndex, dataUrl: roll[rollIndex] ?? null }
    }
    if (i === holder) {
      return {
        ...shot,
        sourceIndex: displaced,
        dataUrl: displaced === null ? null : (roll[displaced] ?? null),
      }
    }
    return shot
  })
  return { ...config, shots }
}

/** The strip a freshly shot roll lands on: the default layout, filled from the
 *  top of the roll, at the plate shape the booth actually shot. */
export function configFromRoll(
  layout: StripLayout,
  roll: string[],
  plateAspect: PlateAspect,
): StripConfig {
  const base: StripConfig = {
    shots: [],
    caption: '',
    plateAspect,
    columns: layout.columns,
    paper: layout.paper,
    layoutId: layout.id,
  }
  return applyLayout(base, layout, roll)
}
