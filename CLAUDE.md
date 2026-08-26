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

### geometry.ts is the single source of truth

`src/engine/geometry.ts` owns every number that describes a strip. Two independent renderers consume
it and must agree pixel for pixel:

- `src/components/StripPreview.tsx` — the on-screen SVG
- `src/engine/compose.ts` — `renderStrip()`, the canvas painter behind the PNG download

If the downloaded PNG stops matching the screen, the divergence is in one of those two files or in
`frames.tsx`, never in a magic number. Any new geometry constant or derived shape belongs in
`geometry.ts` so both renderers pick it up.

### Every geometry call takes the whole grid

`StripGrid` (`{ slots, columns, aspect }`) is the argument every layout function wants:
`stripHeight(grid)`, `photoRect(i, grid)`, `captionY(grid)`, `stripSizeLabel(grid)`, plus
`cellWidth(columns)` and `photoHeight(aspect, columns)`. `columns` is what turns a ribbon into a
contact sheet: one column keeps the 728-unit plate the booth always had, two or three split the width
after the gaps and centre the block. Rows follow from `slots / columns`. The strip stays 840 units
wide in every case, so the export, the preview and the printed size label all keep agreeing.

Do not reintroduce single-value overloads of these functions. The old two-argument
`photoRect(i, aspect)` is exactly the kind of half-read that let `EditorView` lay a sheet out as a
ribbon for one render.

### Plate aspect is a session-wide property

A booth session is shot at one `PlateAspect` (`4:5 | 3:4 | 4:3 | 16:9`). The booth reports it through
`onCaptured(dataUrls, plateAspect)`, `App` stores it on `StripConfig.plateAspect`, and it rides on
every `StripGrid`. The plate is always the full cell width; only its height moves.

The argument is required on purpose. An earlier version defaulted it, and `EditorView` and
`ResultView` silently kept rendering at 4:5 while everything else followed the session. Do not
reintroduce a default.

### The roll is shot first; the layout is chosen after

`Phase` runs `landing → booth → editor → result`. The booth shoots a **roll** — 4 to 8 plates
(`ROLL_MIN`/`ROLL_MAX` in `src/engine/layout.ts`, picked in the booth toolbar), all at one
`PlateAspect` — and hands the whole thing to `App`, which keeps it in `roll` state. The strip never
owns pixels: each `Shot` carries `sourceIndex`, an index into that roll, and `dataUrl` is just a copy
of `roll[sourceIndex]`.

`LAYOUTS` in `src/engine/catalog.ts` is then a *rearrangement*, not a session mode: a layout says how
many slots the strip has, **how many columns they sit in**, what frame they wear and what paper they
print on. It cannot pick the plate shape — the camera already did that. `LayoutPicker` splits the
catalog into two shelves on `columns === 1` (Ribbons) and `columns > 1` (Sheets); a new layout is one
entry in `LAYOUTS` and lands on the right shelf by itself. `src/engine/layout.ts` owns the two operations:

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

### Two previews on one page means id collisions

`StripPreview` and `FrameShape` mint SVG `clipPath`/`mask` ids from slot ids and seeds, and those
repeat across previews (slot ids deliberately survive a layout swap). Duplicate ids all resolve to
whichever element rendered first — that is how a medallion card once cropped itself square. Both
components prefix their ids with `useId()`; keep any new `<defs>` id namespaced the same way.

### Paper stock is part of the strip, not the page behind it

`PaperTone` / `PAPERS` in `geometry.ts` hold the ground, speckle and caption ink for each stock.
`StripPreview` paints `PAPERS[config.paper].bg` as a full-strip `<rect>` and `compose.ts` fills the
same colour before its speckle, so a dark strip on screen downloads dark. An empty slot gets the same
`EMPTY_SLOT_ALPHA` wash in both renderers. Never let a parent `div`'s background stand in for the
strip's ground — the PNG has no parent.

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

### Adding a frame style touches five places

`frameClip()` in `src/engine/frames.tsx` returns a discriminated union with three shapes —
`{kind:'rect'}`, `{kind:'circle'}`, `{kind:'path', d}` — and the crop is implemented twice, once in
SVG and once on canvas. A new frame style needs:

1. `FrameStyle` in `src/engine/types.ts`, and an entry in `FRAMES` in `src/engine/catalog.ts`
2. A `FrameShape` case and a `frameClip` branch in `src/engine/frames.tsx`
3. A `drawFrameBacking` case **and** a `clipPhoto` branch in `src/engine/compose.ts` (canvas
   re-implements the clip; it does not call `frameClip`)
4. The SVG clip consumers, if the new frame needs a `kind` they do not already handle:
   `StripPreview.tsx`, `BoothView.tsx`, `FramePreview.tsx`

Shapes shared between SVG and canvas (`archPath`, `tornEdge`, `perforationPoints`) live in
`geometry.ts`; canvas turns path strings into `new Path2D(d)`.

### tsconfig is not strict — the compiler will not catch union drift

`tsconfig.app.json` has no `"strict"`. Adding a variant to `frameClip`'s return type and then reading
`clip.x` on a branch that can now be the path variant compiles cleanly and fails at runtime. `noUnusedLocals`,
`noUnusedParameters` and arity errors are still caught; property-level narrowing is not. Grep the
consumers by hand when you change a union. (`AGENT-BRIEF.md` claims strict mode; it is wrong.)

### Sticker coordinates are fractions, not pixels

`StickerPlacement` stores `x`/`y` as fractions of the photo box and `scale` as a fraction of photo
width, so placements survive a plate-aspect change and the preview and the export can never disagree
about pixel sizes.

### StripPreview renders at natural size

`<StripPreview>` always draws at 840 × `stripHeight(grid)`. Parents scale it with CSS
`transform: scale(s)` inside a wrapper sized `840*s × stripHeight*s`. Pointer coordinates coming off
stickers are already in natural units, but drag deltas must be divided by the scale the parent applied
— see the hit-testing and drag handlers in `EditorView.tsx`.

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

### The booth lens is a real strip cell

`BoothView` does not draw its own camera chrome. It renders one strip cell using `photoRect`,
`FrameShape` and `frameClip` — the same three calls `StripPreview` makes — with the live `<video>`
clipped into the plate. Its grid is always `{ slots: 1, columns: 1, aspect }`: the booth shoots one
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
