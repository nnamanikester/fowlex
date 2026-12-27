# Fowlex

The rules for working on Fowlex. How each part works is in `docs/` (see `docs/README.md`); the
last section names each part's doc.

## Commits and pull requests

Never attribute work to AI, Claude or any other assistant or tool:

- No `Co-Authored-By` trailers (or any other AI or assistant credit) in commit messages.
- No "Generated with Claude Code" (or similar) lines, AI badges or tool credits in pull request titles,
  descriptions or comments.

Commits and PRs read as the author's own work.

## Tests

Every change ships with tests, and CI (`.github/workflows/ci.yml`) runs all of them on every pull
request; a PR can't merge until the job passes.

- Logic (`src/lib`, `src/models`, `src/app/api`, `src/proxy.ts`) gets unit tests (Vitest), against
  the in-memory MongoDB (`src/test/db.ts`) where data is involved. Coverage must stay above the
  thresholds in `vitest.config.mts`; don't lower them to make a change pass.
- Components and screens get integration tests (Vitest with Testing Library in jsdom, next to the
  component as `*.test.tsx`): render it, use it as a person would, and check what they'd see and
  what it sends. Add the plan step's own check as a test.
- There are no end-to-end tests. To see a feature work in a real browser while building it, drive
  the app with a throwaway check in `e2e/checks/` (`yarn check:app`; never committed, never in CI).
- Run `yarn lint`, `yarn typecheck` and `yarn test --coverage` before opening a PR.

## Data migrations

A change to existing data ships as a migration in `src/lib/migrations` (listed in `index.ts`, oldest
first), next to the code that needs it. Each runs once per database at deploy time (`yarn db:migrate`
in `vercel-build`, before indexes), must be safe to run again, and is tested against the in-memory
MongoDB. Try one on real data with `yarn db:migrate --dry-run`, which changes nothing. Pull-request
previews never run them (they share dev's database). For production, follow `docs/migration.md`
(dry run, Atlas snapshot, `yarn db:snapshot` before and `--compare` after).

## Businesses and farms

- Every record carries `businessId`, and its level (`basePlugin` `level`) says whether it is one
  farm's (`farmId` required), the business's (no `farmId`) or either (`farmId` null when shared).
- Query business records by `businessId`, farm records by `farmId`. The tenant guard
  (`src/models/plugins/business.ts`) narrows queries inside a request or `inBusiness`; outside, a
  filter must pin exact ids.
- In tests, sign people in with `actor()` (`src/test/actors.ts`).

## Sign-up and setup

- Save every sign-up and setup answer as it's given (`Onboarding`), so it resumes on any device.
  Setup makes records through the real services.
- Until an account's email is confirmed, `requireConfirmedEmail` refuses invites and money features.
- Onboarding motion is CSS only, no animation library: ease-out under 350ms, only transform and
  opacity move, nothing waits for an animation, and `prefers-reduced-motion` turns every movement
  into a short fade.

## Plans and features

- `src/lib/plans/features.ts` is the one catalog of features and limits, and
  `src/lib/plans/switches.ts` of Fowlex-wide switches; a test fails if code names a key they don't have.
- An API route a non-core feature owns calls `requireFeature("key")` after its permission check;
  wherever a counted thing is made, the service calls `requireLimit("key")`. Pages wrap their
  content in `<RequireFeature>`; client code asks `useFeature("key")`; jobs pass
  `everyBusiness(job, { needs })`.
- What's already a business's own stays reachable while a feature is paused
  (`requireFeatureOrPaused`, `<RequireFeature whilePaused>`).
- With no plans in the database everything is allowed; a test about plans makes its own with
  `createPlan()`.

## Billing

- `Subscription.planId` is the source of truth for the plan; `Business.planId` is written with it in
  the same transaction (`setSubscriptionPlan`, `assignPlan`).
- Change a subscription's status with `moveSubscription()` (the table in
  `src/lib/billing/status.ts`), never a bare update.
- A read-only business changes nothing: a non-GET API is refused unless it's in `READ_ONLY_ALLOWED`
  (`src/lib/auth/guard.ts`) on purpose; `read-only-walk.test.ts` walks every route.
