# Paper Booth — builder brief

Photobooth web app. Vite + React 19 + TypeScript (strict) + Tailwind v4.
Design language: vintage expedition editorial on aged paper. Fun, warm, analog.
NEVER: pure black, neon, glassmorphism, purple gradients, emojis in UI, shadows
for elevation (tone contrast instead), Inter/Roboto.

## Theme tokens (Tailwind classes ready)

Colors: `paper #FDF2DE` `parchment #F4EADD` `seal #6E2D26` `chestnut #6E3B26`
`ink #1D1D1D` `umber #58453E` `track #C3BAAB` `ring #8F8B88`
`expedition #B44934` `gilt #E0B341`.
Use as `bg-paper text-ink border-ring bg-seal` etc.
Fonts: `font-display` = Fraunces serif (headlines), `font-body` = Outfit.
CSS animation helpers available globally: `.booth-flash`, `.seal-stamp`,
`.confetti-bit`.

## Shared components

`src/components/ui.tsx`
- `<PillButton variant="primary|ghost|danger">` (rounded-full pill, min tap 44px)
- `<Eyebrow>` tiny uppercase letterspaced label
- `<PaperPanel>` parchment card, square-ish corners, hairline umber border
- `<Display>` h1 Fraunces

`src/components/StripPreview.tsx`
- `<StripPreview config selectedStickerId? onStickerPointerDown?(e, shotIndex, stickerId)>`
- Renders the strip at NATURAL size: width 840px, height `stripHeight(n)`.
  Parent MUST scale it down with CSS `transform: scale(s)` inside a wrapper of
  size `840*s × stripHeight(n)*s` (measure wrapper or pass fixed scale).
  Pointer coordinates from stickers are in natural units already (the event
  target is the img), but drag deltas must be divided by the scale you applied.

## Engine API

`src/engine/types.ts` — `FrameStyle 'stamp'|'torn'|'medallion'|'plaque'`,
`StickerPlacement {id,src,x,y,scale,rotation}` (x fraction of photo width,
y fraction of photo HEIGHT, scale = width as fraction of photo width,
rotation degrees), `Shot {id,dataUrl:string|null,frameStyle,stickers}`,
`StripConfig {shots,caption}`.

`src/engine/catalog.ts` — `STICKERS: {id,src,label}[]` (21 die-cut PNGs),
`FRAMES: {id,label}[]`.

`src/engine/compose.ts` — `renderStrip(config): Promise<HTMLCanvasElement>`
(full export renderer).

`src/engine/geometry.ts` — `STRIP` constants, `stripHeight(n)`, `photoRect(i)`,
`PALETTE`.

`src/hooks/useCamera.ts` — `useCamera()` → `{videoRef, status:'idle'|'starting'|'live'|'denied'|'unavailable', start(), stop(), capture(): string|null}`.
`capture()` mirrors the frame and cover-crops to 960×1200 (4:5). Attach
`videoRef` to a `<video autoPlay muted playsInline>` that is ALWAYS rendered
(possibly hidden) while status is not idle.

## Assets

`public/assets/stickers/sticker-*.png` (via STICKERS catalog),
`public/assets/seals/wax-seal.png`, `quest-seal.png`, `trip-emblem.png`,
`badge-seal-gold.png`, `badge-seal-crimson.png`,
`public/assets/paper/home-ground.png`, `journal-card-paper.png`, `quest-parchment.png`,
`public/assets/ornaments/story-divider.png`, `history-ornament.png`, `history-torn.png`.

## Rules

- TypeScript strict; no new dependencies; no `any`.
- Tailwind utility classes only for styling; inline `style` only for computed
  transforms/sizes.
- Every button min-height 44px (`min-h-11`).
- Copy tone: playful museum-postcard English ("Strike a pose, lick a stamp.").
- Write ONLY the file(s) your task names. Do not edit engine/components/App.
