import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraStatus = 'idle' | 'starting' | 'live' | 'denied' | 'unavailable'

/** getUserMedia lifecycle for the booth. One stream at a time; the stream is
 *  stopped on unmount so a backed-out booth never keeps the camera light on. */
export function useCamera() {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  /** bumped by every start()/stop(); a start whose generation has moved on
   *  discards its stream instead of leaking live tracks (StrictMode double-
   *  invoke, or a stop() while the permission prompt is still up). */
  const reqSeq = useRef(0)
  const [status, setStatus] = useState<CameraStatus>('idle')

  const stop = useCallback(() => {
    reqSeq.current += 1 // any pending start now discards its result
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setStatus('idle')
  }, [])

  const start = useCallback(async () => {
    if (streamRef.current) return
    const id = ++reqSeq.current
    setStatus('starting')
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (id === reqSeq.current) setStatus('unavailable')
        return
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } },
        audio: false,
      })
      if (id !== reqSeq.current) {
        // stopped or superseded while awaiting the prompt — kill the tracks
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => undefined)
      }
      setStatus('live')
    } catch (err) {
      const name = err instanceof DOMException ? err.name : ''
      if (id === reqSeq.current) {
        setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable')
      }
    }
  }, [])

  useEffect(() => stop, [stop])

  /** Grab the current frame as a PNG data URL, at w x h.
   *
   *  The painting itself is the caller's: the booth hands in the same painter
   *  its lens is running (engine/effects.ts), so the plate that is kept is the
   *  frame that was on screen — effect and all — and not a second, plainer
   *  rendering of it. Without a painter, the frame is cover-cropped and
   *  mirrored and nothing else. */
  const capture = useCallback(
    (
      w = 960,
      h = 1200,
      paint?: (ctx: CanvasRenderingContext2D, video: HTMLVideoElement, w: number, h: number) => boolean,
    ): string | null => {
      const video = videoRef.current
      if (!video || !video.videoWidth) return null
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return null

      if (paint) {
        if (!paint(ctx, video, w, h)) return null
        return canvas.toDataURL('image/png')
      }

      // cover-crop the video into the target canvas
      const vw = video.videoWidth
      const vh = video.videoHeight
      const targetAspect = w / h
      let sw = vw
      let sh = vw / targetAspect
      if (sh > vh) {
        sh = vh
        sw = vh * targetAspect
      }
      ctx.translate(canvas.width, 0)
      ctx.scale(-1, 1) // mirror, selfie-style
      ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/png')
    },
    [],
  )

  return { videoRef, status, start, stop, capture }
}