- Mark a button that changes something `changes`, and a primary one that doesn't `changes={false}`.
- `priceOf()` (`src/lib/billing/price.ts`) is the only place a subscription's price is worked out;
  price a business at a moment with `quoteFor()`. Kobo throughout, each rated amount rounded to the
  nearest kobo, halves up.
- Charges to Paystack use their fixed references (`sub_…`, `chg_…`, `rf_…`), so re-running never
  charges twice.
- Scheduled jobs that make records pass `everyBusiness(job, { writes: true })` and skip read-only
  businesses.
- Every model with `businessId` is on `DELETED_COLLECTIONS` or `KEPT_ON_DELETION` (a test fails
  otherwise). Nothing is deleted until staff confirm in the console.
- Staff changes in the console take a reason and are audited.

## Wallets and ledger

- Money is in minor units (kobo). Money rules (fees, limits, banks) come from
  `src/lib/money/countries.ts` by country and currency, never assumed; every money function takes
  the currency (or the region).
- A balance changes only through the ledger (`src/lib/wallets/ledger.ts`: `credit`, `debit`,
  `hold` → `settle` | `release`, `reverse`, `post`); pass `session` to join the caller's
  transaction. Never `$set` or `$inc` a wallet's `balance`/`held` anywhere else (`replay({ fix })`
  is the one repair).
- Ledger lines are append-only: mistakes are put right by `reverse()` or an adjustment, never an
  edit. `reference` is unique per wallet.
- Follow the multi-leg rule for which wallets move (`docs/wallets.md`, The ledger).
- The platform wallet is reached only on purpose (`ALL_BUSINESSES` with its exact keys, or
  `asPlatform`), never by a business's query.
- Split any movement's money with `chargesFor`/`chargesForBusiness`, so screens, receipts and the
  ledger agree, and show it with `charge-summary.tsx` before anyone confirms. `feePaidBy` must match
  the Paystack Dashboard.
- Money out is held in the transaction that saves the payout or withdrawal, before Paystack is
  asked; not enough available is a 409 and nothing is sent.
- Keep Fowlex's charges at ₦0 until money flows through wallets (5.6–5.8).
- Tests fund a wallet with `fundWallet()` (`src/test/money.ts`).

## Help and support

- Help Markdown is drawn with React: no HTML ever reaches the page; links and pictures are https or
  paths in the app only.
- Every guide change goes through `adminAction`. A new guide is written in the console, not seeded;
  seeds never overwrite a guide staff changed.
- A new main page gets its `PageHeader help` and a guide that lists it (a test walks the nav).

## Every day on Fowlex

- Reminders go only as phone notifications, never email; the week's summary is the one email.
- Send every notification through `notify()` (it honours choices and quiet hours); tests swap the
  sender with `setPushSender`. Claim each reminder once with `ReminderSent`.

## Works without internet

- Every save goes through the phone's outbox (`sendOrKeep`, `src/lib/offline/outbox.ts`): kept on
  the phone first, sent in order, each with its request id. Only real money, proving who someone is
  and reaching someone else need a signal: listed in `src/lib/offline/online-only.ts` with why, and
  their buttons take `needsSignal` (calmly disabled offline). A new changing route runs through
  `apiRoute` or is listed there (`offline-walk.test.ts`).
- An add that takes offline saves checks `clientRequestId` with `requestIdOf`/`sentBefore`
  (`src/lib/offline/once.ts`) and has a unique partial index on it; changes and removals run once per
  request id in every API route (`changedOnce`).
- What's on the phone (saves, files, snapshots) is per account and business (`fowlex:<account>:<business>`);
  never show one person's to another. Signing out clears every snapshot; waiting saves stay for
  their own person.
- A refusal is kept and worded from its code (`refusalOf`), never dropped by itself.

## Rate limits

- A new public door (no session, or one that sends email or starts a payment) gets a rule in
  `RULES` (`src/lib/rate-limit`).
- Over the limit is a calm 429: in `apiRoute`/`adminRoute` throw `RateLimited`; elsewhere use
  `refusal429`; public pages use `pageWait` and `BusyPage`.

