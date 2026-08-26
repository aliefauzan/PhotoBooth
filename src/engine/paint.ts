import type { Shot, StripConfig } from './types'
import { prepareFrame, frameLayoutById, slotRect, type PreparedFrame } from './layouts'

/** Painting a strip.
 *
 *  One function, two callers: the preview canvas on screen and the PNG the
 *  walker takes home. The order is what makes the frames work — photos first,
 *  frame art on top — because the art is opaque everywhere except the windows
 *  `layouts.ts` cut out of it, so it trims every photo to its window and hides
 *  the overflow. Stickers go on last, above the art, since they are stuck on
 *  the finished print. */

const imageCache = new Map<string, Promise<HTMLImageElement>>()

export function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src)
  if (cached) return cached
  const work = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`failed to load ${src}`))
    img.src = src
  })
  imageCache.set(src, work)
  return work
}

/** Everything a paint needs, gathered once so the paint itself is synchronous
 *  and can run inside an animation frame. */
export interface StripAssets {
  frame: PreparedFrame
  /** by data URL / path, for both plates and stickers */
  images: Map<string, HTMLImageElement>
}

export async function loadStripAssets(config: StripConfig): Promise<StripAssets> {
  const frame = await prepareFrame(frameLayoutById(config.layoutId))
  const sources = new Set<string>()
  for (const shot of config.shots) {
    if (shot.dataUrl) sources.add(shot.dataUrl)
    for (const sticker of shot.stickers) sources.add(sticker.src)
  }
  const loaded = await Promise.all(
    [...sources].map(async (src) => {
      try {
        return [src, await loadImage(src)] as const
      } catch {
        return null
      }
    }),
  )
  const images = new Map<string, HTMLImageElement>()
  for (const entry of loaded) if (entry) images.set(entry[0], entry[1])
  return { frame, images }
}

/** Cover-crop `img` into a box: fill it, keep the aspect, centre the overflow. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight)
  const dw = img.naturalWidth * scale
  const dh = img.naturalHeight * scale
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

/** The strip, at whatever size the caller is drawing at. */
export function paintStrip(
  ctx: CanvasRenderingContext2D,
  config: StripConfig,
  assets: StripAssets,
  w: number,
  h: number,
  options: { stickers?: boolean } = {},
) {
  const { frame, images } = assets
  ctx.clearRect(0, 0, w, h)

  // 1 — the plates, in their windows
  config.shots.forEach((shot, i) => {
    const rect = slotRect(frame, i, w, h)
    if (!rect) return
    const img = shot.dataUrl ? images.get(shot.dataUrl) : undefined
    if (img) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(rect.x, rect.y, rect.w, rect.h)
      ctx.clip()
      drawCover(ctx, img, rect.x, rect.y, rect.w, rect.h)
      ctx.restore()
    } else {
      // an empty window: a wash, so the gap reads as deliberate
      ctx.fillStyle = 'rgba(88,69,62,0.16)'
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
    }
  })

  // 2 — the frame art, which trims every plate to its window
  ctx.drawImage(frame.art, 0, 0, w, h)

  // 3 — stickers, stuck on the finished print
  if (options.stickers !== false) {
    config.shots.forEach((shot, i) => {
      const rect = slotRect(frame, i, w, h)
      if (!rect) return
      paintStickers(ctx, shot, rect, images)
    })
  }
}

function paintStickers(
  ctx: CanvasRenderingContext2D,
  shot: Shot,
  rect: { x: number; y: number; w: number; h: number },
  images: Map<string, HTMLImageElement>,
) {
  for (const sticker of shot.stickers) {
    const img = images.get(sticker.src)
    if (!img) continue
    const width = sticker.scale * rect.w
    const height = width * (img.naturalHeight / img.naturalWidth)
    ctx.save()
    ctx.translate(rect.x + sticker.x * rect.w, rect.y + sticker.y * rect.h)
    ctx.rotate((sticker.rotation * Math.PI) / 180)
    ctx.drawImage(img, -width / 2, -height / 2, width, height)
    ctx.restore()
  }
}
