/** Lifting a product shot off its white background.
 *
 *  The camera artwork is a studio photograph on plain white. Dropped straight
 *  onto the booth's paper it would sit in a white box, so the background is
 *  flooded away from the edges of the sheet inward — never from the middle —
 *  which leaves the camera's own cream body alone even though it is nearly as
 *  light as the backdrop.
 *
 *  What comes back is trimmed to the artwork's own bounding box, not the sheet
 *  it was photographed on. That matters more than it sounds: callers place
 *  things on the camera by fractions of the box they are given — the film slot
 *  is at 0.84 *of the camera* — and a bitmap with 100px of empty margin round
 *  the subject would quietly push every one of those fractions off its mark.
 *
 *  Same trick, and the same caching, as the frame windows in `layouts.ts`. */

const cache = new Map<string, Promise<HTMLCanvasElement>>()

/** How far from pure white still counts as backdrop. Tight on purpose: the
 *  camera body is a warm off-white and must survive. */
const WHITE_FLOOR = 244
const WARMTH = 6

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`cutout source failed to load: ${src}`))
    img.src = src
  })
}

export function cutout(src: string): Promise<HTMLCanvasElement> {
  const cached = cache.get(src)
  if (cached) return cached
  const work = lift(src)
  cache.set(src, work)
  return work
}

async function lift(src: string): Promise<HTMLCanvasElement> {
  const img = await loadImage(src)
  const width = img.naturalWidth
  const height = img.naturalHeight
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('no 2d context for the cutout')
  ctx.drawImage(img, 0, 0)

  const image = ctx.getImageData(0, 0, width, height)
  const px = image.data
  const total = width * height

  const isBackdrop = (i: number): boolean => {
    const r = px[i * 4]
    const g = px[i * 4 + 1]
    const b = px[i * 4 + 2]
    if (px[i * 4 + 3] < 32) return true
    // neutral and very bright: paper white, not the camera's warm shell
    return r >= WHITE_FLOOR && g >= WHITE_FLOOR && b >= WHITE_FLOOR && Math.abs(r - b) <= WARMTH
  }

  const seen = new Uint8Array(total)
  const stack: number[] = []

  // start from every edge pixel; the subject never touches the frame
  for (let x = 0; x < width; x++) {
    stack.push(x, (height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    stack.push(y * width, y * width + width - 1)
  }

  while (stack.length) {
    const p = stack.pop() as number
    if (seen[p] || !isBackdrop(p)) continue
    seen[p] = 1
    px[p * 4 + 3] = 0
    const x = p % width
    const y = (p - x) / width
    if (x > 0) stack.push(p - 1)
    if (x < width - 1) stack.push(p + 1)
    if (y > 0) stack.push(p - width)
    if (y < height - 1) stack.push(p + width)
  }

  // soften the rim: a pixel that kept its colour but sits against a hole is the
  // photograph's own antialiasing, and reads as a white fringe if left opaque
  for (let p = 0; p < total; p++) {
    if (px[p * 4 + 3] === 0) continue
    const x = p % width
    const y = (p - x) / width
    const neighbours = [
      x > 0 ? p - 1 : -1,
      x < width - 1 ? p + 1 : -1,
      y > 0 ? p - width : -1,
      y < height - 1 ? p + width : -1,
    ]
    let open = 0
    for (const q of neighbours) if (q >= 0 && px[q * 4 + 3] === 0) open += 1
    if (open === 0) continue
    const r = px[p * 4]
    const g = px[p * 4 + 1]
    const b = px[p * 4 + 2]
    if (r >= WHITE_FLOOR - 14 && g >= WHITE_FLOOR - 14 && b >= WHITE_FLOOR - 14) {
      px[p * 4 + 3] = 90
    }
  }

  ctx.putImageData(image, 0, 0)
  return trimmed(canvas, image)
}

/** Crop away the transparent margin, so the canvas *is* the artwork. */
function trimmed(canvas: HTMLCanvasElement, image: ImageData): HTMLCanvasElement {
  const { width, height, data } = image
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] <= 8) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX || maxY < minY) return canvas

  const cropW = maxX - minX + 1
  const cropH = maxY - minY + 1
  if (cropW === width && cropH === height) return canvas

  const out = document.createElement('canvas')
  out.width = cropW
  out.height = cropH
  out.getContext('2d')?.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH)
  return out
}