## Errors and uptime

- Every Sentry event passes `scrubEvent`; never put personal data in an error's message.
- Sentry loads only when its DSN is set.

## Signing in and accounts

- Passkeys' relying party is the request's host, never a fixed domain, and the origin must be
  exactly the request's.
- Owners and finance (`TWO_STEP_ROLES`) must have two-step sign-in: never let them past the
  7-day grace without it (`TwoStepGate`, and `requireSession` refuses all but `/api/account` and
  `/api/auth` once it's due).
- Account routes (`/api/account/*`) use `requireSelf` and are refused on support visits.
- Password resets and invite accepts go through two-step; wrong codes count with wrong passwords.
- A console password is never reset by email.

## Security

- Every response carries `securityHeaders()` (`src/lib/security/headers.ts`). A new outside origin
  (a script, an API the browser calls) goes in the CSP there, with its test.
- Uploads are checked by their first bytes (`isWhatItSays`), never the declared type alone; tests
  make real ones with `realFile()` (`src/test/files.ts`).
- The proxy refuses a change whose `Origin` isn't its own host.

## Copy

- Never write Nigeria into copy, on the site or in the app: no "Nigerian farms", "made for here",
  "Lagos" or the like. Name the country only where it's legal or factual: company registration,
  currency, phone format, the states list.

## Marketing site

- Server components only, with no APIs (forms are Server Actions). The app's client providers and
  error screen live in each app section's layout and `error.tsx`, never the root: a client component
  in the root layout lands on every site page.
- Lead into the app with `appUrl()`/`signUpUrl()`. Price with `planCards()` (through `priceOf`), so
  the site can't disagree with checkout.
- Every page names its canonical address (never in the layout), and a new page goes in `SITE_PAGES`.
- The markup is the finished state and every page reads complete without script; level 0 never
  loads GSAP; motion code never imports money or batch rules. No 3D modelling; outside art only from
  open sources listed in `public/marketing/CREDITS.md`.
- Retake the screenshots after a screen changes (`yarn demo`, `yarn demo:shots`) and check them by eye.
- Copy: plain, warm, first person plural, a farmer talking to a farmer; every claim true of the
  product today; outside figures only with their source and date linked.
- A legal file's `Version:` line must equal `TERMS_VERSION`/`PRIVACY_VERSION`.

## Speed with many businesses

- Every index on a business-level model starts with `businessId`, on a farm-level one with
  `farmId`; anything else is listed in `src/models/indexes.test.ts` with its reason. `deletedAt` is
  never indexed alone.
- Every part's loader and every list's service stay under a second in `src/lib/load.test.ts`; the busiest
  pages read each loader once a request (`src/lib/page-reads.rsc.test.tsx`).
- A part owns its data: a `page.tsx` awaits only the session, the farm in view, the address and
  today; each card, list and chart awaits its own loader (shared through `src/lib/page-data.ts`)
  inside `<Part>`, or a hook in `src/lib/queries/`. `src/app/pages.test.ts` holds it.

## Where each part is documented

- Businesses and farms: `docs/businesses-and-farms.md`
- Sign-up and setup: `docs/signup-and-setup.md`
- Plans and features: `docs/plans-and-features.md`
- Billing: `docs/billing.md`
- Wallets and ledger: `docs/wallets.md`
- Stock and counting: `docs/stock-and-counting.md`
- Guided flows: `docs/flows.md`
- Works without internet: `docs/offline.md`
- Help and support: `docs/help-and-support.md`
- Every day on Fowlex: `docs/engagement.md`
- Rate limits: `docs/rate-limits.md`
- Errors and uptime: `docs/errors-and-uptime.md`, `docs/operations.md`
- Signing in and accounts: `docs/auth.md`
- Security: `docs/security.md`, `docs/security-review.md`
- Marketing site and its copy: `docs/marketing-site.md`, `docs/marketing-motion.md`
- Speed with many businesses: `docs/speed.md`
- Pages and parts: `docs/parts.md`
- Data migrations and restoring: `docs/migration.md`, `docs/restore.md`
- The admin console: `docs/admin-console.md`
