import type { FaceLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision'

/** Finding the faces the props hang on.
 *
 *  MediaPipe's face landmarker, loaded lazily: the booth is usable without it,
 *  so nothing about it is allowed to block the lens. The model file is served
 *  from `public/models` (it ships with the app, so a cloned repo works offline);
 *  the wasm runtime comes from a CDN because vendoring it costs 35 MB.
 *
 *  It reads a *crowd*, not a portrait: `read` returns every face in the frame,
 *  up to `MAX_FACES`, and the props layer paints the worn prop onto all of them.
 *  Two people leaning into the lens both get the crown.
 *
 *  Everything this module hands out is already mirrored to match the lens, and
 *  measured in fractions of the frame — the props layer multiplies by whatever
 *  size it is painting at, so one reading serves the 560-pixel lens and the
 *  1092-pixel plate alike. */

const MODEL_URL = '/models/face_landmarker.task'
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm'

/** How many faces the booth dresses at once. Each face costs mesh work every
 *  frame, and a photobooth plate that fits more than five heads is a group shot
 *  nobody's props would survive anyway. */
const MAX_FACES = 5

/** Landmark indices in the 478-point mesh. */
const LM = {
  eyeLeftOuter: 33,
  eyeLeftInner: 133,
  eyeRightInner: 362,
  eyeRightOuter: 263,
  noseTip: 1,
  chin: 152,
  forehead: 10,
  cheekLeft: 234,
  cheekRight: 454,
  earLeft: 127,
  earRight: 356,
} as const

export interface Point {
  x: number
  y: number
}

/** One face, in frame fractions, already mirrored. */
export interface FaceReading {
  eyes: Point
  /** eye-to-eye vector length, a stable scale reference */
  eyeSpan: number
  nose: Point
  chin: Point
  forehead: Point
  /** the side of the head, screen-left and screen-right — where an earring, or
   *  a flower behind the ear, goes. Named for the screen, not the subject. */
  earLeft: Point
  earRight: Point
  /** cheek to cheek, as a fraction of frame width */
  faceWidth: number
  /** head tilt in radians, positive clockwise on screen */
  roll: number
  /** performance.now() when it was read */
  at: number
}

export type TrackerStatus = 'off' | 'loading' | 'ready' | 'unavailable'

function mirrored(landmark: NormalizedLandmark): Point {
  // the lens mirrors the camera, so every x is read from the other side
  return { x: 1 - landmark.x, y: landmark.y }
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Exponential smoothing. Landmarks jitter a few pixels every frame; a hat that
 *  jitters with them looks broken, and the shutter would freeze one bad frame. */
function ease(previous: number, next: number, alpha: number): number {
  return previous + (next - previous) * alpha
}

function easePoint(previous: Point, next: Point, alpha: number): Point {
  return { x: ease(previous.x, next.x, alpha), y: ease(previous.y, next.y, alpha) }
}

const SMOOTHING = 0.45

/** How far a face may travel between frames and still count as the same face.
 *  A fraction of the frame: heads do not teleport, and matching the wrong one
 *  would smear one person's prop towards another's head for a few frames. */
const SAME_FACE = 0.14

function smoothed(previous: FaceReading, fresh: FaceReading): FaceReading {
  return {
    eyes: easePoint(previous.eyes, fresh.eyes, SMOOTHING),
    eyeSpan: ease(previous.eyeSpan, fresh.eyeSpan, SMOOTHING),
    nose: easePoint(previous.nose, fresh.nose, SMOOTHING),
    chin: easePoint(previous.chin, fresh.chin, SMOOTHING),
    forehead: easePoint(previous.forehead, fresh.forehead, SMOOTHING),
    earLeft: easePoint(previous.earLeft, fresh.earLeft, SMOOTHING),
    earRight: easePoint(previous.earRight, fresh.earRight, SMOOTHING),
    faceWidth: ease(previous.faceWidth, fresh.faceWidth, SMOOTHING),
    roll: ease(previous.roll, fresh.roll, SMOOTHING),
    at: fresh.at,
  }
}

export class FaceTracker {
  private landmarker: FaceLandmarker | null = null
  private last: FaceReading[] = []
  private lastVideoTime = -1
  status: TrackerStatus = 'off'

  /** Load the model. Safe to call twice; failure is reported, never thrown, so
   *  the booth falls back to hand-placed props instead of breaking. */
  async load(): Promise<void> {
    if (this.landmarker || this.status === 'loading') return
    this.status = 'loading'
    try {
      const vision = await import('@mediapipe/tasks-vision')
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL)
      this.landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numFaces: MAX_FACES,
      })
      this.status = 'ready'
    } catch {
      this.landmarker = null
      this.status = 'unavailable'
    }
  }

  close() {
    this.landmarker?.close()
    this.landmarker = null
    this.last = []
    this.status = 'off'
  }

  /** Read the current frame. Returns every face seen, smoothed, or an empty
   *  array if there is nobody there. Cheap to call every frame: a video whose
   *  time has not moved is skipped, and the previous reading returned instead. */
  read(video: HTMLVideoElement, now: number): FaceReading[] {
    if (!this.landmarker || !video.videoWidth) return this.last
    if (video.currentTime === this.lastVideoTime) return this.last
    this.lastVideoTime = video.currentTime

    let result
    try {
      result = this.landmarker.detectForVideo(video, now)
    } catch {
      return this.last
    }

    const meshes = result.faceLandmarks ?? []
    const fresh: FaceReading[] = []
    for (const mesh of meshes) {
      if (!mesh || mesh.length <= LM.earRight) continue
      fresh.push(readMesh(mesh, now))
    }

    // Match each fresh face to the nearest previous one so smoothing follows a
    // person rather than a slot: the detector's ordering is not stable, and
    // easing face 0 towards whoever happens to be first this frame would drag
    // one person's prop across the plate towards another's head.
    const previous = this.last
    this.last = fresh.map((face) => {
      let best: FaceReading | null = null
      let bestDistance = SAME_FACE
      for (const old of previous) {
        const d = distance(old.eyes, face.eyes)
        if (d < bestDistance) {
          bestDistance = d
          best = old
        }
      }
      return best ? smoothed(best, face) : face
    })
    return this.last
  }

  /** The last faces, if the reading is recent enough to still be trusted. A
   *  blink or a turned head should not drop the hat; leaving the frame should. */
  recent(now: number, withinMs = 500): FaceReading[] {
    const at = this.last[0]?.at
    if (at === undefined) return []
    return now - at <= withinMs ? this.last : []
  }
}

