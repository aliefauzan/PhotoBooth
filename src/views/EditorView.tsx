import { useCallback, useEffect, useRef, useState } from 'react'

import type { PointerEvent as ReactPointerEvent } from 'react'
import type { FrameStyle, StickerPlacement, StripConfig } from '../engine/types'
import type { StickerAsset } from '../engine/catalog'
import { FRAMES, STICKERS } from '../engine/catalog'
import { STRIP, photoRect, stripHeight } from '../engine/geometry'
import { StripPreview } from '../components/StripPreview'
import { Display, Eyebrow, PaperPanel, PillButton } from '../components/ui'

interface EditorViewProps {
  config: StripConfig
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

type PanelTab = 'stickers' | 'frames'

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
const SCALE_MIN = 0.12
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

export function EditorView({ config, onChange, onDone }: EditorViewProps) {
  const [activeShot, setActiveShot] = useState(0)
  const [tab, setTab] = useState<PanelTab>('stickers')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [history, setHistory] = useState<StripConfig[]>([])
  const [avail, setAvail] = useState({ w: 0, h: 0 })
  const [drag, setDrag] = useState<DragState | null>(null)
  const [paletteDrag, setPaletteDrag] = useState<PaletteDrag | null>(null)
  const [hoverShot, setHoverShot] = useState<number | null>(null)
  // set when a palette drag consumed the gesture, so the button's trailing
  // click doesn't ALSO stamp a sticker onto the active shot
  const suppressClickRef = useRef(false)

  const measureRef = useRef<HTMLDivElement | null>(null)
  const stripHostRef = useRef<HTMLDivElement | null>(null)

  const shotCount = Math.max(1, config.shots.length)
  const activeIndex = Math.min(activeShot, shotCount - 1)
  const naturalHeight = stripHeight(shotCount)
  const scale = previewScale(avail.w > 0 ? avail.w : 420, avail.h > 0 ? avail.h : 640, naturalHeight)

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

  const chooseShot = (index: number) => {
    setActiveShot(index)
    setSelection(null)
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

  const addSticker = (asset: StickerAsset) => {
    const target = config.shots[activeIndex]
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
        i === activeIndex ? { ...shot, stickers: [...shot.stickers, placement] } : shot,
      ),
    )
    setSelection({ shotIndex: activeIndex, stickerId: placement.id })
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
      for (let i = 0; i < shotCount; i++) {
        const r = photoRect(i)
        if (
          ny >= r.y - 32 &&
          ny <= r.y + r.h + 32 &&
          nx >= r.x - 48 &&
          nx <= r.x + r.w + 48
        ) {
          return i
        }
      }
      return null
    },
    [scale, shotCount],
  )

  /** Land a palette sticker on whichever frame the pointer was released over. */
  const dropPaletteSticker = (clientX: number, clientY: number, asset: StickerAsset) => {
    const index = hitTestShot(clientX, clientY)
    const host = stripHostRef.current
    if (index === null || !host) return
    const rect = host.getBoundingClientRect()
    const k = scale || 1
    const r = photoRect(index)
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
    setActiveShot(index)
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

  const setFrameStyle = (style: FrameStyle) => {
    const target = config.shots[activeIndex]
    if (!target || target.frameStyle === style) return
    pushHistory()
    commitShots(
      config.shots.map((shot, i) => (i === activeIndex ? { ...shot, frameStyle: style } : shot)),
    )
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
    const r = photoRect(shotIndex)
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
      const r = photoRect(targetIndex)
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
  }, [drag, config, onChange, scale, pushHistory, hitTestShot])

  const selectedLabel =
    STICKERS.find((asset) => asset.src === selectedSticker?.src)?.label ?? 'Sticker'

  return (
    <div className="flex min-h-screen flex-col lg:h-dvh lg:min-h-0 lg:overflow-hidden">
      <div className="mx-auto w-full max-w-6xl flex-1 px-4 pt-8 lg:flex lg:min-h-0 lg:flex-col lg:px-8 lg:pt-4">
        <header className="mb-6 text-center lg:mb-3">
          <Eyebrow>Finishing touches</Eyebrow>
          <Display className="mt-1 text-3xl sm:text-4xl lg:text-2xl">Dress up your strip</Display>
          <p className="mt-2 font-body text-sm text-umber lg:mt-1 lg:text-xs">
            Stick, tilt and caption before you seal it.
          </p>
        </header>

        <div className="flex flex-col gap-8 lg:min-h-0 lg:flex-1 lg:flex-row lg:items-stretch lg:gap-8">
          <section
            className="w-full lg:flex lg:min-h-0 lg:w-1/2 lg:flex-col"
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
                {/* drop target ring while a palette sticker hovers a frame */}
                {paletteDrag?.active && hoverShot !== null && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute border-2 border-dashed border-gilt"
                    style={{
                      left: photoRect(hoverShot).x * scale,
                      top: photoRect(hoverShot).y * scale,
                      width: photoRect(hoverShot).w * scale,
                      height: photoRect(hoverShot).h * scale,
                    }}
                  />
                )}
              </div>
            </div>
            <p className="mt-3 text-center font-body text-xs uppercase tracking-[0.18em] text-ring">
              Drag a sticker onto any frame
            </p>
          </section>

          <PaperPanel className="w-full flex-1 p-5 sm:p-6 lg:min-h-0 lg:overflow-y-auto">
            <Eyebrow>Shot</Eyebrow>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Active shot">
              {config.shots.map((shot, i) => (
                <button
                  key={shot.id}
                  type="button"
                  onClick={() => chooseShot(i)}
                  aria-pressed={i === activeIndex}
                  className={`min-h-11 min-w-11 rounded-full border px-3 font-body text-sm font-bold transition-colors ${
                    i === activeIndex
                      ? 'border-seal bg-seal text-paper'
                      : 'border-ring text-umber hover:border-umber hover:text-ink'
                  }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>

            <div
              className="mt-5 flex rounded-full border border-ring p-1"
              role="tablist"
              aria-label="Decoration tools"
            >
              {(['stickers', 'frames'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`min-h-11 flex-1 rounded-full px-4 font-body text-sm font-semibold capitalize transition-colors ${
                    tab === t ? 'bg-seal text-paper' : 'text-umber hover:text-ink'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {tab === 'stickers' ? (
              <div className="mt-5">
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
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
                    placed sticker to move it — across frames too; select it to tilt, resize
                    or peel (⌫).
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-5">
                <div className="grid grid-cols-2 gap-2">
                  {FRAMES.map((frame) => {
                    const isActive = config.shots[activeIndex]?.frameStyle === frame.id
                    return (
                      <button
                        key={frame.id}
                        type="button"
                        onClick={() => setFrameStyle(frame.id)}
                        aria-pressed={isActive}
                        className={`min-h-11 rounded-sm border px-3 py-2 font-body text-sm font-semibold transition-colors ${
                          isActive
                            ? 'border-seal bg-seal text-paper'
                            : 'border-ring bg-paper text-umber hover:border-umber hover:text-ink'
                        }`}
                      >
                        {frame.label}
                      </button>
                    )
                  })}
                </div>
                <p className="mt-3 font-body text-xs italic text-ring">
                  One frame per photo — mix and match down the strip.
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
      <footer className="mx-auto w-full max-w-6xl px-4 pb-8 pt-6 lg:hidden">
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
