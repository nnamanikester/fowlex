# Marketing site

How fowlex.com is served from this codebase: hosts, look, pages, pricing, search and sharing, copy, levels and motion. The motion system in depth: `docs/marketing-motion.md`.

fowlex.com is served from this codebase (`src/app/site`), the way the console is: `src/proxy.ts`'s
`siteProxy` serves `/x` from `/site/x` on the site's hosts (`isSiteHost`, `src/lib/site/host.ts`:
`SITE_URL`'s host, its `www.` (308 to it), and any `site.` host for a look before it ships:
`site.dev.fowlex.com`, `site.localhost:3000`). It runs before the session check, so nobody is asked
to sign in; it has no APIs (`/api/*` is 404 there), and `/site` is 404 on the app and console hosts.
Only the main domain is indexed: `site.` hosts, the app and the console send `X-Robots-Tag: noindex`.

- Its own look (`src/app/site/site.css`, `.site` and `s-` classes, always light): laterite,
  Harmattan sky and charcoal, comb red only for Start free, Urbanist. Pictures are the
  app's own screens (`public/marketing/app`), framed by `ProductShot` (a browser, a phone in front),
  taken from Sunrise Poultry, a made-up demo farm (`seedDemoFarm`, `src/test/demo-farm.ts`, filled
  through the app's own services; its test keeps it healthy: a profit, nothing overdue, nothing
  used that wasn't bought). Retake them after a screen changes: `yarn demo` (the app on it, port
  3108), then `yarn demo:shots` (desktop at 2x, phone at 3x, WebP), and check them by eye.
- Pages: home, `/features` and a page per job (`/features/<slug>`, 9.4, from `JOBS` in
  `src/lib/site/jobs.ts`: the farmer's words, real screens, what one action records, and which plans
  include it from the catalog's keys, `plansWith`), `/pricing`, about, contact, security, legal.
- Server components, with one small script: the header's Features menu (`MenuButton`, open, Escape,
  click outside). The home page's tour is radio buttons and CSS; the phone menu is a `<details>`. The app's
  client providers (theme, server state, toasts) and its error screen live in each app section's
  layout and `error.tsx`, never the root, so the site ships only React and Next. Keep it that way: a
  client component in the root layout lands on every site page.
- Its buttons lead into the app with `appUrl()`/`signUpUrl()` (`src/lib/site/links.ts`, from
  `APP_URL`): with a plan and interval when the button is for one, else sign-up picks the plan.
- Company details (`COMPANY`, `src/lib/site/company.ts`: Fowlex Farms Ltd, RC 10042758, the phone);
  WhatsApp and email come from the console (`supportContacts`).
- `/pricing` (9.3) reads `pricingPlans()` (`src/lib/site/pricing.ts`: `publicPlans` and the VAT,
  `"use cache"` for minutes under `PRICING_TAG`) and prices each card with `planCards()`
  (`src/lib/site/plan-cards.ts`: `priceOf` at the plan's farms, sign-up's own button words and
  `farmsLine`, what it adds over the plan below from the catalog), so it can't disagree with
  checkout. The console's plan, VAT and feature-switch saves call `pricingChanged()`, so a change
  shows on the next visit. Monthly or yearly is two radio buttons and CSS (`:has`), no script;
  `?interval=yearly` opens on yearly; each button opens sign-up with `?plan=&interval=`.
