import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { PointerEvent as ReactPointerEvent } from 'react'
import type { FrameStyle, StickerPlacement, StripConfig } from '../engine/types'
import type { StickerAsset, StripLayout } from '../engine/catalog'
import { FRAMES, STICKERS } from '../engine/catalog'
import { applyLayout, setSlotPhoto } from '../engine/layout'
import { makeThumbnails } from '../engine/thumbs'
import { STRIP, photoRect, stripHeight } from '../engine/geometry'
import type { StripGrid } from '../engine/geometry'
import { StripPreview } from '../components/StripPreview'
import { FramePreview } from '../components/FramePreview'
import { LayoutPicker } from '../components/LayoutPicker'
import { Display, Eyebrow, PaperPanel, PillButton } from '../components/ui'

interface EditorViewProps {
  config: StripConfig
  /** every plate the booth shot, in order; slots point into it by index */
  roll: string[]
  onChange: (c: StripConfig) => void
  onDone: () => void
}

interface Selection {
  shotIndex: number
  stickerId: string
}

interface DragState {
  pointerId: number
  shotIndex: number
  stickerId: string
  /** distance in natural strip units between the pointer and the sticker centre */
  offsetX: number
  offsetY: number
  /** history snapshot is deferred until the drag actually moves something */
  pushedToHistory: boolean
}

type PanelTab = 'layout' | 'photos' | 'stickers' | 'frames'

/** A sticker being dragged out of the palette toward the strip. `active` flips
 *  once the pointer travels past a small threshold — short movements stay taps. */
interface PaletteDrag {
  pointerId: number
  asset: StickerAsset
  originX: number
  originY: number
  x: number
  y: number
  active: boolean
}

const MAX_HISTORY = 20
const SCALE_MIN = 0.08
const SCALE_MAX = 0.6
const FRACTION_FLOOR = -0.05
const FRACTION_CEIL = 1.05

const clampFraction = (v: number): number => Math.min(FRACTION_CEIL, Math.max(FRACTION_FLOOR, v))
const clampRange = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
/** The preview is authored at 840 strip units wide; fit the WHOLE strip inside
 *  the column box — width and height — so every frame stays on screen at once. */
const previewScale = (availableWidth: number, availableHeight: number, naturalHeight: number): number =>
  clampRange(
    Math.min(availableWidth / STRIP.width, availableHeight / naturalHeight),
    SCALE_MIN,
    SCALE_MAX,
  )
