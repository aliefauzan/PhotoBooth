# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev                              # Vite dev server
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

### Plate aspect is a session-wide property

A booth session is shot at one `PlateAspect` (`4:5 | 3:4 | 4:3 | 16:9`). The booth reports it through
`onCaptured(dataUrls, plateAspect)`, `App` stores it on `StripConfig.plateAspect`, and every geometry
call takes it as a **required** argument: `photoHeight(aspect)`, `photoRect(i, aspect)`,
`stripHeight(n, aspect)`, `captionY(n, aspect)`. The plate is always the full `STRIP.photoWidth`; only
its height moves, so the strip stays 840 units wide whatever you shoot.

The argument is required on purpose. An earlier version defaulted it, and `EditorView` and
`ResultView` silently kept rendering at 4:5 while everything else followed the session. Do not
reintroduce a default.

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

`<StripPreview>` always draws at 840 × `stripHeight(n, aspect)`. Parents scale it with CSS
`transform: scale(s)` inside a wrapper sized `840*s × stripHeight*s`. Pointer coordinates coming off
stickers are already in natural units, but drag deltas must be divided by the scale the parent applied
— see the hit-testing and drag handlers in `EditorView.tsx`.

### The booth lens is a real strip cell

`BoothView` does not draw its own camera chrome. It renders one strip cell using `photoRect`,
`FrameShape` and `frameClip` — the same three calls `StripPreview` makes — with the live `<video>`
clipped into the plate. The camera is requested at exactly the plate ratio, so the lens is a true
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
