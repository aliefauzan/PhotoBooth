import { useEffect, useRef, useState } from 'react'
import type { StripConfig } from '../engine/types'
import { loadStripAssets, paintStrip, type StripAssets } from '../engine/paint'

/** The strip on screen.
 *
 *  A canvas, painted by `paintStrip` — the same function that paints the PNG
 *  the walker downloads. There is no second renderer to drift: if the preview
 *  and the download ever disagree, they disagree about the *assets*, not the
 *  drawing.
 *
 *  The canvas is sized to the frame artwork's own pixels and scaled by CSS, so
 *  a caller only has to know the aspect it is asking for — `onReady` reports it
 *  once the art is loaded. */
export function StripPreview({
  config,
  className = '',
  onReady,
}: {
  config: StripConfig
  className?: string
  /** natural size of the frame art, once known */
  onReady?: (size: { width: number; height: number }) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [assets, setAssets] = useState<StripAssets | null>(null)

  useEffect(() => {
    let live = true
    void loadStripAssets(config).then((next) => {
      if (live) setAssets(next)
    })
    return () => {
      live = false
    }
    // the assets depend on the frame and on which plates and stickers are on it
  }, [config])

  useEffect(() => {
    if (!assets) return
    onReady?.({ width: assets.frame.width, height: assets.frame.height })
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    canvas.width = assets.frame.width
    canvas.height = assets.frame.height
    paintStrip(ctx, config, assets, canvas.width, canvas.height)
  }, [assets, config, onReady])

  return (
    <canvas
      ref={canvasRef}
      className={`block h-full w-full ${className}`}
      role="img"
      aria-label="Photo strip preview"
    />
  )
}
