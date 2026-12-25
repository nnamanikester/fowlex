# Billing

How a business pays Fowlex: subscriptions, prices, deals, trials, renewals, failed payments, plan changes, invoices, cancelling, retention and the console's tools.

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