function readMesh(mesh: NormalizedLandmark[], now: number): FaceReading {
  // The mesh names sides from the subject's point of view, and the lens
  // mirrors the picture — so the subject's right eye is the one on the left
  // of the screen. Sort by x rather than trusting the labels: reading the
  // tilt from the wrong pair puts every prop upside down (and sends the
  // offsets the wrong way, which is how it shows up).
  const eyeA = midpoint(mirrored(mesh[LM.eyeLeftOuter]), mirrored(mesh[LM.eyeLeftInner]))
  const eyeB = midpoint(mirrored(mesh[LM.eyeRightOuter]), mirrored(mesh[LM.eyeRightInner]))
  const eyeLeft = eyeA.x <= eyeB.x ? eyeA : eyeB
  const eyeRight = eyeA.x <= eyeB.x ? eyeB : eyeA

  const cheekA = mirrored(mesh[LM.cheekLeft])
  const cheekB = mirrored(mesh[LM.cheekRight])
  const earA = mirrored(mesh[LM.earLeft])
  const earB = mirrored(mesh[LM.earRight])

  return {
    eyes: midpoint(eyeLeft, eyeRight),
    eyeSpan: distance(eyeLeft, eyeRight),
    nose: mirrored(mesh[LM.noseTip]),
    chin: mirrored(mesh[LM.chin]),
    forehead: mirrored(mesh[LM.forehead]),
    earLeft: earA.x <= earB.x ? earA : earB,
    earRight: earA.x <= earB.x ? earB : earA,
    faceWidth: distance(cheekA, cheekB),
    roll: Math.atan2(eyeRight.y - eyeLeft.y, eyeRight.x - eyeLeft.x),
    at: now,
  }
}
