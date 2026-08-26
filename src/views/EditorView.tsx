import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { StickerPlacement, StripConfig } from '../engine/types'
import type { StickerAsset } from '../engine/catalog'
import { STICKERS } from '../engine/catalog'
import {
  FRAME_LAYOUTS,
  frameLayoutById,
  prepareFrame,
  type FrameLayout,
  type PreparedFrame,
} from '../engine/layouts'
import { applyLayout, layoutFits, setSlotPhoto } from '../engine/layout'
import { makeThumbnails } from '../engine/thumbs'
import { StripPreview } from '../components/StripPreview'
import { Display, Eyebrow, PaperPanel, PillButton } from '../components/ui'

/** The desk.
 *
 *  Three columns, left to right: the roll the booth shot, the strip itself, and
 *  the frame it is printed in. Nothing here draws a strip — `StripPreview` runs
 *  the same painter the download does — so this view is only about pointing at
 *  things: which slot is being filled, which photo goes in it, and where a
 *  sticker lands. */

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

/** What the pointer is doing to a sticker. `move` drags it around (and between
 *  slots); `scale` and `rotate` are the two handles on the selected sticker. */
type DragMode = 'move' | 'scale' | 'rotate'

interface DragState {
  pointerId: number
  shotIndex: number
  stickerId: string
  mode: DragMode
  pushedToHistory: boolean
  /** where a handle gesture started. Both handles work off the *change* since
   *  the grab rather than an absolute reading, so the sticker never jumps to
   *  meet the cursor on the first pixel of movement. */
  from?: { distance: number; angle: number; scale: number; rotation: number }
}

type PanelTab = 'layout' | 'stickers'

const MAX_HISTORY = 20
/** how much of a sticker's own width counts as a grab */
const STICKER_HIT = 0.55
/** the size and tilt a sticker is allowed to reach by handle or by slider */
const STICKER_MIN_SCALE = 0.08
const STICKER_MAX_SCALE = 0.8

const clampFraction = (v: number): number => Math.min(1.05, Math.max(-0.05, v))
const clampRange = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const randomTilt = (): number => Math.round(Math.random() * 24 - 12)
/** keep a tilt in (-180, 180]: the rotate handle turns as far as you like, and
 *  a number that only ever grows makes the slider read nonsense */
