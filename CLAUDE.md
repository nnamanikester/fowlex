# Fowlex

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

A business owns farms; every record carries `businessId`, and its level (`basePlugin` `level`) says
whether it is one farm's (`farmId` required: houses, batches, logs, stock), the business's (no
`farmId`: customers, invoices, staff, settings) or either (`farmId` null when shared: expenses,
assets). Query business records by `businessId`, farm records by `farmId`. The tenant guard
(`src/models/plugins/business.ts`) holds every query to one business: inside a request or
`inBusiness`, queries are narrowed automatically; outside, a filter must pin exact ids. In tests,
sign people in with `actor()` (`src/test/actors.ts`).

## Sign-up and setup

A new business signs itself up at `/auth/signup` (`src/lib/onboarding`, screens in
`src/app/auth/signup`, the frame in `src/components/onboarding/flow.tsx`): one question a screen,
progress by section (`SECTIONS` in `rules.ts`), every answer saved as it's given (`Onboarding`, one
per account) so it resumes on any device. The marketing site links to `/auth/signup?plan=<key>&interval=`.

- The account comes first (`signUp`: name, phone as `+234…` via `phoneOf`, email, password, the terms
  agreed to saved in `TermsAcceptance` with `TERMS_VERSION`/`PRIVACY_VERSION` from `src/lib/legal.ts`),
  with a sign-up cookie (`fowlex_signup`) until the business exists. Signing in with no business but an
  unfinished sign-up goes back to it (`carryOnSigningUp`).
- Its email is confirmed by a 6-digit code or the email's button (`src/lib/onboarding/email.ts`,
  `EmailConfirmation`). `Account.emailConfirmedAt` is null until then; missing on accounts from an
  invite or before sign-up (they're confirmed: `emailConfirmed()`). Until it's confirmed,
  `requireConfirmedEmail` refuses invites (403 `email_unconfirmed`) and money features.
- Choosing the plan (`src/lib/onboarding/plans.ts`): the public plans as the database has them
  (`publicPlans`), monthly or yearly, the one `bestFor` picks first and marked (the cheapest with the
  parts for what they keep and room for their farms), each in plain lines (`planLines`). `actionFor`
  says what its button does: a free trial, a card check first (`/api/billing/card`), or paying now
  (`/api/billing/checkout`) for a plan without a trial; both take `returnTo` (`RETURN_PATHS`).
- `makeBusiness` makes the business with `createBusiness({ name, plan, interval, setup: true })`
  (billing started, wallet opened), the owner on every farm, and Settings' phone and email from the
  account. `Business.setupDoneAt` is null while it's being set up; every other business (made by
  Fowlex, a script, a test, or before sign-up: migration `2026-12-27-set-up`) is set up.
- Setup (`/setup`, `src/lib/onboarding/setup.ts`, `POST /api/setup/[step]`, owners): the first farm
  (name, state from `statesOf`, address), its houses, starter stock (`src/lib/onboarding/starter.ts`,
  made with no reorder alert), expense categories (unticked ones archived), prices (the price list,
  broilers only), each through the real services and saved as answered (`Onboarding.step`, `farmId`,
  `skipped`). The farm and a house are required; the rest can be skipped. `finish` sets
  `setupDoneAt`. Until then the dashboard layout sends owners to `/setup` (`setupPending`); staff
  never see it. A business waiting for its first payment or card is asked for it there first.
- Getting paid (6.4): how customers pay is `Settings.paymentChoice` (`online` | `manual`, null when
  never asked), chosen in setup (required) and in Settings → Payments (`choosePayments`,
  `paymentsOverview`, `src/lib/payments/online.ts`). `takesPaymentsOnline(businessId)` (the plan has
  `online_payments` and the choice isn't `manual`) decides what customers see: Pay now and the pay
  link, or the farm's bank account (invoice email, reminders, pay page, portal). Online asks for the
  withdrawal bank account and PIN through `setFirstBank`/`setFirstPin` (`src/lib/wallets/security.ts`):
  only during setup, with the email confirmed, and only when none is set; changing them later takes
  the password and a code as before. Manual asks for the farm's own account (Settings' bank fields).
- Your team (6.5, optional): invites by email with a role in plain words (`TEAM_CHOICES`: farm
  hand, manager, sales, accounts, partner), on every farm, through `inviteUser`, the same invite as
  Settings → Users (so a confirmed email is needed). There's no SMS provider yet, so no phone invites.
- Motion (`src/lib/onboarding/motion.ts`, `src/components/onboarding/motion.tsx`, "Onboarding motion" in
  `globals.css`): CSS only, no animation library. Screens slide in the direction of travel
  (`directionOf`/`enterClass`), the question then the answers 40ms apart (`Stagger`), on ease-out
  curves under 350ms; only transform and opacity move, nothing waits for an animation, and
  `prefers-reduced-motion` turns every movement into a short fade. Setup's done summary morphs into
  the Overview's checklist card with React's `<ViewTransition name="farm-ready">`.
- Getting started (6.6, `src/lib/onboarding/checklist.ts`, `src/components/onboarding/checklist.tsx`):
  a card on the Overview for an owner of a business that signed up and finished setup: setup itself
  (done), confirm the email (if not), book a batch, log a day, add a customer, send an invoice, finish
  online payments or the bank account on invoices, and whatever setup skipped (team, stock, prices).
  Items tick from the records themselves, each opens its screen, the card can be closed
  (`DELETE /api/setup/checklist`, `checklistDismissedAt`) and is gone once all are done.

## Plans and features

What a business may use comes from its plan. `src/lib/plans/features.ts` is the one catalog of
switchable features (core ones are in every plan) and limits (`farms`, `team`, `houses`,
`active_batches`; null is unlimited); a test fails if code names a key it doesn't have. A business
points to one plan version (`Business.planId`, versioned in `src/lib/plans/service.ts`), and
`entitlementsOf()` (`src/lib/plans/entitlements.ts`) adds Fowlex's per-business overrides on top.

- An API route a non-core feature owns calls `requireFeature("key")` after its permission check
  (403 `feature_locked`); wherever a counted thing is made, the service calls `requireLimit("key")`
  (403 `limit_reached`). Pages wrap their content in `<RequireFeature>` (the calm `UpgradeSheet`
  when locked); client code asks `useFeature("key")`; jobs pass `everyBusiness(job, { needs })`.
- Fowlex-wide switches sit above every plan (`src/lib/plans/switches.ts`, the one catalog: every
  non-core feature, plus Fowlex-wide ones no plan sells, the `market`; core features have none; a
  test fails if code names a key it doesn't have). Saved as `PlatformSettings.featureSwitches`
  (key → `{ on }`, missing is on) from the console's Settings → Features (plans.edit, a reason,
  audited as `feature_switches`). `entitlementsOf()` leaves a paused feature out whatever the plan
  or an override says (`Entitlements.paused`), so every check above honours it: the API answers
  403 `feature_paused` ("Fowlex has paused this for now. Your records are safe."), `<RequireFeature>`
  shows the calm `PausedSheet` (no way to plans), and plan cards (`planChoices`, `publicPlans`)
  never offer it. A Fowlex-wide one is read with `switchedOn("market")`/`requireSwitchedOn`.
  What's already a business's own stays reachable while a feature is paused: with `online_payments`
  paused, the wallet page still shows (no Top up, a note) and its money can be withdrawn
  (`requireFeatureOrPaused` on the withdrawal, PIN, code, bank, statement and transaction routes;
  `<RequireFeature whilePaused>`); top-ups and withdrawal settings wait.
