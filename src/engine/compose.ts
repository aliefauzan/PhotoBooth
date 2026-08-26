import type { Shot, StripConfig } from './types'
import type { StripGrid } from './geometry'
import { EMPTY_SLOT_ALPHA, PALETTE, PAPERS, STRIP, archPath, captionY, perforationPoints, photoRect, stripHeight, tornEdge } from './geometry'

/** Canvas twin of StripPreview. Same geometry module feeds both — if the
 *  downloaded PNG stops matching the screen, the divergence is here or in
 *  frames.tsx, never in a magic number. */

const FRAME_MARGIN = 20

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`failed to load ${src}`))
    img.src = src
  })
}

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

function drawFrameBacking(ctx: CanvasRenderingContext2D, shot: Shot, index: number, grid: StripGrid) {
  const r = photoRect(index, grid)
  ctx.save()
  switch (shot.frameStyle) {
    case 'stamp': {
      const m = 26
      ctx.fillStyle = '#FFFDF4'
      ctx.fillRect(r.x - m, r.y - m, r.w + m * 2, r.h + m * 2)
      ctx.globalCompositeOperation = 'destination-out'
      for (const [cx, cy] of perforationPoints(r.x - m, r.y - m, r.w + m * 2, r.h + m * 2, 36)) {
        ctx.beginPath()
        ctx.arc(cx, cy, 8, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'torn': {
      const pts = tornEdge(index + 1, r.w, r.h)
      ctx.beginPath()
      pts.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo(r.x + px, r.y + py)
        else ctx.lineTo(r.x + px, r.y + py)
      })
      ctx.closePath()
      ctx.fillStyle = PALETTE.parchment
      ctx.fill()
      ctx.strokeStyle = PALETTE.track
      ctx.lineWidth = 2
      ctx.globalAlpha = 0.7
      ctx.stroke()
      ctx.globalAlpha = 1
      break
    }
    case 'medallion': {
      const cx = r.x + r.w / 2
      const cy = r.y + r.h / 2
      const rad = Math.min(r.w, r.h) / 2
      ctx.fillStyle = PALETTE.parchment
      ctx.beginPath()
      ctx.arc(cx, cy, rad + 14, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = PALETTE.gilt
      ctx.lineWidth = 5
      ctx.stroke()
      ctx.lineWidth = 1.5
      ctx.globalAlpha = 0.8
      ctx.beginPath()
      ctx.arc(cx, cy, rad + 22, 0, Math.PI * 2)
      ctx.stroke()
      ctx.globalAlpha = 0.85
      ctx.fillStyle = PALETTE.expedition
      for (const deg of [0, 90, 180, 270]) {
        const t = ((deg - 45) * Math.PI) / 180
        ctx.beginPath()
        ctx.arc(cx + Math.cos(t) * (rad + 18), cy + Math.sin(t) * (rad + 18), 3, 0, Math.PI * 2)
        ctx.fill()
      }
      break
    }
    case 'plaque': {
      const p = 18
      ctx.fillStyle = PALETTE.chestnut
      roundRectPath(ctx, r.x - p, r.y - p, r.w + p * 2, r.h + p * 2, 10)
      ctx.fill()
      ctx.fillStyle = '#F6EFE0'
      ctx.fillRect(r.x - 6, r.y - 6, r.w + 12, r.h + 12)
      ctx.fillStyle = PALETTE.gilt
      for (const [sx, sy] of [
        [r.x - p + 12, r.y - p + 12],
        [r.x + r.w + p - 12, r.y - p + 12],
        [r.x - p + 12, r.y + r.h + p - 12],
        [r.x + r.w + p - 12, r.y + r.h + p - 12],
      ]) {
        ctx.beginPath()
        ctx.arc(sx, sy, 5, 0, Math.PI * 2)
        ctx.fill()
      }
      break
    }
    case 'arch': {
      const m = 28
      const outer = new Path2D(archPath(r.x - m, r.y - m, r.w + m * 2, r.h + m * 2))
      ctx.fillStyle = PALETTE.parchment
      ctx.fill(outer)
      ctx.strokeStyle = PALETTE.seal
      ctx.lineWidth = 5
      ctx.stroke(outer)
      ctx.strokeStyle = PALETTE.gilt
      ctx.lineWidth = 2
      ctx.globalAlpha = 0.9
      ctx.stroke(new Path2D(archPath(r.x - 10, r.y - 10, r.w + 20, r.h + 20)))
      ctx.globalAlpha = 1
      break
    }
  }
  void FRAME_MARGIN
  ctx.restore()
}

function clipPhoto(ctx: CanvasRenderingContext2D, shot: Shot, index: number, grid: StripGrid) {
  const r = photoRect(index, grid)
  ctx.save()
  if (shot.frameStyle === 'arch') {
    ctx.clip(new Path2D(archPath(r.x, r.y, r.w, r.h)))
    return
  }
  ctx.beginPath()
  if (shot.frameStyle === 'medallion') {
    ctx.arc(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) / 2, 0, Math.PI * 2)
  } else if (shot.frameStyle === 'stamp') {
    const inset = 8
    ctx.rect(r.x + inset, r.y + inset, r.w - inset * 2, r.h - inset * 2)
  } else {
    ctx.rect(r.x, r.y, r.w, r.h)
  }
  ctx.clip()
}

async function drawShot(
  ctx: CanvasRenderingContext2D,
  shot: Shot,
  index: number,
  grid: StripGrid,
  emptyWash: string,
) {
  drawFrameBacking(ctx, shot, index, grid)

  if (!shot.dataUrl) {
    // twin of StripPreview's empty-slot rect
    const r = photoRect(index, grid)
    ctx.save()
    ctx.globalAlpha = EMPTY_SLOT_ALPHA
    ctx.fillStyle = emptyWash
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.restore()
  }

  if (shot.dataUrl) {
    const img = await loadImage(shot.dataUrl)
    clipPhoto(ctx, shot, index, grid)
    const r = photoRect(index, grid)
    drawCover(ctx, img, r.x, r.y, r.w, r.h)
    ctx.restore() // clipPhoto's save

    // stickers may overhang the photo edge, so they draw unclipped
    for (const s of shot.stickers) {
      const sticker = await loadImage(s.src)
      const w = s.scale * r.w
      const h = w * (sticker.naturalHeight / sticker.naturalWidth)
      ctx.save()
      ctx.translate(r.x + s.x * r.w, r.y + s.y * r.h)
      ctx.rotate((s.rotation * Math.PI) / 180)
      ctx.drawImage(sticker, -w / 2, -h / 2, w, h)
      ctx.restore()
    }
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export async function renderStrip(config: StripConfig): Promise<HTMLCanvasElement> {
  const n = config.shots.length
  const grid: StripGrid = { slots: n, columns: config.columns, aspect: config.plateAspect }
  const canvas = document.createElement('canvas')
  canvas.width = STRIP.width
  canvas.height = stripHeight(grid)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2d context')

  // speckled paper ground — the stock the layout printed on
  const stock = PAPERS[config.paper]
  ctx.fillStyle = stock.bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = stock.speck
  let seedState = 42
  const rand = () => {
    seedState = (seedState * 16807) % 2147483647
    return seedState / 2147483647
  }
  for (let i = 0; i < 1400; i++) {
    ctx.fillRect(rand() * canvas.width, rand() * canvas.height, 1.6, 1.6)
  }

  for (let i = 0; i < n; i++) {
    await drawShot(ctx, config.shots[i], i, grid, stock.caption)
  }

  if (config.caption.trim()) {
    ctx.fillStyle = stock.caption
    ctx.font = `italic ${Math.round(STRIP.photoWidth * 0.07)}px Fraunces, Georgia, serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const lastY = captionY(grid)
    ctx.fillText(config.caption.trim(), canvas.width / 2, lastY, STRIP.width - 96)
  }

  return canvas
}