const wrapAngle = (deg: number): number => {
  const wrapped = ((deg + 180) % 360 + 360) % 360 - 180
  return wrapped === -180 ? 180 : wrapped
}
const newPlacementId = (): string =>
  `stk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** A layout card: the strip as it would look if you picked this frame, drawn
 *  by the same painter as the real thing. Raw artwork thumbnails were useless —
 *  a cream frame on cream paper reads as a blank card. */
function LayoutCard({
  option,
  preview,
  active,
  fits,
  onPick,
}: {
  option: FrameLayout
  preview: StripConfig
  active: boolean
  fits: boolean
  onPick: () => void
}) {
  const [aspect, setAspect] = useState(0.4)

  return (
    <button
      type="button"
      onClick={onPick}
      disabled={!fits}
      aria-pressed={active}
      title={fits ? option.blurb : `Needs ${option.slots} photos`}
      className={`flex flex-col items-center rounded-sm border p-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? 'border-seal bg-seal/10' : 'border-ring bg-paper hover:border-umber'
      }`}
    >
      <span
        className="block h-32 shrink-0 shadow-[0_10px_24px_-18px_rgba(88,69,62,0.7)]"
        style={{ aspectRatio: aspect }}
      >
        <StripPreview
          config={preview}
          onReady={(size) => setAspect(size.width / size.height)}
        />
      </span>
      <span
        className={`mt-2 font-body text-[11px] font-semibold leading-tight ${
          active ? 'text-seal' : 'text-ink'
        }`}
      >
        {option.label}
      </span>
      <span className="font-body text-[10px] uppercase tracking-[0.12em] text-ring">
        {option.slots} photo{option.slots > 1 ? 's' : ''}
      </span>
    </button>
  )
}

export function EditorView({ config, roll, onChange, onDone }: EditorViewProps) {
  const [tab, setTab] = useState<PanelTab>('layout')
  const [slot, setSlot] = useState(0)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [history, setHistory] = useState<StripConfig[]>([])
  const [thumbs, setThumbs] = useState<string[]>([])
  const [frame, setFrame] = useState<PreparedFrame | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)

  const stripRef = useRef<HTMLDivElement | null>(null)

  const layout = frameLayoutById(config.layoutId)
  const shotCount = config.shots.length

  useEffect(() => {
    let live = true
    void prepareFrame(layout).then((next) => {
      if (live) setFrame(next)
    })
    return () => {
      live = false
    }
  }, [layout])

  // One downscale pass per roll: the contact sheet reads these rather than the
  // full-size plates.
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

  // a shorter frame can leave the aim past the end of the strip
  const aimed = Math.min(slot, Math.max(0, shotCount - 1))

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

  const commitShots = (shots: StripConfig['shots']) => onChange({ ...config, shots })

  const selectedSticker = (() => {
    if (!selection) return null
    return (
      config.shots[selection.shotIndex]?.stickers.find((s) => s.id === selection.stickerId) ?? null
    )
  })()

  const patchSticker = useCallback(
    (shotIndex: number, stickerId: string, patch: Partial<StickerPlacement>) => {
      onChange({
        ...config,
        shots: config.shots.map((shot, i) =>
          i !== shotIndex
            ? shot
            : {
                ...shot,
                stickers: shot.stickers.map((s) => (s.id === stickerId ? { ...s, ...patch } : s)),
              },
        ),
      })
    },
    [config, onChange],
  )

  const updateSelectedSticker = (patch: Partial<Pick<StickerPlacement, 'rotation' | 'scale'>>) => {
    if (!selection) return
    patchSticker(selection.shotIndex, selection.stickerId, patch)
  }

  const pickLayout = (id: string) => {
    if (id === config.layoutId) return
    pushHistory()
    setSelection(null)
    onChange(applyLayout(config, frameLayoutById(id), roll))
  }

  const placePhoto = (rollIndex: number) => {
    pushHistory()
    onChange(setSlotPhoto(config, aimed, rollIndex, roll))
    setSlot((s) => (s + 1) % Math.max(1, shotCount))
  }

  const emptySlot = () => {
    const target = config.shots[aimed]
    if (!target || target.sourceIndex === null) return
    pushHistory()
    commitShots(
      config.shots.map((sh, i) => (i === aimed ? { ...sh, sourceIndex: null, dataUrl: null } : sh)),
    )
  }

  const addSticker = (asset: StickerAsset) => {
    if (!config.shots[aimed]) return
    const placement: StickerPlacement = {
      id: newPlacementId(),
      src: asset.src,
      x: 0.5,
      y: 0.45,
      scale: 0.26,
      rotation: randomTilt(),
    }
    pushHistory()
    commitShots(
      config.shots.map((shot, i) =>
        i === aimed ? { ...shot, stickers: [...shot.stickers, placement] } : shot,
      ),
    )
    setSelection({ shotIndex: aimed, stickerId: placement.id })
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

  /** Pointer position as fractions of the whole strip. */
  const stripPoint = useCallback((clientX: number, clientY: number) => {
    const host = stripRef.current
    if (!host) return null
    const rect = host.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height }
  }, [])

  /** Which slot a strip-fraction point is inside, if any. */
  const slotAt = useCallback(
    (point: { x: number; y: number }): number | null => {
      if (!frame) return null
      for (let i = 0; i < Math.min(shotCount, frame.slots.length); i++) {
        const s = frame.slots[i]
        if (point.x >= s.x && point.x <= s.x + s.w && point.y >= s.y && point.y <= s.y + s.h) {
          return i
        }
      }
      return null
    },
    [frame, shotCount],
  )

  /** The sticker under a strip-fraction point, topmost first. Stickers are
   *  painted into the canvas, so this is the only way to grab one. */
  const stickerAt = useCallback(
    (point: { x: number; y: number }): Selection | null => {
      if (!frame) return null
      const aspect = frame.width / frame.height
      for (let i = Math.min(shotCount, frame.slots.length) - 1; i >= 0; i--) {
        const rect = frame.slots[i]
        const shot = config.shots[i]
        if (!shot) continue
        for (let j = shot.stickers.length - 1; j >= 0; j--) {
          const sticker = shot.stickers[j]
          const cx = rect.x + sticker.x * rect.w
          const cy = rect.y + sticker.y * rect.h
          // a sticker is round-ish on screen, but x and y fractions measure
          // different lengths on a tall strip — normalise before comparing
          const half = sticker.scale * rect.w * STICKER_HIT
          const dx = (point.x - cx) / half
          const dy = (point.y - cy) / (half / aspect)
          if (dx * dx + dy * dy <= 1) return { shotIndex: i, stickerId: sticker.id }
        }
      }
      return null
    },
    [config.shots, frame, shotCount],
  )

  /** The centre of a sticker in client pixels — what the two handles measure
   *  their angle and distance against. */
  const stickerCentre = useCallback(
    (shotIndex: number, sticker: StickerPlacement) => {
      const host = stripRef.current
      const rect = frame?.slots[shotIndex]
      if (!host || !rect) return null
      const box = host.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) return null
      return {
        x: box.left + (rect.x + sticker.x * rect.w) * box.width,
        y: box.top + (rect.y + sticker.y * rect.h) * box.height,
      }
    },
    [frame],
  )

  /** Grab one of the selected sticker's handles. The gesture is recorded as a
   *  starting distance and angle so the rest of it is a *delta* — grab the
   *  corner anywhere and the sticker keeps the size it already had. */
  const startHandle = (mode: 'scale' | 'rotate') => (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    if (!selection || !selectedSticker) return
    const centre = stickerCentre(selection.shotIndex, selectedSticker)
    if (!centre) return
    const dx = e.clientX - centre.x
    const dy = e.clientY - centre.y
    setDrag({
      pointerId: e.pointerId,
      shotIndex: selection.shotIndex,
      stickerId: selection.stickerId,
      mode,
      pushedToHistory: false,
      from: {
        distance: Math.max(1, Math.hypot(dx, dy)),
        angle: Math.atan2(dy, dx),
        scale: selectedSticker.scale,
        rotation: selectedSticker.rotation,
      },
    })
  }

  const onStripPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const point = stripPoint(e.clientX, e.clientY)
    if (!point) return
    const grabbed = stickerAt(point)
    if (grabbed) {
      setSelection(grabbed)
      setSlot(grabbed.shotIndex)
      setDrag({
        pointerId: e.pointerId,
        shotIndex: grabbed.shotIndex,
        stickerId: grabbed.stickerId,
        mode: 'move',
        pushedToHistory: false,
      })
      return
    }
    const hit = slotAt(point)
    if (hit !== null) setSlot(hit)
    setSelection(null)
  }

  // Dragging a sticker: it moves inside its slot, and can be dropped on another.
  useEffect(() => {
    if (!drag || !frame) return
    document.body.style.touchAction = 'none'
    const move = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return
      const sticker = config.shots[drag.shotIndex]?.stickers.find((s) => s.id === drag.stickerId)
      if (!sticker) return
      if (!drag.pushedToHistory) {
        pushHistory()
        setDrag({ ...drag, pushedToHistory: true })
      }

      // The handles: size and tilt both read the pointer's distance and angle
      // from the sticker's own centre, which does not move while either one is
      // being dragged, and apply the *change* since the grab.
      if (drag.mode !== 'move') {
        const centre = stickerCentre(drag.shotIndex, sticker)
        const from = drag.from
        if (!centre || !from) return
        const dx = event.clientX - centre.x
        const dy = event.clientY - centre.y
        if (drag.mode === 'scale') {
          const grown = (from.scale * Math.hypot(dx, dy)) / from.distance
          patchSticker(drag.shotIndex, drag.stickerId, {
            scale: clampRange(grown, STICKER_MIN_SCALE, STICKER_MAX_SCALE),
          })
        } else {
          const turned = ((Math.atan2(dy, dx) - from.angle) * 180) / Math.PI
          patchSticker(drag.shotIndex, drag.stickerId, {
            rotation: wrapAngle(from.rotation + turned),
          })
        }
        return
      }

      const point = stripPoint(event.clientX, event.clientY)
      if (!point) return
      const target = slotAt(point) ?? drag.shotIndex
      const rect = frame.slots[target]
      if (!rect) return
      const x = clampFraction((point.x - rect.x) / rect.w)
      const y = clampFraction((point.y - rect.y) / rect.h)

      if (target !== drag.shotIndex) {
        onChange({
          ...config,
          shots: config.shots.map((shot, i) => {
            if (i === drag.shotIndex) {
              return { ...shot, stickers: shot.stickers.filter((s) => s.id !== drag.stickerId) }
            }
            if (i === target) return { ...shot, stickers: [...shot.stickers, { ...sticker, x, y }] }
            return shot
          }),
        })
        setDrag({ ...drag, shotIndex: target, pushedToHistory: true })
        setSelection({ shotIndex: target, stickerId: drag.stickerId })
        return
      }

      onChange({
        ...config,
        shots: config.shots.map((shot, i) =>
          i !== drag.shotIndex
            ? shot
            : {
                ...shot,
                stickers: shot.stickers.map((s) => (s.id === drag.stickerId ? { ...s, x, y } : s)),
              },
        ),
      })
    }
    const end = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return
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
      document.body.style.touchAction = ''
    }
  }, [drag, frame, config, onChange, pushHistory, slotAt, stripPoint, stickerCentre, patchSticker])

  // Delete/Backspace peels the selected sticker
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

  const selectedRect = selection && frame ? (frame.slots[selection.shotIndex] ?? null) : null
  const stripAspect = frame ? frame.width / frame.height : 0.5
  const selectedLabel =
    STICKERS.find((asset) => asset.src === selectedSticker?.src)?.label ?? 'Sticker'
  const outlines = useMemo(
    () => (frame ? frame.slots.slice(0, shotCount) : []),
    [frame, shotCount],
  )

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-[110rem] px-4 pt-5 text-center lg:px-8 lg:pt-4">
        <Eyebrow>Finishing touches</Eyebrow>
        <Display className="mt-1 text-2xl sm:text-3xl lg:text-2xl">Lay out your strip</Display>
      </header>

      <div className="mx-auto grid w-full max-w-[110rem] flex-1 gap-5 px-4 py-5 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,23rem)] lg:items-start lg:gap-6 lg:px-8">
        {/* ---- left: the roll -------------------------------------------- */}
        <PaperPanel className="order-2 p-4 lg:order-1 lg:sticky lg:top-4">
          <div className="flex items-baseline justify-between">
            <Eyebrow>Your photos</Eyebrow>
            <span className="font-body text-[11px] text-ring">{roll.length} shot</span>
          </div>
          <p className="mt-1 font-body text-[11px] italic leading-snug text-ring">
            Tap a photo to drop it into slot {aimed + 1}.
          </p>

          <div
            className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-2"
            role="group"
            aria-label="Booth roll"
          >
            {roll.map((_, i) => {
              const placedIn = config.shots.findIndex((sh) => sh.sourceIndex === i)
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => placePhoto(i)}
                  aria-label={
                    placedIn >= 0
                      ? `Photo ${i + 1}, in slot ${placedIn + 1} — move it to slot ${aimed + 1}`
                      : `Photo ${i + 1} — put it in slot ${aimed + 1}`
                  }
                  className={`relative overflow-hidden rounded-sm border-2 transition-transform hover:scale-[1.03] ${
                    placedIn >= 0 ? 'border-seal' : 'border-ring/50 opacity-85 hover:opacity-100'
                  }`}
                >
                  <img
                    src={thumbs[i] ?? roll[i]}
                    alt=""
                    className="block aspect-square w-full object-cover"
                  />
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
            disabled={config.shots[aimed]?.sourceIndex === null}
            className="mt-4 w-full text-xs"
          >
            Empty slot {aimed + 1}
          </PillButton>
        </PaperPanel>

        {/* ---- centre: the strip ------------------------------------------ */}
        <section className="order-1 flex flex-col items-center lg:order-2" aria-label="Strip preview">
          <div
            ref={stripRef}
            onPointerDown={onStripPointerDown}
            className="relative mx-auto w-auto cursor-pointer touch-none select-none"
            style={{
              aspectRatio: stripAspect,
              height: 'min(calc(100dvh - 14rem), 46rem)',
              maxWidth: '100%',
            }}
          >
            <StripPreview config={config} />

            {/* which slot the roll is aiming at */}
            {outlines.map((rect, i) => (
              <span
                key={i}
                aria-hidden="true"
                className={`pointer-events-none absolute rounded-[2px] transition-colors ${
                  i === aimed ? 'border-2 border-gilt' : 'border border-dashed border-paper/40'
                }`}
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                }}
              />
            ))}

            {/* The selected sticker's own handles. The box is the sticker: it
                takes its height from the artwork rather than from a ratio kept
                beside it, so it can never disagree with what `paintStickers`
                drew. Positions are plain CSS offsets — a `-translate-x-1/2`
                utility here would compose with the box's own `rotate` and drag
                the whole thing off its sticker. */}
            {selectedSticker && selection && selectedRect && (
              <div
                className="pointer-events-none absolute"
                style={{
                  left: `${(selectedRect.x + selectedSticker.x * selectedRect.w) * 100}%`,
                  top: `${(selectedRect.y + selectedSticker.y * selectedRect.h) * 100}%`,
                  width: `${selectedSticker.scale * selectedRect.w * 100}%`,
                  transform: `translate(-50%, -50%) rotate(${selectedSticker.rotation}deg)`,
                }}
              >
                <img
                  src={selectedSticker.src}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="block w-full select-none opacity-0"
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-0 border border-dashed border-gilt"
                />

                {/* tilt: grabbed above the sticker, like a handle on a lid */}
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 block w-px bg-gilt"
                  style={{ top: -18, height: 18, marginLeft: -0.5 }}
                />
                <button
                  type="button"
                  onPointerDown={startHandle('rotate')}
                  aria-label={`Tilt ${selectedLabel}`}
                  className="pointer-events-auto absolute flex h-11 w-11 cursor-grab items-center justify-center active:cursor-grabbing"
                  style={{ left: '50%', top: -40, marginLeft: -22 }}
                >
                  <span className="block h-4 w-4 rounded-full border-2 border-gilt bg-paper shadow-paper" />
                </button>

                {/* size: the corner, where a corner handle always is */}
                <button
                  type="button"
                  onPointerDown={startHandle('scale')}
                  aria-label={`Resize ${selectedLabel}`}
                  className="pointer-events-auto absolute flex h-11 w-11 cursor-nwse-resize items-center justify-center"
                  style={{ right: -22, bottom: -22 }}
                >
                  <span className="block h-3.5 w-3.5 rounded-[2px] border-2 border-gilt bg-paper shadow-paper" />
                </button>
              </div>
            )}
          </div>

          <p className="mt-3 text-center font-body text-[11px] uppercase tracking-[0.18em] text-ring">
            {selectedSticker
              ? 'Drag it · corner to size · handle above to tilt · ⌫ to peel'
              : `Slot ${aimed + 1} of ${shotCount} · tap a slot to aim`}
          </p>
        </section>

        {/* ---- right: frame and stickers ----------------------------------- */}
        <PaperPanel className="order-3 p-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto">
          <div className="flex rounded-full border border-ring p-1" role="tablist">
            {(['layout', 'stickers'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`min-h-10 flex-1 rounded-full px-3 font-body text-sm font-semibold capitalize transition-colors ${
                  tab === t ? 'bg-seal text-paper' : 'text-umber hover:text-ink'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === 'layout' ? (
            <div className="mt-4">
              <div className="grid grid-cols-2 gap-2.5">
                {FRAME_LAYOUTS.map((option) => (
                  <LayoutCard
                    key={option.id}
                    option={option}
                    preview={applyLayout(config, option, thumbs.length ? thumbs : roll)}
                    active={option.id === config.layoutId}
                    fits={layoutFits(option, roll.length)}
                    onPick={() => pickLayout(option.id)}
                  />
                ))}
              </div>
              <p className="mt-3 font-body text-xs italic text-ring">
                Your photos stay put when you change the frame.
              </p>
            </div>
          ) : (
            <div className="mt-4">
              <div className="grid grid-cols-5 gap-2">
                {STICKERS.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => addSticker(asset)}
                    title={`Add ${asset.label} to slot ${aimed + 1}`}
                    aria-label={`Add ${asset.label} sticker to slot ${aimed + 1}`}
                    className="flex min-h-11 items-center justify-center rounded-sm border border-transparent bg-paper p-1.5 transition-colors hover:border-ring"
                  >
                    <img
                      src={asset.src}
                      alt=""
                      loading="lazy"
                      className="pointer-events-none h-10 w-auto object-contain"
                    />
                  </button>
                ))}
              </div>

              {selectedSticker ? (
                <div className="mt-4 space-y-4 rounded-sm border border-umber/30 bg-paper p-4">
                  <div className="flex items-baseline justify-between">
                    <Eyebrow>{selectedLabel}</Eyebrow>
                    <span className="font-display text-sm italic text-umber">in hand</span>
                  </div>
                  <label className="block">
                    <span className="flex items-baseline justify-between font-body text-xs font-semibold uppercase tracking-wide text-umber">
                      Tilt <span>{Math.round(wrapAngle(selectedSticker.rotation))}&deg;</span>
                    </span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={Math.round(wrapAngle(selectedSticker.rotation))}
                      onPointerDown={pushHistory}
                      onChange={(e) => updateSelectedSticker({ rotation: Number(e.target.value) })}
                      className="mt-1 w-full accent-seal"
                      aria-label={`Tilt ${selectedLabel}`}
                    />
                  </label>
                  <label className="block">
                    <span className="flex items-baseline justify-between font-body text-xs font-semibold uppercase tracking-wide text-umber">
                      Size <span>{Math.round(selectedSticker.scale * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={STICKER_MIN_SCALE}
                      max={STICKER_MAX_SCALE}
                      step={0.01}
                      value={clampRange(selectedSticker.scale, STICKER_MIN_SCALE, STICKER_MAX_SCALE)}
                      onPointerDown={pushHistory}
                      onChange={(e) => updateSelectedSticker({ scale: Number(e.target.value) })}
                      className="mt-1 w-full accent-seal"
                      aria-label={`Resize ${selectedLabel}`}
                    />
                  </label>
                  <PillButton variant="danger" onClick={peelSelected} className="w-full">
                    Peel off
                  </PillButton>
                </div>
              ) : (
                <p className="mt-4 font-body text-xs italic text-ring">
                  Tap a sticker to stick it on slot {aimed + 1}, then drag it around on the strip.
                </p>
              )}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-umber/20 pt-4">
            <PillButton variant="ghost" onClick={undo} disabled={history.length === 0}>
              {history.length > 0 ? `Undo (${history.length})` : 'Undo'}
            </PillButton>
            <PillButton onClick={onDone}>Done</PillButton>
          </div>
        </PaperPanel>
      </div>
    </div>
  )
}
