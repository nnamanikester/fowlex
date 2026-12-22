# The site's motion and vector UI (Phase 9 remodel)

fowlex.com shows Fowlex itself: its own screens, drawn as vector UI, acting out real jobs as the page
scrolls. Lines draw, numbers count, cards rise, a button sinks under a finger. No 3D is modelled for
it; the made-for-us 3D (9.6–9.12) was removed in R9, with its models, scenes and Blender scripts.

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

- `src/components/site/motion/`: `loadGsap()` (GSAP, ScrollTrigger, DrawSVG and MotionPath, loaded on
  first need, registered once; add a plugin only when a section uses it), `useMoves`, `useScrub(root, build, { start, end })`,
  `usePlay(root, build)` (returns `replay`), and the moves: `draw` (`data-draw` paths), `rise`
  (`data-rise` parts), `count` (`data-tick` numbers, with `data-from`, `data-to`, `data-format`:
  `int`, `naira` from kobo, `kg`, `pct`) and `press` (`data-press`).
- `src/components/site/ui-kit/`: `Phone` and `Laptop` (sized in em: `--vk-size` scales the whole
  device; each is a picture to screen readers, named by its label), the app's `TopBar`, `TabBar` and
  `Sidebar`, and the screens: `LogStep`, `BatchCard`, `SellNow`, `InvoiceCard`, `WalletCard`,
  `StockGauge`, `ProfitChart`, `MetricCard`, with `Tick` for any counted number. Styles are the
  "Vector UI kit" block in `src/app/site/site.css` (`.vk-` classes, the app's colours).
- The kit page, `/dev/motion-kit` on a `site.` host (development and previews only, `workbenchAllowed`):
  every screen playing, Play to replay, and a laptop scrubbed by scroll. `?level=0` shows it still.

## Art from outside

Only open sources free for commercial use, each file listed with its licence in
`public/marketing/CREDITS.md` before it ships: people from Open Peeps (CC0) when a section needs them,
Lucide icons (ISC, already the app's), LottieFiles loops only where that file's licence allows, and 3D
models only where a section truly needs one, from CC0 libraries (Kenney, Quaternius, Poly Pizza).

## The hero (R2)

`src/components/site/hero/`: `HeroArt` draws the owner's laptop (sidebar, a banner, three figures,
income and costs) with Musa the farm hand's phone in front, a line between them, and who each is.
Finished, it shows the log saved and the overview moved by it (`heroLog()`: 3 deaths take live birds
from 2,889 to 2,886, 12 bags take the store from 180 to 168, feed a bird rises by 300 kg over the
flock). `HeroMotion` plays `buildHero`, scrubbed by scroll:

| Story time | What happens                                                                               |
| ---------- | ------------------------------------------------------------------------------------------ |
| 0–2.6      | "How many birds died today?" counts to 3; Next is pressed                                  |
| 2.7–5.2    | "How many bags of feed did they eat?" counts to 12; Save the log is pressed                |
| 5.3        | Today's log is saved                                                                       |
| 5.5–6.7    | the line runs from the phone to the laptop                                                 |
| 6.9–8.9    | "Musa logged House A" arrives; live birds, feed a bird and the store count; income redraws |
| then       | held finished for the last stretch of scroll                                               |

Wide screens (64rem and up) at level 1 or more: the hero section is 260svh with a sticky inside, the
story across it. Narrow: the art scrolls through the screen and the story runs from its top at 85%
of the screen (clamped to the page's top, since it's already in view) to its bottom at 25%. The art
is a container: both devices take their size from its width (`cqw`), so it scales as one picture; the
line's ends are in the art's own 1000 × 700 units.

## The pains and the tour (R3)

- **Pains** (`src/components/site/home/pains.tsx`): each card, as it scrolls in (`usePlay`, top at
  78%), draws a pen's two strokes through the problem in the farmer's words (DrawSVG), fades the
  quote, and brings in Fowlex's answer with a tick. The markup is the struck, answered state.
- **Tour** (`tour-art.tsx`, `tour-motion.tsx`): the six tabs stay radio buttons that work without
  script; each panel shows its job as a vector screen: two batches, the store gauge, Sell now with
  the invoice beside it, the wallet with its charges, the income figure and chart, the month's pay run
  (`PAYROLL`, each transfer charged by `chargesFor`). The open tab plays when the tour comes into view,
  and a tab plays again each time it's chosen (`buildScreen`: parts rise, numbers count, lines draw,
  the button is pressed, a card slides out).

## A day on the farm (R4)

`src/components/site/home/day-art.tsx` and `day-motion.tsx`, the path in `src/lib/site/day-arc.ts`.

- **The sky**: a strip with a gradient from sunrise to night, the sun's path as one dome (a Bézier in
  the strip's 1000 × 180 units), a mark for each hour above its column (`DAY_MARKS`: where the dome
  crosses each column's middle, and how far along its length that is), stars on the night side. It
  stays at the top (sticky) while the hours scroll under it, so the sun keeps pace with them.
- **The hours** (`DAY` in the home page): each is its person (Musa the farm hand, Ada the manager,
  Bisi in sales, you the owner) on their own phone doing their part: the daily log, the store gauge,
  Sell now, the overview.