- With no plans in the database (a fresh one, and every test that doesn't make plans), everything
  is allowed and nothing is limited. A test about plans makes its own with `createPlan()`.

## Billing

A business pays Fowlex through its `Subscription` (`src/models/subscription.ts`, one per business).
Its `planId` is the source of truth for the plan; `Business.planId` is a copy written with it in the
same transaction (`setSubscriptionPlan`, `assignPlan`), so entitlements read one field.

- Status moves only by the table in `src/lib/billing/status.ts` (trialing → active → past_due →
  grace → read_only, or cancelled; paying moves any of them to active; nothing goes back to
  trialing). Change it with `moveSubscription()`, never a bare update.
- A read-only business (`isReadOnly`/`readOnlyReason`: read_only, cancelled past its period, a trial
  waiting for its card, and at once, before the daily job moves them, a trial over with no card or
  grace days over) reads everything and changes nothing: `requireSession()` refuses any non-GET API
  with 403 `read_only`, except `READ_ONLY_ALLOWED` in `src/lib/auth/guard.ts` (billing, the farm in
  view, what it has seen, opened from the home screen, the customer portal, the help centre and
  contacting support, the person's own sign-in, and withdrawing its own wallet money: asking, an
  owner's approval or calling one off, the code, the PIN, and adding its first bank account (as
  ever: password, code, owners told, 48 hours' wait); topping up, changing the bank account, the
  withdrawal settings and payouts stay blocked); `read-only-walk.test.ts` walks every route. Its
  public order page is paused (`shopPaused`: a plain "isn't taking orders here right now" page, and
  403 `orders_paused` from the order API); invoices it's already owed are still paid (pay link,
  portal, Paystack settling). The shell's `ReadOnlyGate` (`src/components/read-only`) shows the plans
  in a modal once a visit (a browser session, `SHOWN_KEY`; after the two-step setup ask, `waiting`,
  is done or put off), then views only: the kit's
  Button (primary, danger, submit, or `changes`), Fab, MenuItem (`changes`, danger) and ToggleSwitch
  read `useCanChange()` (`src/lib/read-only.tsx`) and, while it's false, look disabled and reopen the
  modal; a 403 `read_only` reopens it too. Mark a button that changes something `changes`, and a
  primary one that doesn't `changes={false}`. The calm `ReadOnlyBanner` says why under it.
