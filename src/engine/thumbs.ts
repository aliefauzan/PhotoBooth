/** Small copies of the booth roll.
 *
 *  A captured plate is a full-resolution PNG data URL. The editor shows the
 *  roll many times over — a contact sheet, nine layout cards — and painting the
 *  full-size plate into every one of those costs hundreds of megabytes of
 *  decoded bitmap. So the roll is downscaled once, and every small rendering
 *  reads the thumbnails instead. The strip preview and the export still use the
 *  originals: nothing lossy ever reaches the PNG. */

const THUMB_WIDTH = 240

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('thumbnail source failed to load'))
    img.src = src
  })
}

async function shrink(src: string): Promise<string> {
  const img = await loadImage(src)
  const scale = Math.min(1, THUMB_WIDTH / img.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return src
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.72)
}

/** Thumbnails in roll order. A plate that refuses to shrink falls back to its
 *  original data URL, so the contact sheet is never missing a frame. */
export async function makeThumbnails(roll: string[]): Promise<string[]> {
  return Promise.all(roll.map((src) => shrink(src).catch(() => src)))
}

/** Shrink an already-painted canvas — used for the wall entry the result screen
 *  keeps, which is drawn from the same canvas the PNG comes from. */
export function shrinkCanvas(canvas: HTMLCanvasElement, width: number): string {
  const scale = Math.min(1, width / canvas.width)
  const small = document.createElement('canvas')
  small.width = Math.max(1, Math.round(canvas.width * scale))
  small.height = Math.max(1, Math.round(canvas.height * scale))
  const ctx = small.getContext('2d')
  if (!ctx) return canvas.toDataURL('image/jpeg', 0.7)
  ctx.drawImage(canvas, 0, 0, small.width, small.height)
  return small.toDataURL('image/jpeg', 0.7)
}