const randomTilt = (): number => Math.round(Math.random() * 24 - 12)
const newPlacementId = (): string =>
  `stk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export function EditorView({ config, roll, onChange, onDone }: EditorViewProps) {
  const [tab, setTab] = useState<PanelTab>('layout')
  /** the slot the contact sheet fills when a plate is tapped */
  const [slot, setSlot] = useState(0)
  /** downscaled roll, used by every small rendering — see engine/thumbs.ts */
  const [thumbs, setThumbs] = useState<string[]>([])
  const [selection, setSelection] = useState<Selection | null>(null)
  const [history, setHistory] = useState<StripConfig[]>([])
  const [avail, setAvail] = useState({ w: 0, h: 0 })
  /** viewport, so the stacked layout can cap the strip instead of letting it
   *  push the tools off the bottom of a phone */
  const [viewport, setViewport] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight,
  }))
  const [drag, setDrag] = useState<DragState | null>(null)
  const [paletteDrag, setPaletteDrag] = useState<PaletteDrag | null>(null)
  const [hoverShot, setHoverShot] = useState<number | null>(null)
  // set when a palette drag consumed the gesture, so the button's trailing
  // click doesn't ALSO stamp a sticker onto the active shot
  const suppressClickRef = useRef(false)

  const measureRef = useRef<HTMLDivElement | null>(null)
  const stripHostRef = useRef<HTMLDivElement | null>(null)

  const shotCount = Math.max(1, config.shots.length)
  const plateAspect = config.plateAspect
  // stable identity: the hit-testers and the drag effect close over it
  const grid = useMemo<StripGrid>(
    () => ({ slots: shotCount, columns: config.columns, aspect: plateAspect }),
    [shotCount, config.columns, plateAspect],
  )
  const naturalHeight = stripHeight(grid)
  const columnHeight = avail.h > 0 ? avail.h : 640
  // side by side the strip gets its column; stacked it gets a share of the
  // screen, so the layout shelf and the contact sheet stay reachable
  const heightBudget =
    viewport.w >= 1024 ? columnHeight : Math.min(columnHeight, viewport.h * 0.44)
  const scale = previewScale(avail.w > 0 ? avail.w : 420, heightBudget, naturalHeight)

  useEffect(() => {
    const measure = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // Fit the scaled strip to whatever box the left column really has.
  useEffect(() => {
    const el = measureRef.current
    if (!el) return
    const measure = () => setAvail({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // One downscale pass per roll. Full-size plates stay on the strip and in the
  // export; the contact sheet and the layout cards read these instead.
  useEffect(() => {
    if (roll.length === 0) return
    let live = true
    void makeThumbnails(roll).then((made) => {
      if (live) setThumbs(made)
    })
    return () => {
      live = false
    }
  }, [roll])

  // A drag can end with the pointer off-window; never leave the body locked.
  useEffect(
    () => () => {
      document.body.style.touchAction = ''
    },
    [],
  )

  /** Snapshot the config as it was BEFORE a sticker-affecting change (max 20). */
  const pushHistory = useCallback(() => {
    setHistory((prev) => {
      const next = [...prev, config]
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next
    })
  }, [config])

  const undo = () => {
    if (history.length === 0 || drag) return
    const previous = history[history.length - 1]
    setHistory(history.slice(0, -1))
    setSelection(null)
    onChange(previous)
  }

  const commitShots = (shots: StripConfig['shots']) => {
    onChange({ ...config, shots })
  }

  const selectedSticker = (() => {
    if (!selection) return null
    const shot = config.shots[selection.shotIndex]
    return shot?.stickers.find((s) => s.id === selection.stickerId) ?? null
  })()

  const updateSelectedSticker = (patch: Partial<Pick<StickerPlacement, 'rotation' | 'scale'>>) => {
    if (!selection) return
    commitShots(
      config.shots.map((shot, i) =>
        i !== selection.shotIndex
          ? shot
          : {
              ...shot,
              stickers: shot.stickers.map((s) =>
                s.id === selection.stickerId ? { ...s, ...patch } : s,
              ),
            },
      ),
    )
  }

  /** Tap-to-add lands on the first plate; dragging is how you aim at a
   *  particular one. */
  const addSticker = (asset: StickerAsset) => {
    const target = config.shots[0]
    if (!target) return
    const placement: StickerPlacement = {
      id: newPlacementId(),
      src: asset.src,
      x: 0.5,
      y: 0.4,
      scale: 0.22,
      rotation: randomTilt(),
    }
    pushHistory()
    commitShots(
      config.shots.map((shot, i) =>
        i === 0 ? { ...shot, stickers: [...shot.stickers, placement] } : shot,
      ),
    )
    setSelection({ shotIndex: 0, stickerId: placement.id })
  }

  const peelSelected = () => {
    if (!selection) return
    pushHistory()
    commitShots(
      config.shots.map((shot, i) =>
        i !== selection.shotIndex
          ? shot
          : { ...shot, stickers: shot.stickers.filter((s) => s.id !== selection.stickerId) },
      ),
    )
    setSelection(null)
  }

  /** Map a client-space point onto a photo rect of the strip (or null if the
   *  pointer is over the margins, the gaps or the caption). */
  const hitTestShot = useCallback(
    (clientX: number, clientY: number): number | null => {
      const host = stripHostRef.current
      if (!host) return null
      const rect = host.getBoundingClientRect()
      const k = scale || 1
      const nx = (clientX - rect.left) / k
      const ny = (clientY - rect.top) / k
      // a ribbon can be generous about the margins around a plate; a sheet
      // cannot, or neighbouring cells would both claim the gap between them
      const padX = grid.columns > 1 ? 12 : 48
      const padY = grid.columns > 1 ? 12 : 32
      for (let i = 0; i < grid.slots; i++) {
        const r = photoRect(i, grid)
        if (
          ny >= r.y - padY &&
          ny <= r.y + r.h + padY &&
          nx >= r.x - padX &&
          nx <= r.x + r.w + padX
        ) {
          return i
        }
      }
      return null
    },
    [scale, grid],
  )

  /** Land a palette sticker on whichever frame the pointer was released over. */
  const dropPaletteSticker = (clientX: number, clientY: number, asset: StickerAsset) => {
    const index = hitTestShot(clientX, clientY)
    const host = stripHostRef.current
    if (index === null || !host) return
    const rect = host.getBoundingClientRect()
    const k = scale || 1
    const r = photoRect(index, grid)
    const placement: StickerPlacement = {
      id: newPlacementId(),
      src: asset.src,
      x: clampFraction(((clientX - rect.left) / k - r.x) / r.w),
      y: clampFraction(((clientY - rect.top) / k - r.y) / r.h),
      scale: 0.22,
      rotation: randomTilt(),
    }
    pushHistory()
    commitShots(
      config.shots.map((shot, i) =>
        i === index ? { ...shot, stickers: [...shot.stickers, placement] } : shot,
      ),
    )
    setSelection({ shotIndex: index, stickerId: placement.id })
  }

  const beginPaletteDrag = (e: ReactPointerEvent<HTMLButtonElement>, asset: StickerAsset) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    // a fresh gesture may end as a tap; only a completed drag consumes the click
    suppressClickRef.current = false
    setPaletteDrag({
      pointerId: e.pointerId,
      asset,
      originX: e.clientX,
      originY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
    })
  }

  // Delete/Backspace peels the selected sticker — no mouse hunt for the button
  useEffect(() => {
    if (!selection) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && !drag) {
        e.preventDefault()
        peelSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Palette drag: ghost the sticker under the pointer. Movement past a small
  // threshold turns the gesture into a drag (the button's trailing click is
  // suppressed); otherwise it was a tap and click-add still applies.
  useEffect(() => {
    if (!paletteDrag) return
    // a finger towing a sticker should not scroll the page underneath
    document.body.style.touchAction = 'none'
    const move = (e: PointerEvent) => {
      if (e.pointerId !== paletteDrag.pointerId) return
      const active =
        paletteDrag.active ||
        Math.hypot(e.clientX - paletteDrag.originX, e.clientY - paletteDrag.originY) > 6
      setPaletteDrag({ ...paletteDrag, x: e.clientX, y: e.clientY, active })
      if (active) {
        const index = hitTestShot(e.clientX, e.clientY)
        setHoverShot((prev) => (prev === index ? prev : index))
      }
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== paletteDrag.pointerId) return
      if (paletteDrag.active) {
        suppressClickRef.current = true
        dropPaletteSticker(e.clientX, e.clientY, paletteDrag.asset)
      }
      setPaletteDrag(null)
      setHoverShot(null)
    }
    const cancel = (e: PointerEvent) => {
      if (e.pointerId !== paletteDrag.pointerId) return
      setPaletteDrag(null)
      setHoverShot(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      document.body.style.touchAction = ''
    }
  })

  /** The frame is a property of the strip, not of one plate: picking one
   *  re-frames every photo at once. */
  /** Swap the whole strip to another layout. Plates and stickers that still
   *  have a slot stay exactly where they were — see engine/layout.ts. */
  const pickLayout = (layout: StripLayout) => {
    if (layout.id === config.layoutId) return
    pushHistory()
    setSelection(null)
    const next = applyLayout(config, layout, roll)
    setSlot((s) => Math.min(s, next.shots.length - 1))
    onChange(next)
  }

  /** Put a roll plate in the selected slot, then step to the next slot so a
   *  whole strip can be filled by tapping down the contact sheet. */
  const placePhoto = (rollIndex: number) => {
    pushHistory()
    onChange(setSlotPhoto(config, slot, rollIndex, roll))
    setSlot((s) => (s + 1) % Math.max(1, config.shots.length))
  }

  const emptySlot = () => {
    const target = config.shots[slot]
    if (!target || target.sourceIndex === null) return
    pushHistory()
    onChange({
      ...config,
      shots: config.shots.map((sh, i) =>
        i === slot ? { ...sh, sourceIndex: null, dataUrl: null } : sh,
      ),
    })
  }

  /** small copy of whatever plate a slot shows, for the slot chips */
  const slotThumb = (index: number): string | null => {
    const source = config.shots[index]?.sourceIndex
    if (source === null || source === undefined) return null
    return thumbs[source] ?? roll[source] ?? null
  }

  const plate = photoRect(0, grid)
  const slotRatio = { aspectRatio: `${plate.w} / ${plate.h}` }

  const stripFrame = config.shots[0]?.frameStyle ?? 'stamp'

  const setFrameStyle = (style: FrameStyle) => {
    if (config.shots.every((shot) => shot.frameStyle === style)) return
    pushHistory()
    commitShots(config.shots.map((shot) => ({ ...shot, frameStyle: style })))
  }

  const handleStickerPointerDown = (
    e: ReactPointerEvent<HTMLImageElement>,
    shotIndex: number,
    stickerId: string,
  ) => {
    const host = stripHostRef.current
    const sticker = config.shots[shotIndex]?.stickers.find((s) => s.id === stickerId)
    if (!host || !sticker) return
    // The host div is exactly the strip's on-screen box; client px ÷ scale
    // puts the pointer back into natural strip units.
    const rect = host.getBoundingClientRect()
    const k = scale || 1
    const pointerX = (e.clientX - rect.left) / k
    const pointerY = (e.clientY - rect.top) / k
    const r = photoRect(shotIndex, grid)
    // A finger dragging a sticker should not scroll the page underneath.
    document.body.style.touchAction = 'none'
    setSelection({ shotIndex, stickerId })
    setDrag({
      pointerId: e.pointerId,
      shotIndex,
      stickerId,
      offsetX: pointerX - (r.x + sticker.x * r.w),
      offsetY: pointerY - (r.y + sticker.y * r.h),
      pushedToHistory: false,
    })
  }

  // Listeners live on the window so the drag keeps tracking when the pointer
  // leaves the strip; they re-subscribe per config change and therefore always
  // see the freshest positions without latest-value ref tricks.
  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return
      const host = stripHostRef.current
      if (!host) return
      const sticker = config.shots[drag.shotIndex]?.stickers.find(
        (s) => s.id === drag.stickerId,
      )
      if (!sticker) return
      const rect = host.getBoundingClientRect()
      const k = scale || 1
      const pointerX = (e.clientX - rect.left) / k
      const pointerY = (e.clientY - rect.top) / k
      // a drag may cross frames — the sticker hops into whichever photo the
      // pointer is over (over a gap it stays in the frame it came from)
      const targetIndex = hitTestShot(e.clientX, e.clientY) ?? drag.shotIndex
      const r = photoRect(targetIndex, grid)
      const x = clampFraction((pointerX - drag.offsetX - r.x) / r.w)
      const y = clampFraction((pointerY - drag.offsetY - r.y) / r.h)
      if (x === sticker.x && y === sticker.y && targetIndex === drag.shotIndex) return
      if (!drag.pushedToHistory) {
        pushHistory()
        setDrag({ ...drag, pushedToHistory: true })
      }
      if (targetIndex !== drag.shotIndex) {
        // same grab offset, new home frame
        onChange({
          ...config,
          shots: config.shots.map((sh, i) => {
            if (i === drag.shotIndex) {
              return { ...sh, stickers: sh.stickers.filter((st) => st.id !== drag.stickerId) }
            }
            if (i === targetIndex) {
              return { ...sh, stickers: [...sh.stickers, { ...sticker, x, y }] }
            }
            return sh
          }),
        })
        setDrag({ ...drag, shotIndex: targetIndex, pushedToHistory: true })
        setSelection({ shotIndex: targetIndex, stickerId: drag.stickerId })
        return
      }
      onChange({
        ...config,
        shots: config.shots.map((sh, i) =>
          i !== drag.shotIndex
            ? sh
            : {
                ...sh,
                stickers: sh.stickers.map((st) =>
                  st.id === drag.stickerId ? { ...st, x, y } : st,
                ),
              },
        ),
      })
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return
      setDrag(null)
      document.body.style.touchAction = ''
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [drag, config, onChange, scale, pushHistory, hitTestShot, grid])

  const selectedLabel =
    STICKERS.find((asset) => asset.src === selectedSticker?.src)?.label ?? 'Sticker'

  return (
    <div className="flex min-h-screen flex-col lg:h-dvh lg:min-h-0 lg:overflow-hidden">
      <div className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 lg:flex lg:min-h-0 lg:flex-col lg:px-8 lg:pt-5">
        <header className="mb-4 text-center lg:mb-3">
          <Eyebrow>Finishing touches</Eyebrow>
          <Display className="mt-1 text-2xl sm:text-4xl lg:text-2xl">Lay out your strip</Display>
          <p className="mx-auto mt-1.5 max-w-[42ch] font-body text-xs text-umber sm:text-sm lg:mt-1 lg:text-xs">
            Pick a layout, choose which plates go on it, then stick and caption.
          </p>
        </header>

        <div className="flex flex-col gap-8 lg:min-h-0 lg:flex-1 lg:flex-row lg:items-stretch lg:gap-8">
          <section
            className="w-full lg:flex lg:min-h-0 lg:w-[38%] lg:flex-col xl:w-[36%]"
            aria-label="Strip preview"
          >
            <div ref={measureRef} className="flex w-full flex-1 justify-center lg:min-h-0">
              <div
                ref={stripHostRef}
                className="relative"
                style={{
                  width: Math.round(STRIP.width * scale),
                  height: Math.round(naturalHeight * scale),
                }}
              >
                <div
                  style={{
                    width: STRIP.width,
                    height: naturalHeight,
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <StripPreview
                    config={config}
                    selectedStickerId={selectedSticker?.id ?? null}
                    onStickerPointerDown={handleStickerPointerDown}
                  />
                </div>
                {/* slot targets while the contact sheet is open */}
                {tab === 'photos' &&
                  config.shots.map((shot, i) => {
                    const r = photoRect(i, grid)
                    return (
                      <button
                        key={`slot-target-${shot.id}`}
                        type="button"
                        onClick={() => setSlot(i)}
                        aria-label={`Aim at slot ${i + 1}`}
                        className={`absolute rounded-[2px] transition-colors ${
                          slot === i
                            ? 'border-2 border-gilt bg-gilt/10'
                            : 'border border-dashed border-ring/70 hover:border-umber'
                        }`}
                        style={{
                          left: r.x * scale,
                          top: r.y * scale,
                          width: r.w * scale,
                          height: r.h * scale,
                        }}
                      />
                    )
                  })}

                {/* drop target ring while a palette sticker hovers a frame */}
                {paletteDrag?.active && hoverShot !== null && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute border-2 border-dashed border-gilt"
                    style={{
                      left: photoRect(hoverShot, grid).x * scale,
                      top: photoRect(hoverShot, grid).y * scale,
                      width: photoRect(hoverShot, grid).w * scale,
                      height: photoRect(hoverShot, grid).h * scale,
                    }}
                  />
                )}
              </div>
            </div>
            <p className="mt-2 text-center font-body text-[11px] uppercase tracking-[0.18em] text-ring lg:mt-3 lg:text-xs">
              {tab === 'photos'
                ? `Aiming at slot ${slot + 1}`
                : tab === 'layout'
                  ? 'Pick a layout — your plates follow'
                  : 'Drag a sticker onto any frame'}
            </p>
          </section>

          <PaperPanel className="w-full flex-1 p-5 sm:p-6 lg:min-h-0 lg:overflow-y-auto">
            <div
              className="flex rounded-full border border-ring p-1"
              role="tablist"
              aria-label="Decoration tools"
            >
              {(['layout', 'photos', 'stickers', 'frames'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`min-h-11 flex-1 rounded-full px-2 font-body text-xs font-semibold capitalize transition-colors sm:text-sm ${
                    tab === t ? 'bg-seal text-paper' : 'text-umber hover:text-ink'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {tab === 'layout' ? (
              <LayoutPicker
                config={config}
                thumbs={thumbs}
                rollSize={roll.length}
                onPick={pickLayout}
              />
            ) : tab === 'photos' ? (
              <div className="mt-5">
                <div className="flex items-baseline justify-between">
                  <Eyebrow>
                    Slot {slot + 1} of {shotCount}
                  </Eyebrow>
                  <span className="font-display text-sm italic text-umber">
                    {roll.length} plates shot
                  </span>
                </div>

                {/* the strip's slots, in order — tap one to aim the contact sheet */}
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Strip slots">
                  {config.shots.map((shot, i) => {
                    const src = slotThumb(i)
                    return (
                      <button
                        key={shot.id}
                        type="button"
                        onClick={() => setSlot(i)}
                        aria-pressed={slot === i}
                        aria-label={`Slot ${i + 1}${src ? '' : ', empty'}`}
                        style={slotRatio}
                        className={`relative w-12 overflow-hidden rounded-sm border-2 transition-transform ${
                          slot === i
                            ? 'border-seal ring-2 ring-seal/40'
                            : 'border-ring hover:border-umber'
                        }`}
                      >
                        {src ? (
                          <img src={src} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-paper font-display text-sm italic text-ring">
                            {i + 1}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>

                {/* the contact sheet: every plate the booth shot */}
                <div className="mt-5 grid grid-cols-4 gap-2 sm:grid-cols-6" role="group" aria-label="Booth roll">
                  {roll.map((_, i) => {
                    const placedIn = config.shots.findIndex((sh) => sh.sourceIndex === i)
                    const src = thumbs[i] ?? roll[i]
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => placePhoto(i)}
                        style={slotRatio}
                        aria-label={
                          placedIn >= 0
                            ? `Plate ${i + 1}, in slot ${placedIn + 1} — move it to slot ${slot + 1}`
                            : `Plate ${i + 1} — put it in slot ${slot + 1}`
                        }
                        className={`relative overflow-hidden rounded-sm border-2 transition-transform hover:scale-[1.03] ${
                          placedIn >= 0 ? 'border-seal' : 'border-ring/60 opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img src={src} alt="" className="h-full w-full object-cover" />
                        {placedIn >= 0 && (
                          <span className="absolute bottom-0 right-0 bg-seal px-1.5 py-0.5 font-body text-[10px] font-bold text-paper">
                            {placedIn + 1}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>

                <PillButton
                  variant="ghost"
                  onClick={emptySlot}
                  disabled={config.shots[slot]?.sourceIndex === null}
                  className="mt-4 w-full"
                >
                  Leave slot {slot + 1} empty
                </PillButton>

                <p className="mt-3 font-body text-xs italic text-ring">
                  Tap a slot on the strip (or here), then tap the plate you want in it. Taking a
                  plate that is already on the strip swaps the two.
                </p>
              </div>
            ) : tab === 'stickers' ? (
              <div className="mt-5">
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 lg:grid-cols-7">
                  {STICKERS.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onPointerDown={(e) => beginPaletteDrag(e, asset)}
                      onClick={() => {
                        if (suppressClickRef.current) {
                          suppressClickRef.current = false
                          return
                        }
                        addSticker(asset)
                      }}
                      title={`Drag ${asset.label} onto a frame (or tap)`}
                      aria-label={`Drag ${asset.label} sticker onto a frame, or tap to add it to the current shot`}
                      className="flex min-h-11 cursor-grab items-center justify-center rounded-sm border border-transparent bg-paper p-1.5 transition-colors hover:border-ring active:cursor-grabbing"
                    >
                      <img
                        src={asset.src}
                        alt=""
                        draggable={false}
                        loading="lazy"
                        className="pointer-events-none h-11 w-auto object-contain"
                      />
                    </button>
                  ))}
                </div>

                {selectedSticker ? (
                  <div className="mt-5 space-y-4 rounded-sm border border-umber/30 bg-paper p-4">
                    <div className="flex items-baseline justify-between">
                      <Eyebrow>{selectedLabel}</Eyebrow>
                      <span className="font-display text-sm italic text-umber">in hand</span>
                    </div>
                    <label className="block">
                      <span className="flex items-baseline justify-between font-body text-xs font-semibold uppercase tracking-wide text-umber">
                        Tilt <span>{Math.round(clampRange(selectedSticker.rotation, -45, 45))}&deg;</span>
                      </span>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        step={1}
                        value={clampRange(selectedSticker.rotation, -45, 45)}
                        onPointerDown={pushHistory}
                        onKeyDown={(e) => {
                          if (!e.repeat && e.key.startsWith('Arrow')) pushHistory()
                        }}
                        onChange={(e) => updateSelectedSticker({ rotation: Number(e.target.value) })}
                        className="mt-1 w-full accent-seal"
                        aria-label={`Tilt ${selectedLabel} sticker`}
                      />
                    </label>
                    <label className="block">
                      <span className="flex items-baseline justify-between font-body text-xs font-semibold uppercase tracking-wide text-umber">
                        Size <span>{Math.round(selectedSticker.scale * 100)}%</span>
                      </span>
                      <input
                        type="range"
                        min={0.08}
                        max={0.7}
                        step={0.01}
                        value={clampRange(selectedSticker.scale, 0.08, 0.7)}
                        onPointerDown={pushHistory}
                        onKeyDown={(e) => {
                          if (!e.repeat && e.key.startsWith('Arrow')) pushHistory()
                        }}
                        onChange={(e) => updateSelectedSticker({ scale: Number(e.target.value) })}
                        className="mt-1 w-full accent-seal"
                        aria-label={`Resize ${selectedLabel} sticker`}
                      />
                    </label>
                    <PillButton variant="danger" onClick={peelSelected} className="w-full">
                      Peel off
                    </PillButton>
                  </div>
                ) : (
                  <p className="mt-4 font-body text-xs italic text-ring">
                    Drag a sticker onto any frame, or tap to stamp the current shot. Drag a
                    placed sticker to move it, across frames too. Select it to tilt, resize
                    or peel (⌫).
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-5">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-5">
                  {FRAMES.map((frame) => {
                    const isActive = stripFrame === frame.id
                    return (
                      <button
                        key={frame.id}
                        type="button"
                        onClick={() => setFrameStyle(frame.id)}
                        aria-pressed={isActive}
                        title={frame.label}
                        className={`flex flex-col items-center gap-1.5 rounded-sm border p-1.5 transition-colors ${
                          isActive
                            ? 'border-seal bg-seal/10'
                            : 'border-ring bg-paper hover:border-umber'
                        }`}
                      >
                        <span className="block h-14 w-full">
                          <FramePreview
                            style={frame.id}
                            plateAspect={plateAspect}
                            columns={config.columns}
                            dataUrl={config.shots[0]?.dataUrl}
                          />
                        </span>
                        <span
                          className={`font-body text-[11px] font-semibold leading-tight ${
                            isActive ? 'text-seal' : 'text-umber'
                          }`}
                        >
                          {frame.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="mt-3 font-body text-xs italic text-ring">
                  One frame for the whole strip.
                </p>
              </div>
            )}

            <div className="mt-6 border-t border-umber/20 pt-5">
              <label className="block">
                <Eyebrow>Caption</Eyebrow>
                <input
                  value={config.caption}
                  onChange={(e) => onChange({ ...config, caption: e.target.value })}
                  placeholder="write on the strip…"
                  maxLength={90}
                  className="mt-2 min-h-11 w-full rounded-sm border border-ring bg-paper px-4 py-2.5 font-display text-lg italic text-ink outline-none placeholder:text-ring focus:border-seal"
                />
              </label>
            </div>

            {/* sticky action rail (lg): Undo / Done ride above the scroll */}
            <div className="mt-6 border-t border-umber/20 pt-4 lg:sticky lg:bottom-0 lg:-mx-6 lg:bg-parchment lg:px-6 lg:pb-1">
              <div className="flex items-center justify-between gap-4">
                <PillButton variant="ghost" onClick={undo} disabled={history.length === 0}>
                  {history.length > 0 ? `Undo (${history.length})` : 'Undo'}
                </PillButton>
                <PillButton onClick={onDone}>Done</PillButton>
              </div>
            </div>
          </PaperPanel>
        </div>
      </div>

      {/* mobile/tablet footer — on lg the actions live in the panel's sticky rail */}
      <footer className="mx-auto w-full max-w-7xl px-4 pb-8 pt-6 lg:hidden">
        <div className="flex items-center justify-between gap-4 border-t border-umber/20 pt-4">
          <PillButton variant="ghost" onClick={undo} disabled={history.length === 0}>
            {history.length > 0 ? `Undo (${history.length})` : 'Undo'}
          </PillButton>
          <PillButton onClick={onDone}>Done</PillButton>
        </div>
      </footer>
      {/* the sticker being towed from the palette, ghosting under the pointer */}
      {paletteDrag?.active && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2"
          style={{ left: paletteDrag.x, top: paletteDrag.y }}
        >
          <img
            src={paletteDrag.asset.src}
            alt=""
            draggable={false}
            className="seal-stamp h-24 w-auto select-none rounded-sm border border-ring bg-paper p-1"
          />
        </div>
      )}
    </div>
  )
}
