# The site's motion and vector UI (Phase 9 remodel)

fowlex.com shows Fowlex itself: its own screens, drawn as vector UI, acting out real jobs as the page
scrolls. Lines draw, numbers count, cards rise, a button sinks under a finger. No 3D is modelled for
it; the made-for-us 3D (9.6–9.12) stays only until R2 and R4 replace it.

## Rules

- **The markup is the finished state.** Every animation plays _toward_ what the page already shows
  (`from` tweens). With no script, reduced motion, Data Saver or Lite mode (level 0, `moves()` in
  `src/lib/site/motion.ts`) the visitor sees the end picture and GSAP is never downloaded.
- **Every move is a real action in Fowlex**, with numbers from the app's own rules
  (`src/lib/site/kit-data.ts`: a batch on Ross 308's curve, money through `chargesFor`). Nothing only
  decorative.
- **One timing scale** (`MOTION`): `fast` 160 ms for answers to a tap or hover, `calm` 320 ms for
  arrivals, `scene` 0.9 s for a short scene, `stagger` 60 ms between items; ease `power3.out`. Only
  transform and opacity move (and SVG stroke for drawing); nothing waits for an animation.
- **Scroll draws, touch answers.** Long stories are scrubbed by scroll (`useScrub`); short scenes play
  once in view and again on a tap (`usePlay`).
- **One bold moment per section**, everything around it calm.

## Pieces

- `src/components/site/motion/`: `loadGsap()` (GSAP, ScrollTrigger, DrawSVG, MorphSVG, SplitText and
  Flip, loaded on first need, registered once), `useMoves`, `useScrub(root, build, { start, end })`,
  `usePlay(root, build)` (returns `replay`), and the moves: `draw` (`data-draw` paths), `rise`
  (`data-rise` parts), `count` (`data-tick` numbers, with `data-from`, `data-to`, `data-format`:
  `int`, `naira` from kobo, `kg`, `pct`) and `press` (`data-press`).
- `src/components/site/ui-kit/`: `Phone` and `Laptop` (sized in em: `--vk-size` scales the whole
  device; each is a picture to screen readers, named by its label), the app's `TopBar`, `TabBar` and
  `Sidebar`, and the screens: `LogStep`, `BatchCard`, `SellNow`, `InvoiceCard`, `WalletCard`,
  `StockGauge`, `ProfitChart`, `MetricCard`, with `Tick` for any counted number. Styles are the
  "Vector UI kit" block in `src/app/site/site.css` (`.vk-` classes, the app's colours).
- The kit page, `/dev/motion-kit` on a `site.` host (development and previews only, like look-dev):
  every screen playing, Play to replay, and a laptop scrubbed by scroll. `?level=0` shows it still.

## Art from outside

Only open sources free for commercial use, each file listed with its licence in
`public/marketing/CREDITS.md` before it ships: people from Open Peeps (CC0) when a section needs them,
Lucide icons (ISC, already the app's), LottieFiles loops only where that file's licence allows, and 3D
models only where a section truly needs one, from CC0 libraries (Kenney, Quaternius, Poly Pizza).
