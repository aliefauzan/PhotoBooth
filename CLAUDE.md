# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev                              # Vite dev server (binds the LAN — see the QR handoff)
pnpm build                            # tsc -b && vite build
pnpm lint                             # oxlint
npx tsc -p tsconfig.app.json --noEmit # type check alone, no build
```

There is no test runner in this project — no vitest, jest, or playwright. Verification is done by
building, linting, and driving the app in a browser.

## Architecture

Paper Booth is a photobooth web app: Vite + React 19 + TypeScript + Tailwind v4. No router, no state
library, no backend. `App.tsx` holds a `Phase` (`landing → booth → editor → result`) and a single
`StripConfig`, and threads both through the four views in `src/views/`.

### The frame artwork owns the layout

`src/engine/layouts.ts` is the single source of truth for what a strip looks like. Each of the five
layouts is one PNG in `public/assets/layouts` — designed outside this repo — and the code reads the
photo windows *out of the art* rather than storing coordinates that would drift the moment the art is
redrawn.

The windows arrived painted rather than transparent (a design tool flattened its checkerboard into the
export), so `prepareFrame` floods every window pixel — already-transparent, flattened checkerboard, or
a flat colour a layout declares via `windowColor` — records their bounding boxes, and erases them from
a working copy of the artwork. Regions that touch the sheet's edge are the art's own margin, not
windows, and are ignored. The result is cached per layout; the pass reads every pixel of a
1700-pixel-tall PNG, which is fine once and wasteful per render.

Adding a layout is one entry in `FRAME_LAYOUTS` plus the PNG. Do not hand-measure window rectangles.

A window may also be *fully transparent* rather than checkerboard — both read as a window. That is
what `tools/stamp-trio.swift` punches when it builds `stamp-trio` (three plates) out of `stamp` (one):
the sheet is made taller by repeating a band of its own perforated border, the old checkerboard is
painted back to paper, and three windows are cut into the result. Nothing about the stamp is redrawn.
Four things in that script are load-bearing, and each of them was a bug first:

- **The repeated band is a whole number of tooth pitches**, found by autocorrelating each row's
  signature. The pitch here is ~104.7px — *not* a whole number — so one tooth never repeats cleanly
  and three (314px) do. Prefer the shortest "good enough" period and the teeth come out as square nubs.
- **The band must clear the wax seal**, or the stamp is printed wearing a ladder of seals. The seal is
  found by its redness; "anything that is not paper" finds the window's own antialiased border on the
  first row and puts the seal 700px too high.
- **The windows are punched inside the *flooded* window box, inset**, not inside the checkerboard's
  bounding box. The perforation notches bite past the checkerboard's right edge, so a window cut to
  the full box leaks into the sheet's transparent margin through a notch — and `detect` throws away
  every region that reaches the edge, leaving a frame with no windows at all.
- **The paper the checkerboard is repainted with must not itself read as a window.** The averaged
  cream came out (237,233,228): a spread of 9, one short of `CHECKER_MAX_SPREAD`. Same symptom, same
  cause — one region, no windows.

Re-cut it with:

```bash
swiftc -O tools/stamp-trio.swift -o /tmp/stamp-trio
/tmp/stamp-trio public/assets/layouts/stamp.png public/assets/layouts/stamp-trio.png
```

### The strip comes out of a camera before anyone downloads it

`Phase` runs `landing → booth → editor → developing → result`. `DevelopView` is that middle beat: the
camera artwork with the finished strip sliding out of its film slot. Two things keep it honest — the
strip is a real `StripPreview`, not a picture of one, and the page asks nothing: it advances itself
after the eject, and a tap only skips ahead.

The camera art is a studio photograph on white, so `src/engine/cutout.ts` floods the backdrop away
from the *edges of the sheet inward* — never from the middle — which spares the camera's own cream
body even though it is nearly as bright as the backdrop, then softens the antialiased rim so no white
fringe survives, and finally **trims the canvas to the artwork's bounding box**. The trim is load-
bearing: `SLOT` is a fraction of the camera, so 100px of leftover margin around the subject silently
pushes the slot off the slot. The camera's aspect is read off the trimmed canvas for the same reason —
the source bitmap is 3:2, the camera in it is not. Same shape of trick, and the same caching, as the
frame windows in `layouts.ts`.

Three rules make the eject read as an eject:

- **The strip is clipped to the slot, not to the camera's silhouette.** Its window begins on the slot
  line and the print is drawn *over* the camera's front lip, which is where a print that has just been
  pushed out actually is. Park the strip behind the whole camera instead and it surfaces below the
  body, well south of the opening it supposedly came from.
- **Positions are pixels, not percentages, and the animation owns `transform` alone.** Centring with
  Tailwind's `-translate-x-1/2` while the keyframes animate `transform` puts the strip half its own
  width to the left of the camera: in Tailwind v4 that utility sets the CSS `translate` property, and
  `translate` and `transform` compose. Centring here is arithmetic; `strip-eject` only moves y.
- **The chrome is measured, not assumed.** The camera's width is solved from the height left over
  after the heading and the button, and the heading wraps to two lines on a narrow window — a constant
  guess leaves the strip hanging off the bottom of the screen.
- **It steps, once per plate.** One eased glide reads as a card being pulled; a print being *fed*
  moves in shoves with a beat of stillness between, because a motor advances it a frame at a time. The
  step count is `config.shots.length + 1` — the plates, plus one to clear the strip's own footer — so
  the animation is built with the Web Animations API rather than CSS: keyframes cannot count the shots.
  Each step is a shove followed by *two keyframes at the same position*, which is what makes the pause;
  a `steps()` easing would teleport instead of shove. The feed aims at `FEED_TARGET_MS` overall and
  then clamps per step, so a one-plate stamp still takes 2.7s and a four-plate gallery 4.2s.

### One painter, two callers

`src/engine/paint.ts` draws a strip and nothing else does. `StripPreview` runs it on a canvas on
screen; `renderStrip` runs it on an offscreen canvas for the PNG. The order is what makes the frames
work:

1. photos, cover-cropped into their window boxes;
2. the frame art on top, which trims every photo to its real window shape (that is how the oval
   lockets crop) and hides the overflow;
3. stickers last, above the art, because they are stuck on the finished print.

The canvas is always the artwork's own pixel size, so the download is the art at full resolution.
`StripPreview` reports that size through `onReady` — callers that need to fit the strip on screen
(the result screen, the layout cards) size themselves from it rather than assuming an aspect.

### Sticker coordinates are fractions of their window

`StickerPlacement` stores `x`/`y` as fractions of the photo window and `scale` as a fraction of its
width, so a sticker keeps its place when the frame changes. Stickers are painted into the canvas, so
the editor hit-tests them by hand — see `stickerAt` in `EditorView`, which normalises x against y
because a fraction of a tall strip is not the same length in both axes.

The selected sticker also carries two handles on the strip — a corner to size it and a stalk above it
to tilt it — and `DragState.mode` says which of the three gestures is running. Both handles measure
the pointer's distance and angle from the sticker's *centre*, which does not move during either
gesture, and apply the change since the grab (`DragState.from`): read absolutely instead and the
sticker jumps to meet the cursor on the first pixel of movement. The handle box takes its height from
an invisible copy of the sticker art rather than from a ratio stored beside it, so it cannot disagree
with what `paintStickers` drew — and its offsets are plain CSS, because a `-translate-x-1/2` utility
would compose with the box's own `rotate` exactly as it did in `DevelopView`. The tilt slider spans
the full turn the handle can reach, and `wrapAngle` keeps the number in (-180, 180].

### The booth hands itself over

`Phase` runs `landing → booth → editor → result`. The booth shoots a **roll** — 4 to 8 plates
(`ROLL_MIN`/`ROLL_MAX` in `src/engine/layout.ts`, picked in the booth toolbar), all at one
`PlateAspect` — and when the last plate lands it stops the camera and calls `onCaptured` itself, one
beat later. There is no review step and no Done button: which plates make the strip is the editor's
question, and asking it twice was the old flow's mistake. The strip never
owns pixels: each `Shot` carries `sourceIndex`, an index into that roll, and `dataUrl` is just a copy
of `roll[sourceIndex]`.

Choosing a frame is then a *rearrangement*, not a session mode: `applyLayout` keeps every photo
assignment and sticker that still has a slot and fills the rest from unused plates. The editor is
three columns — the roll on the left, the strip in the middle, the frame and stickers on the right. `src/engine/layout.ts` owns the two operations:

- `applyLayout(config, layout, roll)` — keeps every plate assignment, sticker and slot id that still
  has a slot, then fills new slots from unused roll plates in order. Switching layouts is lossless
  and reversible.
- `setSlotPhoto(config, slot, rollIndex, roll)` — swaps if that plate is already on the strip, so one
  photo can never appear twice.

Both live in the editor's `layout` and `photos` tabs (`EditorView`, `components/LayoutPicker.tsx`).
Adding a layout is one entry in `LAYOUTS`; the picker renders it with the real `StripPreview`.

### Small renderings read thumbnails, never the roll

`src/engine/thumbs.ts` downscales the roll once per session. The contact sheet and the nine layout
cards use those; the strip preview and `renderStrip()` use the originals. Painting full-size plates
into every card costs hundreds of megabytes of decoded bitmap — if you add another small rendering of
the roll, feed it `thumbs`, not `roll`.

### The counter wall is localStorage, and only localStorage

`src/engine/history.ts` keeps up to eight finished strips — a ~14 KB JPEG thumbnail each, plus
caption, layout name, plate count and timestamp — under `paper-booth.wall.v1`. `ResultView` writes one
entry per visit (guarded by a ref, so retrying the QR does not pin the same strip twice), and
`LandingView` reads the wall on mount and shows `StripWall`, the testimonial slider, when it is not
empty.

Three rules hold this together: the wall never leaves the device (no upload, no account, and the
slider carries its own "clear" button); writes degrade rather than throw, dropping the oldest entries
until the quota accepts them; and reads treat anything unparseable as an empty wall, because a corrupt
entry must never keep the front door from rendering.

### The QR handoff needs the dev server

A QR holds a couple of kilobytes; a strip PNG is megabytes — so the QR on the result screen carries a
**URL**, not the picture. `vite-plugins/strip-host.ts` is a dev/preview-only middleware that keeps an
in-memory locker:

- `POST /api/strip` (raw PNG body) → `{ id, url, expiresInMs }`, where `url` uses the machine's LAN
  IPv4, never `localhost` (a phone cannot dial that)
- `GET /s/:id` → a small pickup page with the strip and a save button
- `GET /s/:id.png` → the PNG itself

Strips live 30 minutes, capped at 24, and vanish on restart — a booth session should not outlive
itself. `vite.config.ts` sets `server.host: true` for the same reason: the phone has to reach this
machine. That does expose the dev server to the local network while it runs.

The client half is `src/engine/handoff.ts` (`publishStrip`), called on mount by `ResultView`. A static
build has no locker, so the POST falls through to the SPA and returns HTML — the content-type check
turns that into `HandoffUnavailable` and the panel says so instead of drawing a dead QR. If this app
ever gets a real backend, `stash()` is the one function to repoint.

### tsconfig is not strict — the compiler will not catch union drift

`tsconfig.app.json` has no `"strict"`. Adding a variant to `frameClip`'s return type and then reading
`clip.x` on a branch that can now be the path variant compiles cleanly and fails at runtime. `noUnusedLocals`,
`noUnusedParameters` and arity errors are still caught; property-level narrowing is not. Grep the
consumers by hand when you change a union. (`AGENT-BRIEF.md` claims strict mode; it is wrong.)

### Effects are one painter, not a CSS filter on a video

`src/engine/effects.ts` owns every effect, and `drawEffect(ctx, source, w, h, effect)` is the only
thing that paints a camera frame anywhere in the app: the lens canvas in `BoothView`, the twelve live
thumbnails in `EffectsPanel`, and the plate `useCamera.capture` writes. `capture(w, h, paint)` takes
the painter as an argument for exactly that reason — the booth hands in the painter its lens is
already running, so a plate can never come out plainer than what was on screen. The effect is baked
into the captured PNG; nothing downstream (editor, export, wall) knows an effect happened.

Two families, no models to download:

- **colour** — a `ctx.filter` string. Avoid `blur()`: it samples past the edge of the frame and leaves
  the border semi-transparent, which on a strip means paper showing through the plate.
- **geometry** — the frame redrawn as concentric rings or horizontal bands, each at its own scale,
  rotation or mirroring. Rings that scale *down* or rotate read pixels from further out than the ring
  they fill, so `whirlpool` and `pinhead` render onto a scratch sheet 1.2x larger than the target and
  crop back; without that margin the corners come out empty. Ring count comes from `steps(h)`, so a
  thumbnail stays cheap and a plate stays smooth.

Adding an effect is one entry in `EFFECTS` (plus a `Warp` case if it is geometric). Check the result
for transparent pixels at capture size before shipping it — that is the failure mode every one of
these bugs took.

### Props are cut-out photographs, and they follow every face

`src/engine/props.ts` holds the live props. Each one is a single RGBA PNG in `public/assets/props` —
`gebogan` (the offering tower), `gelungan` (the gilt dancer's crown), `pith-helmet`, `melati` (a
frangipani) and `udeng` (the batik headcloth). Everything but the flower hangs off the forehead; the
flower hangs off an ear. `paintProps` runs right after `drawEffect` in the lens loop and in the shutter's
painter, so the crown lands where it looked like it landed and is baked into the captured PNG.

The drawer is a rack of the props themselves, not live thumbnails: six cameras running at once is a
lot of work to answer a question the walker has not asked yet, and a thumbnail of your own face
wearing a stamp-sized hat says less about the hat than a picture of the hat does. Pick one there; the
lens behind the drawer is the preview, and it is already running. Nothing sizes a prop by hand either
— every prop is measured in head widths, so it fits whoever is in front of the lens; the size slider
appears only when the tracker cannot find a face at all.

**The art arrives already cut out.** A photographed prop comes with a background, and a background is
exactly what a prop must not have, so `tools/cutout-prop.swift` does it once, outside the app: Vision
lifts the subject, the sheet is trimmed to the artwork's own bounding box, and the result is written
as RGBA. Trimming is not cosmetic — every attachment number is a fraction of the art's box, so a
margin left around the subject would silently shift the prop. Re-cut with:

```bash
swiftc -O tools/cutout-prop.swift -o /tmp/cutout && /tmp/cutout in.png public/assets/props/name.png 800
```

800px is the long edge on purpose: a plate is captured 819 wide, and the widest prop covers about half
of it, so more pixels are only more megabytes. The aspect is read out of the loaded image rather than
stored beside it, so re-cutting a prop can never leave the two disagreeing — and nothing is painted
until the image decodes, because half a hat is worse than no hat for the frame it takes.

`src/engine/face.ts` wraps MediaPipe's face landmarker. It reads a *crowd*: `numFaces` is `MAX_FACES`
(5) and `read` returns an array, so a pair leaning into the lens both get crowned — a booth is rarely
one person, and a prop on only the first head found is worse than no prop at all. Between frames each
fresh face is matched to the nearest previous one before smoothing, because the detector's ordering is
not stable and easing "face 0" towards whoever is first this frame drags one person's prop across the
plate towards another's head.

It is loaded lazily — the first time the props drawer opens or a prop is worn, never on the way into
the booth — because the model is 3.7 MB (`public/models/face_landmarker.task`, committed so a clone
works offline; the wasm runtime comes from a CDN, since vendoring it costs 35 MB). Readings are
mirrored to match the lens, measured in frame fractions so one reading serves the 560-pixel lens and
the 1092-pixel plate, and smoothed, because raw landmarks jitter and the shutter would freeze one bad
frame.

Each prop declares a `FaceAttachment`: which feature it hangs off (`forehead` / `eyes` / `nose` /
`chin` / `ear`), how wide it is in head widths, which fraction down its own art lands on that point,
and nudges along the head's own axes (`offsetY` down, `offsetX` outward — how the frangipani clears
the ear it is tucked behind). The prop then turns with the head's roll. **The `forehead` landmark sits
at the hairline, not at the crown** — the skull keeps going about 0.4 head widths above it — so a
thing that rests *on top* of the head takes a negative `offsetY`: that is why the gebogan's is −0.42
while every hat's is near zero. When no face is found — no
model, no light, nobody there — `manualDraw` puts it at its `home` spot on the plate and the walker
drags it, so props still work without the tracker.

Two things to know before touching this. **The mesh labels sides from the subject's point of view and
the lens mirrors the picture**, so `face.ts` sorts the two eyes (and the two ears) by screen x instead
of trusting the labels; reading the tilt from the wrong pair yields roll ≈ π, which turns every prop
upside down and sends its offsets the wrong way. And **anchor numbers are calibrated against the
photograph, not anatomy** — the gebogan's tray sits at 0.99 down its own art because the tray is what
stands on the head, and `widthOfFace` is above 2 for the crown and the headcloth because only the
middle of those pictures actually wraps a head. Re-tune the attachment whenever you re-cut a prop.

### The booth lens is its own thing

`BoothView` renders one plate using `plateRect`, `FrameShape` and `frameClip` from `frames.tsx`, with
the live `<video>` clipped into it. Those frame styles are *the lens's own chrome* now — the printed
strip wears the artwork from `layouts.ts` instead, and the editor has no frame picker. Its grid is always `{ slots: 1, columns: 1, aspect }`: the booth shoots one
full-width plate whatever grid the strip is arranged in later, and the lens wears a neutral `stamp`
frame because no layout exists yet. The camera is requested at exactly the plate ratio, so the lens is a true
preview of what lands in the editor. Keep it that way when changing the booth.

## Design language

Vintage expedition editorial on aged paper: warm, analog, playful. Tokens are defined in
`src/index.css` under `@theme` and mirrored for the canvas painter in `geometry.ts`'s `PALETTE` —
change one and change the other.

- Colors: `paper` `parchment` `seal` `chestnut` `ink` `umber` `track` `ring` `expedition` `gilt`
- Fonts: `font-display` (Fraunces) for headlines, `font-body` (Outfit)
- Global animation helpers: `.booth-flash`, `.seal-stamp`, `.plate-land`, `.strip-drop`, `.confetti-bit`
  — all disabled under `prefers-reduced-motion`
- Shared chrome in `src/components/ui.tsx`: `PillButton`, `Eyebrow`, `PaperPanel`, `Display`

Never: pure black, neon, glassmorphism, purple gradients, emojis in UI, Inter/Roboto. Prefer tone
contrast over shadows for elevation. Every interactive control is at least 44px tall (`min-h-11`).
Copy tone is playful museum-postcard English ("Strike a pose, lick a stamp.").

Art assets live in `public/assets/` (`stickers/`, `seals/`, `paper/`, `ornaments/`, `frames/`).
Stickers are reached through `STICKERS` in `src/engine/catalog.ts` rather than by path.

## Note on AGENT-BRIEF.md

`AGENT-BRIEF.md` is the original build brief and has drifted. Its design language and asset sections
still hold; its API section predates plate aspects, the `arch` frame, and the required geometry
arguments, and it claims TypeScript strict mode. Treat this file as the current reference.