- **By scroll** (`buildDay`, `useScrub` from the story's top at 75% to its bottom at 70%): the path
  draws and the sun travels it for the whole day (GSAP's MotionPath, now registered with the rest);
  as the sun reaches each mark, that hour's phone rises, its person slides in, its words follow and
  its numbers count; after the last hour the stars come out. Finished (no script, level 0): the
  whole day drawn, the sun set, every hour there.

## "Do it once" and your money (R5)

- **Do it once** (`src/components/site/home/chain-art.tsx`): one sale (200 birds to Harbour Grill at
  ₦8,000, `BIG_SALE`) on top; a line runs from it down a spine and branches to the four things it
  records, each a card with the home page's `CHAIN` words and its number moved by the sale: live birds
  2,880 → 2,680, the invoice for ₦1,600,000, ₦1,600,000 in the wallet (Paystack's ₦2,000 fee paid by
  the customer, from `chargesFor`), the month's income up by the sale. The lines are CSS bars scaled
  from their ends, so they fit any width.
- **Your money** (`money-art.tsx`): the wallet through one day (`WALLET_DAY`): the morning balance,
  Harbour Grill's ₦640,000 landing with each charge line, the balance rising, the feed mill paid with
  each charge line, the balance falling to what the finished card shows.
- Both scrubbed by scroll (`buildChain`, `buildMoney` in `flow-motion.tsx`); waiting cards are
  dimmed until their line arrives. Finished with no script.

## The farms and the plans (R6)

- **Made for the farm you run** (`src/components/site/home/farm-art.tsx`, `farm-motion.tsx`): each
  card has its farm in a few strokes: a house filling with birds, a tray filling with eggs, a chick
  climbing out of a cracked egg, three farms joined to one business. Each plays when its card comes
  into view and again on hover or focus (`buildFarm`: lines draw, parts pop in one after another).
- **The plans in brief** (`teaser-motion.tsx`): a Monthly | Yearly switch (two radio buttons and
  CSS, no script needed) with both prices and both sign-up links in the markup; choosing one rolls its
  prices in (`rollPrices`). The recommended plan sits lifted on a card, and rises into place as the
  plans come into view (`buildLift`).

## The feature pages' flows (R7)

Each `/features/<job>` page opens on its job in Fowlex's own screens (`src/components/site/features/`)
instead of a screenshot, played once in view and again on a tap:

- **Stock and feed**: Golden Feeds delivers 180 bags, the store fills from 0 to 180 (15 days), Musa
  logs the morning's 12 bags, the store falls to 168 (14 days).
- **Payments and the wallet**: the invoice shows Sent, then Paid; the wallet's day plays (R5's).
- **Broilers**: three houses join into Sunrise Poultry, then batch B-2026-06 is booked into House A.
- **Layers**: a day's eggs in trays of 30 and the laying rate. **Hatchery**: an incubator on day 18 of
  21, eggs set and fertile at candling (`LAYERS`, `HATCH`).
- **Sales, payroll, reports**: the tour's screens (R3).

Each flow is shown finished in the markup; numbers that move through several values (the store) step
from their own start each time, so a replay begins right.

## The other pages (R8)

Small, quick, never in the way; every page reads complete with no script.

- **Pricing** (`src/components/site/pages/compare-focus.tsx`): pointing at (or tapping, or tabbing to)
  a plan's column in the compare table highlights it, and the rows where it differs from the plan
  before it (`data-changed`, worked out on the server) stand out.
- **About** (`story-rail.tsx`): a rail beside "Why we built it" draws down as it's read, each
  paragraph coming up to full strength as the rail reaches it (scrubbed).
- **Security** (`withdraw-steps.tsx`): the locks every withdrawal passes (PIN, a code, your own bank
  account with its 48-hour wait, a second owner, the email when it's sent), joined by a line and ticked
  in order as the list comes into view, and again on a tap.
- **Contact** (`enquiry-form.tsx`): each field answers with a tick (`data-ok`) once it holds a good
  answer, popping in unless motion is reduced.

## Speed, accessibility and no script (R9)

Checked on a production build (`yarn build && yarn start`, a `site.` host):

- **No 3D left**: the models (`public/3d`), scenes, look-dev, `src/lib/3d`, the Blender and budget
  scripts, three.js and its kin are gone, and with them the 3D's content-security allowances
  (`'wasm-unsafe-eval'`, `blob:` in `connect-src`): every host has one policy.
- **No script**: every page's words and finished drawings are in the HTML. The feature pages read
  their job at the top (they're all built ahead), not inside a loading boundary, which React would
  have left hidden without script. Known gap: Pricing's plans come live from the database and stream
  in, so without script it shows its heading and a placeholder.
- **Reduced motion / Lite / level 0**: everything finished, and no GSAP downloaded (checked by the
  scripts' contents, not their names).
- **Accessibility**: axe finds no serious or critical issue on any page (the batch pill's text now uses
  the app's darker teal, 5.9:1).
- **Weight**: the home page's script, all of it after scrolling the whole page, is 185 KB compressed at
  level 0 (React and Next are about 125 KB of it) and 255 KB with motion. `loadGsap` loads only the
  plugins in use (ScrollTrigger, DrawSVG, MotionPath), and motion code never imports the money or batch
  rules: the figures it counts through ride on the finished markup (`data-*`).
- **Lighthouse** (mobile): home 93–94, feature pages 96, Pricing 95; accessibility 96–100; best
  practices 100; no layout shift. (SEO reads 69 on `site.` hosts only because they send `noindex` on
  purpose.)
- **Frame rate**: 60 fps scrolling the whole home page at 390 × 844 with the CPU slowed 4×, 95% of
  frames under 17 ms. A real mid-range Android is still worth a look after it deploys.