- A business with no subscription (none made yet; every test that doesn't make one) is never
  read-only.
- One price: `priceOf()` (`src/lib/billing/price.ts`, pure, client-safe) is the only place a
  subscription's price is worked out (plan, interval, farms, deal, VAT from `PlatformSettings`);
  checkout, renewals, the billing page, invoices and the console all call it. Kobo throughout,
  each rated amount rounded to the nearest kobo, halves up.
- Deals (`src/models/deal.ts`, `src/lib/billing/deals.ts`): one open per business, agreed or ended
  in the console with a reason (`deal.create`). `dealAt(businessId, at)` is the deal in force at a
  moment; `quoteFor()` (`src/lib/billing/quote.ts`) prices a business at a moment (its plan
  version, that deal, VAT now) through `priceOf`. Businesses on Fowlex before billing got a 100%
  deal until changed (migration `2026-12-22-subscriptions`).
- Paying: every payment a business makes to Fowlex is a `BillingPayment` (unique Paystack
  `reference`, the price's parts as charged, status, fee, `paidAt`), on Fowlex's own Paystack account
  (`src/lib/billing/paystack.ts`). Checkout (`src/lib/billing/checkout.ts`, the owner's
  Settings → Billing) opens Paystack for card or transfer; the return (`/api/billing/verify`) and
  the `charge.success` webhook both call `settleBillingPayment()`, which claims the payment and
  applies it (`applyPaid`: active, the period, the plan, a reusable card saved) in one transaction,
  once. Each successful payment is posted to the platform wallet and its `postedAt` set (see Wallets and ledger).
- Paystack's fee on paying Fowlex: Fowlex's Paystack passes its fee on to the payer ("pass charges
  to customer", the fee schedule's `feePaidBy: "customer"`), so Paystack's checkout charges the
  owner the price plus its fee (`withFee`). The billing page's confirm step says so ("Paystack's fee
  of ₦x is added when you pay", `billingOverview().paystackFee`). Verify then reports `amount` =
  price + fee and `requested_amount` = the price: more than the price is the fee, never an
  overpayment (less still waits for staff). `BillingPayment.paidKobo` keeps what was charged in
  all; `amountKobo`, the invoice and the price stay the subscription's price; the owner's expense is
  what left its bank (price and fee). Whether Paystack also adds it to a saved card's renewal
  (`charge_authorization`) isn't documented: either way settles correctly.
- Trials: sign-up calls `createBusiness({ ..., plan })`, which starts billing
  (`src/lib/billing/start.ts`): trialing for the plan's days; a trial that needs a card waits
  (read-only) for a ₦50 card check (`/api/billing/card`, refunded once the card is saved); a plan
  with no trial reads only until its first payment. `createBusiness` without `plan` starts nothing.
  Staff extend a trial with `subscription.change` and a reason. The daily job reminds owners 7, 3
  and 1 days before the end, and at the end charges the saved card (`chargeDue`) or goes read-only.
- Renewals: `/api/cron/billing` (daily, 05:30 UTC = 06:30 Lagos) runs `runBilling()`
  (`src/lib/billing/renewals.ts`): trials ending, renewals due, then trial and deal-ending
  reminders. A period is charged by `chargeDue()` with the reference
  `sub_<businessId>_<yyyymmdd of the period's start, Lagos>`, kept unique by Fowlex and refused
  twice by Paystack, so re-running never charges twice; it prices with `quoteFor` at that moment
  and applies `Business.pendingPlanId` (a plan change "at renewal"). Nothing to pay renews without
  Paystack; no card, or a refusal, goes to `onChargeFailed()`.
- Failed payments (`src/lib/billing/dunning.ts`): a refused charge (or no card) makes the
  subscription past_due; the daily job retries it after 1, 3 and 5 days (from the failure's Lagos
  day, `retryReference`: `sub_<id>_<yyyymmdd>_r<n>`, each charged once), then grace for
  `PlatformSettings.graceDays`, then read_only. Owners are emailed each step with the billing link,
  and the shell shows `PaymentDueBanner` while it's due. Paying (a retry, or checkout) is active at
  once: `applyPaid` clears `pastDueSince`, `retriesDone`, `nextRetryAt`, `graceEndsAt`.
- Scheduled jobs that make records pass `everyBusiness(job, { writes: true })` (recurring expenses,
  forecast snapshots) and skip read-only businesses; reminders, emails and the wallets' settle pass
  sync (money that really moved) still run for them.
- Changing plan, farms or interval (`src/lib/billing/changes.ts`, `/api/billing/change`, previewed
  first): costing more before any deal starts now and charges the days left (`prorate()` in
  `price.ts`: new price for those days less the old, VAT on the difference; a `chg_<id>_<hex>`
  reference, saved card else checkout, `method: "change"`); monthly → yearly starts a new year now,
  less the month's unused days; costing the same or less, or yearly → monthly, waits for the renewal
  (`Business.pendingPlanId`, `Subscription.pendingInterval`/`pendingFarms`, applied by `chargeDue`,
  cleared by `applyPaid`). A change that allows fewer open farms (`farmsAllowed`) closes the ones the
  owner picks (`closeFarm`) first. Nothing is ever refunded for a downgrade. Checkout or a change
  that changes nothing (same plan version, interval and farms, active or trialing) is refused 409
  `nothing_to_change`; checkout for an active subscription goes through `changePlan`, so it never
  starts a period again.
- The billing page sells, calmly: usage meters against the plan's limits, plan cards with the one
  `recommend()` picks (`src/lib/billing/recommend.ts`: a limit hit or near, then a locked feature
  opened via `?feature=` from the `UpgradeSheet`, then the next plan up), what each adds over the
  current plan, one action each, and a confirm step with what's due today. It is the one place for the
  plan (Settings → Plan redirects to it): what it includes, extras "included by Fowlex", usage, paying.
- Invoices (`src/models/billing-invoice.ts`, `src/lib/billing/invoices.ts`, PDF in
  `src/lib/pdf/billing-invoice.ts`): `applyPaid` issues one per successful subscription payment in
  its own transaction, numbered `FWX-<year>-<000001>` from `nextPlatformSequence` (Fowlex-wide, no
  gaps or repeats), copying the payment's stored price parts and Fowlex's seller details then (never
  priced again). A ₦0 period under a deal gets a ₦0 invoice showing the deal; a card check gets
  none. It's emailed to the owners from Fowlex (`sendFowlexTemplate`, Fowlex's brand, PDF attached)
  once (`emailedAt`); the daily job sends any left behind. Owners download it from the billing page
  (`/api/billing/invoices/[id]/pdf`).
- The business's own expense (`src/lib/billing/expense.ts`): after a successful payment with something
  to pay, `afterPaid` books it once as a shared (no farm), paid expense in "Software subscription"
  (made if missing), incl. VAT, with Fowlex's receipt kept in uploads and `source: { kind:
"subscription", id: paymentId }` (unique). ₦0 periods book nothing. The owner can change its
  category and farm (`updateExpense`, `SubscriptionFiling` in the expense sheet) and notes; it
  can't be deleted. The daily job books any left behind.
- Cancelling (`src/lib/billing/cancel.ts`, `/api/billing/cancel`): `cancelAtPeriodEnd`, undoable until
  the end; full use until then (a trial ends uncharged), then cancelled and read-only, every record
  kept and every export (GETs) open.
- Retention (`src/lib/billing/retention.ts`): after `PlatformSettings.retentionDays` (365, the
  privacy policy's year) of reading only, the daily job schedules a `DataDeletion` for 30 days on
  and emails the owners; on its day it's `due` and waits. Nothing is deleted until staff confirm in
  the console (data.delete, a reason, the business's name typed). Staff stop it (data.delete) or
  pause and resume it (business.suspend); paying stops it. `deleteBusinessData` hard-deletes from
  the frozen `DELETED_COLLECTIONS` (a test fails when a model with `businessId` is on neither it
  nor `KEPT_ON_DELETION`: Fowlex's payments, invoices and the deletion record are kept) and marks
  the business closed. Uploaded files are left to the store's own clean-up.
- Console (`src/lib/billing/admin.ts`; Subscriptions page, the business page's Manage subscription):
  the list with monthly revenue (before VAT, yearly ÷ 12; active, past_due and grace, not paused),
  and staff changes, each with a reason, audited (subscription.change): plan/interval/farms (set,
  no charge now), trial end or next charge, free months, pause (`pausedAt`: renewals skipped, full
  use kept, paused time free) and resume, cancel now or at the period's end. Refunds (refund.issue)
  go through Paystack once per console key (`rf_<payment>_<key>`), part or all, never more than
  paid (`refunds`, `refundedKobo` on the `BillingPayment`); the owner's billing page shows them.
  Credit to spend later is Phase 5's wallet.
- Seams for what's next: plan changes, cancelling and proration go through `moveSubscription` and
  `setSubscriptionPlan` and price with `quoteFor`; the console's Subscriptions page reads
  `businessBilling()`. Phase 5's wallets post each successful `BillingPayment` (where `postedAt` is
  null) to the ledger as Fowlex's income and set `postedAt`; "pay from wallet" becomes another way
  to settle a pending `BillingPayment` through `recordVerified`/`applyPaid`.

## Wallets and ledger

Money Fowlex holds sits in wallets (`src/models/wallet.ts`, `src/lib/wallets/`), in minor units
(kobo), each for one country, currency and Paystack mode. Money rules (fees, limits, banks) come
from `src/lib/money/countries.ts` by country and currency, never assumed; every money function
takes the currency (or the region, `{ countryCode, currency }`; a business's is
`regionOfBusiness()`).

- A business wallet (`ownerType: "business"`) is what Fowlex owes that business: one per business,
  country, currency and mode (unique index), opened at ₦0 by `createBusiness` (same transaction)
  and by migration `2026-12-24-wallets` for older businesses. The platform wallet
  (`ownerType: "platform"`, no `businessId`) mirrors Fowlex's Paystack balance in that country and
  currency. Get them with `businessWallet()` / `platformWallet()` (`src/lib/wallets/service.ts`;
  both open the wallet when it's missing, safe under races).
- Test vs live: `walletMode()` is `live` only with an `sk_live_` key; test keys, the simulator and
  no key are `test`. Each mode has its own wallets, and a test wallet never counts in a live total.
- Tenancy: wallets carry `tenantGuard`. Inside a business only its own wallet is found. The
  platform wallet is reached on purpose, either with `ALL_BUSINESSES` and its exact keys or with
  `asPlatform` for totals across businesses, never by a business's query.
- Wallets aren't in the audit log and are kept when a business's data is deleted
  (`KEPT_ON_DELETION`).
- Funding (`src/lib/wallets/funding.ts`, `wallet.fund`: super admin, treasury): staff give a
  business money from Fowlex's own (amount, a reason, its name typed, one console key) as a single
  business `credit`, category `funding`; the platform wallet doesn't move, so `ours` falls by it, and
  it's refused above `ours` less what the platform wallet holds, re-checked in the transaction with
  the platform wallet claimed. Audited with the reason, which stays private; owners are emailed and
  its activity log says so, with an optional "Message to the owner" (`message`) when given.

The ledger (`src/lib/wallets/ledger.ts`, `src/models/wallet-transaction.ts`):

- The only ways a balance changes: `credit`, `debit`, `hold` → `settle` | `release`, `reverse`, and
  `post` (several legs on different wallets, all or nothing). Each is one guarded `$inc` on the
  wallet and its `WalletTransaction` line in one Mongo transaction; pass `session` to join the
  caller's. Never `$set` or `$inc` a wallet's `balance`/`held` anywhere else (`replay({ fix })` is
  the one repair). Debits and holds need an active wallet with `balance − held ≥ amount + charge`
  (the platform wallet too: it can't go below Paystack's zero); credits always land.
- Money on a line: `amount` and `charge` in minor units; a credit adds `amount − charge`, a debit
  takes `amount + charge`. Every leg names its `currency`, checked against the wallet's.
- Append-only: the model refuses any update to money fields, deletes, replaces, upserts and saves
  of a loaded line. Only `status` moves, once (processing → success/failed/cancelled, or
  success → reversed with `reversedBy`), with Paystack's ids and `failure`. Mistakes are put right
  by `reverse()` or an adjustment, never an edit.
- `reference` is unique per wallet: the same movement can't be booked twice; each leg of a posting
  is on its own wallet under the posting's reference.
- Multi-leg rule: money landing in Fowlex's Paystack for a business is a platform credit and a
  business credit (the platform leg: what was paid, charge = Paystack's real fee; the business leg:
  the bill, charge = Fowlex's charge, when the customer paid Paystack's fee on top, else what was
  paid, charge = Paystack's fee + Fowlex's charge);
  money leaving Paystack (a withdrawal, a payout) is a business debit and a platform debit; paying
  Fowlex from a wallet (a subscription) is a business debit only, because the money is already in
  Paystack. Fowlex's subscription income paid by card or transfer is a platform credit only.
- Fowlex's position (`position(region, mode)`, `src/lib/wallets/platform.ts`): `platform` (the
  platform wallet, i.e. Paystack's balance), `held` (every business wallet in that mode, which is
  money owed) and `ours = platform − held` (subscriptions and Fowlex's charges, less Paystack fees
  not passed on). A negative `ours` is a loss and is shown as it is.
- `replay()` works every wallet's balance and held amount out from its lines and says whether it
  matches.
- Billing: each successful subscription `BillingPayment` with money in it (not a ₦0 deal period,
  not a card check) is posted to the platform wallet at what Paystack keeps (what it charged,
  `paidKobo`, else the amount, less Paystack's reported fee, else what was paid beyond the price,
  else the schedule's), and `postedAt` set in the same transaction
  (`postBillingPayment`, called after `recordVerified` applies it; the daily `runBilling` posts any
  left behind). Payments from before the ledger were marked posted with no line (migration
  `2026-12-25-billing-before-ledger`): their money is in the opening balance (5.13).

Charges (`src/lib/money/charges.ts`, `src/lib/money/schedule.ts`, `src/lib/paystack/fees.ts`):

- Who pays Paystack's fee on money in is a setting per country and currency, `feePaidBy` on the fee
  schedule: `customer` (the default) or `business`. It must match the Paystack Dashboard (Settings →
  Preferences → "Pass fees to customers"), which is on for Fowlex's Paystack: its checkout then
  adds the fee to what the payer pays. Payouts and withdrawals don't change: the sender always pays
  a transfer's fee.
- `chargesFor({ kind, amount, schedule, planKey, feePaidBy? })` gives the one split of a
  movement's money (`feePaidBy` on it), and screens, receipts and the ledger all use it so they
  always agree. For a payment of the bill `amount`, the customer paying Paystack's fee: `total` =
  the bill + Paystack's fee (`withFee`, Paystack's own formula: `(bill + flat) / (1 − percent)`
  rounded up, `bill + cap` above the cap), Fowlex's charge, and `net` = the bill less Fowlex's charge
  to the business. The business paying it: `total` = the bill, `net` = the bill less both. For a
  payout: amount, Paystack's transfer fee, Fowlex's charge, and `total` (amount plus both) out of
  the wallet. On the server, `chargesForBusiness(businessId, kind, amount, session?, feePaidBy?)`
  uses the business's region, its plan's key and the schedule in force; `feePayerOf(businessId)`
  is the setting alone.
- The fee schedule is per country and currency: Paystack's published fees (`countries.ts`) unless
  the console changed them, who pays Paystack's fee on money in, plus Fowlex's charge per plan key
  (percent and/or flat; none for an unlisted plan). It's saved in `PlatformSettings.feeSchedules`
  and edited on the console's Settings page (plans.edit, with a reason, audited as
  `fee_schedule`). A change applies to charges worked out from then on; a collection already asked
  for settles by its own `feePaidBy`.
- `src/components/payments/charge-summary.tsx` shows the split before anyone confirms: on the pay
  page (`payPage().charges`, to the payer; its Pay button is the total), the farm's transfer account
  in Sell now and the invoice sheet (`showCharges`), the top-up sheet (`topUp`), and the payout
  confirm step (`payPreview().charges`). When the customer pays Paystack's fee it says so plainly,
  with the total they pay and what the business receives. The payment receipt email lists the same
  split ("Paystack's fee, paid by you on top", "You paid in all").
- `postPaymentLanded({ businessId, charges, reference })` (`src/lib/wallets/postings.ts`) books a
  landed payment from that split: a platform credit of what was paid (`total`, charge = Paystack's
  real fee) and a business credit: the customer paying the fee, the bill (charge = Fowlex's
  charge), so its statement reads as the bill; the business paying it, what was paid (charge =
  Paystack's fee + Fowlex's charge). Whatever is left between them (Fowlex's charge, and Paystack's
  real fee differing from the estimate) is Fowlex's own, so reconciling still matches to the kobo.

Money in (`src/lib/wallets/deposits.ts`):

- Everything paid into Fowlex's Paystack for a business is a `Collection` (purpose `invoice`: the
  pay link's checkout and transfer account, the order link's invoice, Sell now, the portal; or
  `top_up`: the business filling its own wallet), saved waiting with its `walletId` before Paystack
  is asked, with `businessId` and `wallet` in Paystack's metadata. Paystack refusing to start it
  expires it; Paystack not answering leaves it waiting for the job.
- `settleDeposit(reference)` (= `settleByReference`; the `charge.success` webhook, the page's
  check, the job) verifies with Paystack, then in one transaction claims the collection (waiting
  or expired: late money still counts), records the invoice payment (`recordPayment(..., {
session })`, receipt sent after commit with `announcePayment`) and posts the landing
  (`postPaymentLanded`, category `payment`, or `deposit` for a top-up), by the collection's own
  `feePaidBy` (null, from before the setting: the business). The customer paying the fee: a
  checkout asks Paystack for the bill (its checkout adds the fee; verify's `amount` is bill + fee,
  `requested_amount` the bill), a transfer account (`/charge` with `bank_transfer`, which Paystack
  doesn't add the fee to) asks bill + fee (`amountKobo`, the bill in `invoiceKobo`); the invoice is
  paid by the bill, never the fee; the wallet gets the bill (a top-up: the whole top-up); paid less
  than the bill, the business carries the fee on what came. The business paying it: it carries
  Paystack's real fee (verify's `fees`, via `withPaystackFee`). Fowlex's charge is the schedule's
  (none on a top-up). What the business carried (Fowlex's charge, and Paystack's fee when it pays
  it) is then booked once as its bank-charges expense. `paidKobo` keeps what was really paid.
- The settle pass (`settleWallets` in `src/lib/wallets/jobs.ts`) settles collections still waiting
  2 minutes after they were made, and expires unpaid ones (a transfer account at its expiry, a
  checkout after a day). It's safe on any schedule and runs from `/api/cron/wallets` (daily at
  04:15 UTC: Vercel Hobby allows a cron only once a day; on Pro, set it back to every 10 minutes,
  `*/10 * * * *`, a one-line change in `vercel.json`), at the start of the daily billing cron, and
  for one business when its Finance page opens.
- Top-ups: `POST /api/wallet/top-up` (owners and finance, `online_payments`; ₦100 to ₦10,000,000,
  card or transfer; a card returns to `/wallet?topup=`) and `GET /api/wallet/top-up/[id]`; the
  wallet page's `TopUp` (`src/components/wallet/wallet-panel.tsx`) starts one. With the customer
  paying Paystack's fee, the business pays it on top (a transfer account asks top-up + fee) and the
  wallet gets the whole top-up.

The wallet page (`/wallet`, `src/lib/wallets/statement.ts`; `wallet.read`: owners and finance, and
`online_payments`, the nav's "Wallet" with its lock): balance, held, can be spent, money in (after
charges) and out (with them) this month (`walletOverview`), Top up, the withdraw section, and every
movement with its charges in the data table, a page at a time (`walletPage`,
`GET /api/wallet/transactions?from&to&kind&direction&q&page`, the filters kept in the address). Lines that moved the balance are ordered by `settledAt`, so the last
one's `balanceAfter` is the wallet's balance; held ones show with no balance after. The statement
(`walletStatement`: the balance before the first day, each movement, the balance at the end; to today
the closing is the wallet's) downloads as a PDF in the business's brand or CSV
(`GET /api/wallet/statement?from&to[&format=csv]`). Finance shows `WalletPanel`, a summary card
linking here; `/balance` redirects here.

Money out (`src/lib/wallets/payouts.ts`, `src/lib/payouts/service.ts`):

- Paying an expense, a supplier or a month's pay (`payExpense`, `payRun`) comes out of the business
  wallet. In the transaction that saves the `Payout` (reference
  `fwx-<expense number>-<attempt>-<businessId>`, Fowlex-wide and Paystack's idempotency key),
  `holdPayout` holds `chargesForBusiness(..., "payout")`'s total on the wallet as a processing
  `payout` line (`Payout.walletTxId`, `Payout.charges`); not enough available is a 409
  `insufficient_funds` and nothing is saved or sent. Only then is Paystack asked.
- The payout's `settle()` moves the wallets in its own transaction: success → `payoutSent` (the hold
  settles; the platform wallet is debited the amount plus Paystack's actual fee, the schedule's when
  Paystack says none); failed (or refused at once) → `payoutUndone` releases the hold; reversed
  after it landed → both lines reversed (the business gets back all it paid). The business pays the
  charges it was shown; the difference from Paystack's actual fee is Fowlex's. A payout from before
  wallets (`walletTxId` null) moves nothing.
- Paystack not answering leaves the payout pending and held; the settle pass
  (`settleWaitingPayouts`) verifies every pending or OTP payout past 2 minutes and settles or
  releases it.
- Confirm steps: the expense sheet (`payPreview`: wallet `balanceKobo`, `enough`) and payroll's
  `PayRunSheet` (`GET /api/payroll/[id]/pay`, `payRunPreview`: each person, `sumCharges` of every
  transfer, the wallet). Paying payroll needs `payroll` and `online_payments`.
- Tests fund a wallet with `fundWallet()` (`src/test/money.ts`; `moneyFarm()` starts with
  ₦10,000,000).

Manual payments (a business without `online_payments`, the default for a plan without it):

- It records payments by hand: bank transfer, cash or POS (`PAYMENT_METHODS`; `paystack` is what
  lands online). Customers see its own bank account (`farmBankOf(settings)`, Settings' bank
  fields) instead of Pay now: the pay page (`payPage().bank`, `online: false`), the invoice email
  and overdue reminders (no pay link, "Pay by bank transfer"), the PDF ("How to pay") and the portal
  (no `PayNow`). Finance shows the quiet `WalletPromo` card (what online payments and the wallet
  add; owners get a link to `/settings/billing?feature=online_payments`) where the wallet would be.

Withdrawals (`src/lib/wallets/withdrawals.ts`, `src/lib/wallets/security.ts`; the wallet page's
`WithdrawSection`, `src/components/wallet/withdraw-section.tsx`; the console's `/withdrawals`):

- Who: owners (`wallet.withdraw`), and finance only when an owner turns on "Finance may withdraw"
  (`WalletSecurity.financeMayWithdraw`, `mayWithdraw()`). Every route needs `online_payments`.
- Where to: only the business's one bank account (`WalletSecurity.bank`), checked with Paystack's
  resolve (the bank's name for it is kept) and made a transfer recipient. Adding or changing it
  (owners) takes the password and a two-step code, emails every owner, and blocks withdrawals for
  48 hours (`bankChangedAt`, 409 `bank_wait`); a withdrawal asked for before a change is cancelled
  instead of sent.
- Proof each time: the person's withdrawal PIN (`WithdrawalPin`, per membership, six digits, not a
  pattern, bcrypt like a password, locked 30 minutes after 5 wrong tries; set or reset with the
  password and a code) and a two-step code. The code (`VerificationCode`) is six digits by email
  (the business app has no authenticator), SHA-256 stored, one purpose (`withdraw`, `approve`,
  `bank`, `pin`, `settings`), 10 minutes, single use, 5 tries, one per 30 seconds and five an hour
  per person. `secondStep` is the seam for an authenticator (TOTP) later; `notifyOwners` sends on
  `CHANNELS` (email only: there's no SMS provider, which joins there).
- Limits per country (`withdrawalRules(region)`: `moneyConfig(region).withdrawal` defaults, ₦1,000
  least, ₦5M at once, ₦10M in 24 hours, review above ₦2M, review from the 4th in an hour), changed
  on the console's Withdrawals page (`withdrawals.freeze`, reason, audited as `withdrawal_rules`),
  saved in `PlatformSettings.withdrawalRules`.
- Second person: above `WalletSecurity.approvalAboveKobo` (owners set it; null is off) another active
  owner approves with their own PIN and code (`approval`, never the one who asked, 24 hours then
  `expired`); with no other owner it goes to Fowlex's review instead.
- Fowlex's review (`review`, `withdrawal.review`, reason, audited): the business's first withdrawal,
  above the country's review amount, a device not seen for that person (`WithdrawalPin.devices`, a
  hash of the browser, added when one of theirs lands), more than `maxPerHour` in an hour.
- Freezing (`withdrawals.freeze`, reason, audited): one business (`WalletSecurity.frozen`) or every
  business (`PlatformSettings.withdrawalsFrozen`): 423 `frozen` for new ones; approved ones stay held
  and unsent until unfrozen (the settle pass sends them then).
- Safe sending: the screen makes one key per request (`key`, unique per business); the reference
  (`referenceFor`: `fwx-wd-<businessId>-<hash of key>`, ≤ 50 characters) is Paystack's idempotency
  key. The same key again returns the same withdrawal (a double tap at once too: the code it spent
  is accepted for the same request). The total is held (`holdPayout`, category `withdrawal`) in the
  transaction that saves the `Withdrawal`, whatever it then waits for; `sendWithdrawal` claims it
  once (`sentAt`) before asking Paystack; `settleWithdrawal` follows Paystack's answer like a payout
  (`payoutSent`/`payoutUndone`) and books the charges as a bank-charges expense
  (`withdrawal-fee`). `rejected`, `expired` and `cancelled` release the hold. Every withdrawal and
  how it ended is emailed to every owner.
- The settle pass expires old approvals, sends ready ones and verifies sent ones
  (`settleWaitingWithdrawals`); Treasury's Waiting list and Check include sent withdrawals; the
  `transfer.*` webhook tries a payout, then a withdrawal (`syncWithdrawal`).

Treasury (`src/lib/wallets/treasury.ts`, `src/lib/wallets/checks.ts`; the console's `/treasury`):

- Fowlex's Paystack is the platform's: the farm's Balance page, its API, `src/lib/balance/service.ts`
  and `/api/cron/balance` are gone (`/balance` redirects to the wallet page; `BalanceEntry` and
  `PaystackAccount` stay, read-only, for history). Treasury (read with `payments.read`) shows
  Paystack's live balance beside the platform wallet (NG/NGN, `PAYSTACK_REGION`), the difference
  (₦0 when the mirror holds), what businesses hold and Fowlex's own, both ledgers, and the funding
  (top-up) account (`Treasury` model, one per wallet mode; saved with `wallet.correct` and a reason).
- Open the wallets (`openWallets`, super admin, reason, audited as `wallet.correct`/`opening`, once
  per mode): reads Paystack's live balance, sets the platform wallet to it with an `adjustment`, and
  opens the wallet of the business that kept the Balance book (`bookOwner`: its PaystackAccount or
  BalanceEntry rows, never its name; refused if several) at that balance less what business wallets
  hold, so `ours` starts at ₦0. Migration `2026-12-26-balance-history` copies the old book to the
  platform wallet as `imported` lines (original dates; status `imported` never moves a balance).
  The order is in `docs/migration.md`.
- Funding: once open, `syncTreasury` (daily `/api/cron/treasury`, every webhook, Check Paystack now)
  books top-ups on Paystack's ledger as `funding` credits on the platform wallet (`ledger:<id>`,
  once). Subscription refunds (`refund.issue`) are held on the platform wallet (`holdRefund`) and
  settled or released with Paystack's answer, once the wallets are open.
- Waiting for Paystack: Treasury lists collections, top-ups and payouts still waiting, across
  businesses (`waitingMoney`), with Check (one) and Check all (oldest 20, `CHECK_AT_ONCE`) through
  `checkWaitingMoney` (`payments.check`): the settle pass's own paths (`settleDeposit`,
  `syncPayout`), one admin audit entry per run, a Paystack failure on one leaving it waiting.
- Three numbers per currency, always together (Treasury's Balances): the platform wallet (must
  equal Paystack), what businesses hold (every live business wallet; what's on its way out shown
  within it) and Fowlex's own (`ours` = platform − held, a loss shown as it is).
- Reconciling (`src/lib/wallets/reconcile.ts`, daily `/api/cron/reconcile` at 04:45 UTC after the
  funding sync; on Vercel Pro it can run several times a day; and Reconcile now, `payments.check`):
  every Paystack balance ledger row since the wallets opened is read once into `PaystackLedgerRow`
  with a key (the reference of its transaction, transfer or refund, asked of Paystack by
  `referenceOfRow`; `ledger:<id>` for funding; else `row:<id>`), and every platform wallet line that
  moved its balance has one (`lineKey`: its Paystack reference, a reversal with what it reverses, a
  correction with the key in `details.reconciles`). Key by key the two must agree; any that doesn't
  (a Paystack row Fowlex never booked, such as a transfer from the Paystack Dashboard or a Paystack
  service charge; a line Paystack never moved; different amounts) is a difference kept on
  `Treasury.reconcile` and raised on the Treasury page with both sides' rows, with whether the
  platform wallet's own lines replay to its balance. Staff (`wallet.correct`, reason, audited)
  correct it with an adjustment (`correctDifference`), link Paystack's rows to the line booked under
  another key (`linkDifference`, kept in `Treasury.links`), or reverse a line booked by mistake
  (`reverseLine`). Refunds are booked with the refunded payment's Paystack reference, as Paystack's
  ledger names them. The simulator's ledger moves for payments, transfers and refunds like Paystack's.
- Finance and the overview show the business's wallet (`bookByMonth` from its ledger lines,
  `walletKobo`), not a Paystack book.

Fowlex's own withdrawal (`src/lib/wallets/own-withdrawal.ts`, `PlatformWithdrawal`; Treasury's
"Fowlex's own withdrawal" panel):

- `treasury.withdraw` (the treasury role, super admins) with the staff member's withdrawal PIN
  (`PlatformUser.withdrawalPinHash`, set with their password and authenticator code; locked 30
  minutes after 5 wrong tries), an authenticator code each time (`confirmWithAuthenticator`: the
  console's TOTP, a code used once) and a reason; audited as `treasury.withdraw`/`withdraw`.
- Only to the company bank account (`Treasury.companyBank`, checked with the bank, a Paystack
  recipient; set with an authenticator code and a reason, audited as `company_bank`), and nothing for
  48 hours after it changes.
- Never more than `ours` less what the platform wallet already holds (refunds and own withdrawals on
  their way), with Paystack's transfer fee on top (`largestWithdrawal`): held money can't leave.
- Held on the platform wallet (amount + the schedule's fee, reference `fwx-own-<hash of key>`, the
  console's key per request), then sent; `settleOwn` settles (a different actual fee is booked as a
  `fee` line under the same Paystack reference, so reconciling matches), releases or reverses it.
  The webhook, `syncOwnWithdrawal` and the settle pass (whole pass only) follow Paystack's answer.

Fowlex's charges are only collected once money flows through wallets (5.6–5.8). Until then, keep
them at ₦0. Screens already show them.

## Help and support

The help centre (`/help`, every signed-in role but customers) is short guides in Markdown, written and
published by Fowlex's staff in the console (Help, `help.edit`), so a fix needs no release.

- Guides (`src/models/help-article.ts`) are Fowlex's, outside the tenant guard like plans: slug,
  title, one line, a topic from `HELP_CATEGORIES`, the body, search words, the screens it explains
  (`HELP_SCREENS`, `src/lib/help/catalog.ts`), who it's for (`roles`, empty is everyone), order,
  draft or published. Every change goes through `adminAction` (`src/lib/help/admin.ts`); only
  drafts are deleted. The app reads them fresh on each request (never cached), so an edit shows at once.
- The Markdown (`src/lib/help/markdown.ts`) is parsed to a tree and drawn with React: no HTML ever
  reaches the page, and links and pictures are https or paths in the app only. Pictures upload to
  Blob under `help/` (`storeHelpImage`), served from `/api/help/images/<id>`; the seeded guides'
  screenshots are committed in `public/help/shots/`.
- Search (`src/lib/help/search.ts`) is in memory over the published guides: typos, plurals,
  farmers' words (`SYNONYMS`: bags → feed, drugs → medicine), title and keywords above the body.
- The first guides are seeded by migration `2026-12-28-help-guides` (`src/lib/help/seed-guides.ts`),
  insert-if-missing by slug: a guide staff changed is never overwritten. A new guide is written in
  the console, not seeded.
- "Was this helpful?" is one answer per account (`HelpVote`), counted on the guide.
- "How this works" (`HelpLink`, `src/components/help/help-link.tsx`): `PageHeader help="/path"` and
  `Sheet help={<HelpLink screen="sheet:…" />}` open the screen's guide in a sheet without leaving it.
  Which guide is the first published one listing that screen in `pages`, for the person's role
  (`screenGuides`, `src/lib/help/screens.ts`, from `/api/help/screens`, asked once a session); no
  guide, no link. A new main page gets its `help` and a guide that lists it (a test walks the nav).
- Contacting support: the header's Help menu (and Contact Fowlex in the account menu) offers
  WhatsApp (wa.me, naming the business) and email when set (`PlatformSettings.supportWhatsapp`,
  `supportEmail`, console Settings, `support.reply`), and "Send us a message" (`/help/contact`). A
  message is a `SupportRequest` (`src/models/support-request.ts`, the business's, deleted with its
  data, not in its audit log) with the account, business, role, plan, page (`?from=`), app version
  and browser attached; five an hour per person; an email receipt, and a copy to the support email.
- Staff answer in the console's Support inbox (`support.reply`, `src/lib/help/support-admin.ts`):
  open first, a reply is kept in the thread and emailed from Fowlex (`sendFowlexTemplate`), plus
  status, who's on it and private notes, all through `adminAction`. The person reads the thread at
  `/help/messages`.

## Every day on Fowlex (Phase 12)

Bring people back daily: reminders only as phone notifications (never email), a weekly email with
the farm's week, and a summary screen that taps through to everything.

- Phone notifications (12.1, `src/lib/notify/`): web push to the installed app (Android; iPhone from
  iOS 16.4 once on the Home Screen; desktop browsers). Keys in `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/
  `VAPID_SUBJECT` (none set: nothing is sent, and My account says so). One `PushDevice` per
  subscription (the account's, not a business's; moves to whoever allowed it last; dropped on a 404 or
  410 from the push service). `notify(accountId, { kind, title, body, url, tag }, { timeZone })` is
  the one way to send: it honours the person's choices (`Account.notify`: `log` on by default) and
  quiet hours (`quietFrom`/`quietTo`, "HH:MM" in the business's time, default 21:00 to 06:00); a
  `test` ignores both. Tests swap the sender with `setPushSender`. The service worker shows it and
  opens its `url` on a tap. My account's `NotificationsPanel` turns it on per phone, sends a test
  (`RULES.notifyTestAccount`, five an hour), and sets the choices; an iPhone not yet on the Home Screen
  is shown how first. After a saved log, `NotifyNudge` offers reminders once per phone.
- Daily log reminder (12.2, `src/lib/notify/log-reminders.ts`): each farm has a "Daily log by" time
  (`Farm.logTime`, 05:00 to 12:00 in `LOG_TIMES`, default 07:00, in Settings → Farms). While a house
  with birds has no log covering the day, the hourly job `log-reminders` (`/api/cron/log-reminders`)
  reminds whoever logs it at that time (staff, else managers, else owners), then the farm's managers at
  16:00 and its owners at 19:00, through `notify` (so choices and quiet hours hold). Each stage is
  claimed once per farm and day (`ReminderSent`, `log:<farm>:<day>:<stage>`, kept a week); a late run
  sends only the latest stage due. Read-only businesses are skipped. Vercel Hobby runs crons once a
  day, so GitHub Actions calls it hourly (`.github/workflows/log-reminders.yml`, secrets `APP_URL` and
  `CRON_SECRET`); on Vercel Pro it can move to `vercel.json`.
- How often farms use Fowlex (12.5, `src/lib/admin/metrics.ts`: `businessHabits`, `fowlexHabits`):
  days logged in the last 7 and 28 Lagos days per farm (any log covering the day, worked out from
  `DailyLog`), and days each owner opened Fowlex (`ActivityDay`, `src/models/activity-day.ts`: one
  row per business, account and Lagos day, upserted by `noteOpened` in `src/lib/usage/opened.ts` from
  `requireSession` and `requireUser`, at most once a day per server and person; never on a support
  visit or for customers; kept 90 days, deleted with the business). The console's dashboard shows
  farms with birds logging 6+ of 7 days and owners opening it 3+ of 7 days, and the farms going
  quiet (the longest without a log first; 3 days or more is worth a call), each linking to its
  business; each business's Overview shows its farms (5/7, 19/28) and owners.
- The week by email (12.4, `src/lib/notify/weekly.ts`, `weeklySummary` in the templates): Mondays at
  07:00 Lagos (`/api/cron/weekly`, Vercel's cron, `0 6 * * 1`), last Monday to Sunday against the week
  before: days logged of the days each house had birds (a note when short), birds, deaths, feed, sold
  (`orderSums`), money in (payments) and out (expenses paid), what customers owe (`invoiceAnalytics`),
  and what's coming (vaccines, sales, feed to buy), with links and a button to `/today`. To owners and
  to managers who turn it on (`Account.notify.weekly`, null follows the role: `wantsWeekly`), over the
  farms each works on; sent once per person a week (`ReminderSent`, `weekly:<business>:<account>:<monday>`);
  a business with nothing in the week is left alone. Turned off in My account's Notifications.
- Today (12.3, `/today`, `src/lib/today/service.ts`, first in the nav, `batch.read`): the farm in view
  (or every farm) at a glance. "Needs you" first (houses not logged, vaccines due, stock running low,
  invoices overdue), then one tile a part, each opening its own screen: birds alive and died today,
  houses logged today, feed's days left (the Inventory screen's own figure for one farm) and used today,
  eggs today (layers only), sold in the last 7 days (`orderSums`, linking to Sales on those days) and
  owed to you (`invoiceAnalytics`). Each part follows the role's permissions. Its guide is
  `today-at-a-glance` (migration `2027-01-02-today-guide`). It's timed in the load test. Owners and
  managers start on it: `homeFor` is `/today` for them, sign-in goes to the `home` it answers when no
  page was asked for, and the installed app opens `/start` (`manifest.ts`), which the proxy sends to
  each person's home.

## Rate limits

Counts live in MongoDB (`RateLimit`, a TTL collection, one `$inc` per try; no Redis), kept by
`src/lib/rate-limit`: each rule in `RULES` (limit, window, message) counts by address (`ipOf`) or
account, stored only as a hash. Over the limit is a calm 429 `rate_limited` with `Retry-After`.

- `limit(rule, who)` counts and refuses; signing in counts only wrong tries (`ensureUnder` before,
  `count1` after a wrong password or code), on top of the account's own lock (5 in a row, 15 minutes).
- In `apiRoute`/`adminRoute` a `RateLimited` throw becomes the 429; routes outside them use
  `refusal429`. Public pages (pay link, order page) use `pageWait` and show `BusyPage`.
- A new public door (no session, or one that sends email or starts a payment) gets a rule.

## Errors and uptime

- Sentry (`@sentry/nextjs`) runs only when `SENTRY_DSN` (server: app and console) or
  `NEXT_PUBLIC_SENTRY_DSN` (browser) is set: `src/instrumentation.ts`, `src/instrumentation-client.ts`
  and `reportError` in the error screens load it on demand; without a DSN nothing is loaded. Source
  maps upload only with `SENTRY_AUTH_TOKEN`.
- Every event, transaction and breadcrumb passes `scrubEvent` (`src/lib/observability/scrub.ts`):
  tags `businessId`, `userId`, `route`, `app` only; no names, emails, phones, amounts, bodies,
  cookies, queries, extras or stack variables. `requireSession`/`requireAdmin` tag the request
  (`tagRequest`). Never put personal data in an error's message on purpose all the same.
- `/api/healthz` (and the console's own, `admin…/api/healthz`) pings the database: 200 `{ ok: true }`
  or 503, no sign-in, never cached. The owner's monitor and status page: `docs/operations.md`.

## Two-step sign-in, passkeys and devices

- People in the app (`Account`) may use any mix of an authenticator app (TOTP, the console's
  `src/lib/admin/totp.ts`, secret encrypted with `ADMIN_TOTP_KEY`), passkeys and ten backup codes
  (hashed, each once, made with the first strong method). Two-step is on with an authenticator or a
  passkey (`src/lib/auth/two-step.ts`). The last strong method can't be removed (409 `last_method`).
- Passkeys (`src/lib/webauthn`, `@simplewebauthn/server`; model `Passkey`, owner `account` or
  `platform`): the relying party is the request's host (`relyingPartyOf`), never a fixed domain, and
  the origin must be exactly the request's. Discoverable, user verification required, so a passkey
  is both steps. Challenges (`WebAuthnChallenge`) are spent once and last 5 minutes; a use count
  that goes backwards is refused and logged (`passkey_refused`; synced passkeys' 0 is fine).
- Signing in: a password with two-step on answers `next: "two-step"` and the 10-minute
  `fowlex_two_step` cookie, never a session (`askSecondStep`); `/api/auth/two-step` (code or backup
  code) and `/api/auth/passkey` (`purpose: "sign-in" | "two-step"`) finish it. Password resets and
  invite accepts go through the same step. Wrong codes count with wrong passwords.
- Owners and finance (`TWO_STEP_ROLES`) must have it: `CurrentUser.twoStep` is `grace` (7 days of
  "Not now", `twoStepGraceUntil`) then `due`. The shell shows `TwoStepGate` in place of the page,
  and `requireSession` refuses everything but `/api/account` and `/api/auth` once it's due.
- Devices: each session carries `sid`, a `DeviceSession`; `/security` lists them and signs one or
  every other out. Account routes (`/api/account/*`, `requireSelf`) are refused on support visits.
- Console: staff sign in with a passkey alone, or use one instead of the code; a first sign-in can
  set up a passkey instead of an app. Their own passkeys are at `/security` (account menu). Staff
  reset a colleague's methods (Staff, reason, `staff.manage:reset_authenticator`) and a business
  person's two-step (business page → People, `support.reply:reset_two_step`), both audited.

## My account

- App: `/account` (account menu, and a tab in Settings), every role's, never on a support visit
  (`requireSelf`). Name and phone (`updateProfile`, copied onto memberships), a small photo kept on
  the `Account` (`photo`, at most 200 KB, shrunk in the browser; `/api/account/photo`), the email
  (`requestEmailChange`: a code to the new address and a word to the old; `confirmEmailChange`
  moves the account and every membership only with that code, and tells the old address), the
  password (`changePassword`: the current one first, sign-up's rules; every other device signed
  out, this one re-signed; emailed `passwordChanged`), then 8.1's sign-in methods and devices.
- Forgot password: one link at a time, single use, an hour (`RESET_MINUTES`); the same answer
  whether or not the email exists; rate-limited (8.2); a reset ends every device and emails the
  person; then two-step if it's on.
- Console: `/account` (account menu): name, password (current first, 12+ characters, every other
  session ends), passkeys, the authenticator app (set up beside a passkey, removed only while a
  passkey stays) and new recovery codes. A forgotten console password is never reset by email: a
  super admin uses Staff → Give a new password (reason, `staff.manage:reset_password`, audited;
  `resetPlatformPassword`, so the authenticator and passkeys go too), or `yarn admin:reset-password`
  for the last super admin.

## Security

- The review, its findings and the penetration-test brief: `docs/security-review.md`.
- Every response carries `securityHeaders()` (`src/lib/security/headers.ts`, via `next.config.ts`):
  CSP, HSTS, no framing, nosniff, referrer and permissions policies. A new outside origin (a script,
  an API the browser calls) goes in the CSP there, with its test.
- Uploads are checked by their first bytes (`isWhatItSays`, `src/lib/security/sniff.ts`), never the
  declared type alone; tests make real ones with `realFile()` (`src/test/files.ts`).
- The app's proxy refuses a change whose `Origin` isn't its own host, like the console's.

## Marketing site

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

## Feature usage

## Speed with many businesses

- Every index on a business-level model starts with `businessId`, on a farm-level one with
  `farmId`; anything else is listed in `src/models/indexes.test.ts` with its reason (a public token
  or Paystack reference, a parent record's id, or Fowlex's own scan across businesses). `deletedAt`
  is never indexed alone. A schema's level is `levelOf(schema)` (basePlugin keeps it).
- `src/lib/load.test.ts` seeds 200 businesses with a year of records each (`src/test/load.ts`) and
  holds the Overview and every list's service under a second. `yarn load` runs it and prints the
  timings (`LOAD_BUSINESSES` for fewer or more).
