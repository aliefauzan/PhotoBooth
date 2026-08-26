import type { StripConfig } from './types'
import { loadStripAssets, paintStrip } from './paint'

/** The PNG the walker takes home.
 *
 *  Nothing to see here on purpose: the drawing lives in `paint.ts`, which the
 *  on-screen preview runs too. This function only decides the size — the frame
 *  artwork's own pixels — and hands back a canvas. */
export async function renderStrip(config: StripConfig): Promise<HTMLCanvasElement> {
  const assets = await loadStripAssets(config)
  const canvas = document.createElement('canvas')
  canvas.width = assets.frame.width
  canvas.height = assets.frame.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2d context')
  paintStrip(ctx, config, assets, canvas.width, canvas.height)
  return canvas
}