- Found, shared, measured (9.5, `src/lib/site/seo.ts`): every page names its canonical address on
  fowlex.com (`alternates.canonical`, never in the layout, or children inherit it); `SITE_PAGES` is
  the sitemap (`/sitemap.xml`; a test walks the page files so a new page can't be left out);
  `/robots.txt` allows fowlex.com and blocks `site.` previews (the app's blocks everything);
  structured data (`JsonLd`): Organization in the layout, SoftwareApplication with naira prices from
  the live plans (home, pricing), FAQPage on pricing, BreadcrumbList on job pages. Share images are
  `opengraph-image.tsx` per page through `siteOgImage` (Urbanist and real screens read from disk,
  so listed in `outputFileTracingIncludes`). On the site's hosts the proxy serves `/site/...`
  paths as they are (Next's own files for the pages). `SiteTracking` (the site's layout) loads
  Vercel Web Analytics and Speed Insights (cookieless) and counts "Sign-up click" (plan,
  interval, source), "Plan chosen" and "WhatsApp click"; it keeps the visit's `utm_*` tags and adds
  them to sign-up links, and sign-up saves them on `Onboarding.source` (`sourceOf`).
- Copy: plain, warm, first person plural, a farmer talking to a farmer; the reader's own problems
  first (the home's `PAINS`), every claim true of the product today, outside figures only with their
  source and date linked (pricing's feed bag, about's farms closing). Pricing sells with who each
  plan is for (`AUDIENCES` in `plan-cards.ts`), the promises that take the risk out (free trial,
  cancel any time, export any time, a walkthrough), what not knowing costs, `compareRows` side by
  side, and a deal for many farms.
- Contact (enterprise): the reply promise (`HOURS`: same working day, Monday to Saturday, 8am to
  6pm Lagos time), three doors (thinking of it, already using it, partners and press), what happens
  next, and the walkthrough form: a Server Action (`enquire`; the site has no APIs) through
  `saveEnquiry` (`src/lib/site/enquiries.ts`: checked field by field, `RULES.siteEnquiryIp` five an
  hour, kept as a `SiteEnquiry` with the visit's tags, emailed to the console's support email).
- Levels (9.10, `src/components/site/scene/`, `src/lib/site/tier.ts`): `chooseLevel` picks each visit's
  level once, before the first paint (the layout's inline `LEVEL_SCRIPT` sets `<html data-level>`, so
  CSS lays the scroll-drawn sections out right from the start; `?level=0`–`3` forces one): 0 shows
  everything finished with no animation code (Lite, Data Saver, reduced motion, 2G, no WebGL); 1 to 3
  play the motion alike. Lite mode is a footer switch (`LiteSwitch`, remembered in localStorage,
  `?lite=1`). Lenis smooth scroll runs on desktop when the visit animates (`SiteMotion`). The site
  has no 3D: the made-for-us models, scenes, look-dev and Blender scripts were removed in R9.
- The hero (remodel R2, `src/components/site/hero/`): the farm hand's phone in front of the owner's
  laptop, drawn with the vector UI kit (`HeroArt`, finished: the log saved, the overview moved by it,
  figures from `heroLog()`), played by `HeroMotion` (`buildHero`): the phone asks how many died and how
  many bags, saves, a line runs to the laptop, and its banner, figures and income line update.
  Scrubbed by scroll at level ≥ 1: on wide screens the section is 260svh with a sticky inside; on
  narrow ones the story runs while the art passes through the screen (`clamp(top 85%)` to
  `bottom 25%`).
- Pains and tour (remodel R3, `src/components/site/home/`): each pain is struck through by a drawn
  line as it scrolls in and answered with a tick; the tour's tabs (radio buttons, no script needed)
  show each job as a vector screen that plays in view and again when its tab is chosen.
- "Do it once" and your money (remodel R5, `src/components/site/home/chain-art.tsx`, `money-art.tsx`,
  `flow-motion.tsx`): one sale's line branches to the flock, invoice, wallet and income cards, each
  updating as it arrives (`BIG_SALE`); the wallet rises with a payment and falls with a payout, every
  charge line from `chargesFor` (`WALLET_DAY`). Scrubbed by scroll, finished with no script.
- Speed and no script (remodel R9, `docs/marketing-motion.md`): every page reads complete without
  script (keep page content out of loading boundaries where the data is known at build; Pricing's live
  plans are the one exception); motion code never imports money or batch rules (counted figures ride on
  `data-*` in the markup); `loadGsap` loads only the plugins in use.
- Feature pages (remodel R7, `src/components/site/features/`): each opens on its job as a vector flow
  (the store filling then counting down; an invoice paid into the wallet and a payout; houses joining a
  farm and a batch booked; layers', hatchery's and the tour's screens), played in view and on a tap.
- Other pages (remodel R8, `src/components/site/pages/`): the compare table highlights the plan pointed
  at and what it adds; About's story has a rail drawn as it's read; Security draws the withdrawal locks
  in order; the contact form ticks each good answer.
- Farms and plans (remodel R6, `src/components/site/home/farm-*.tsx`, `teaser-motion.tsx`): each farm
  card's drawing plays in view and on hover; the home's plans have a Monthly | Yearly switch (radios
  and CSS, both links in the markup) whose prices roll in, with the recommended plan lifted.
- A day on the farm (remodel R4, `src/components/site/home/day-*.tsx`, `src/lib/site/day-arc.ts`): a
  sticky sky strip whose sun travels its path by scroll (MotionPath), each of the four hours (`DAY`)
  arriving as the sun reaches its mark: its person on their own phone (vector UI) and that phone's
  numbers counting; stars after the last. Finished with no script.
- Motion and vector UI (remodel R1, `docs/marketing-motion.md`): the site shows Fowlex's own screens as
  vector UI (`src/components/site/ui-kit/`, `.vk-` styles, figures from `src/lib/site/kit-data.ts`
  through the app's own rules) moved by GSAP (`src/components/site/motion/`: `useScrub`, `usePlay`,
  `draw`/`rise`/`count`/`press` on `data-*` parts). The markup is always the finished state; level 0
  never loads GSAP. No 3D modelling; outside art only from open sources listed in
  `public/marketing/CREDITS.md`. Kit page: `/dev/motion-kit` (not in production).
- `/terms` and `/privacy` render `docs/legal/*.md` (`legalDoc`, the help centre's safe Markdown); a
  file's `Version:` line must equal `TERMS_VERSION`/`PRIVACY_VERSION` or the page refuses to build.
