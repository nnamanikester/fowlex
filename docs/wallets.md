# Wallets and ledger

How Fowlex holds money for businesses: wallets, the ledger, charges, money in and out, manual payments, withdrawals, treasury and Fowlex's own withdrawal.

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

## The ledger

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

## Charges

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

## Money in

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
  checkout after a day). It's safe on any schedule and runs from `/api/cron/wallets` (every 10
  minutes, `*/10 * * * *`, which needs Vercel Pro: Hobby allows a cron only once a day), at the start
  of the daily billing cron, and for one business when its Finance page opens.
- Top-ups: `POST /api/wallet/top-up` (owners and finance, `online_payments`; ₦100 to ₦10,000,000,
  card or transfer; a card returns to `/wallet?topup=`) and `GET /api/wallet/top-up/[id]`; the
  wallet page's `TopUp` (`src/components/wallet/wallet-panel.tsx`) starts one. With the customer
  paying Paystack's fee, the business pays it on top (a transfer account asks top-up + fee) and the
  wallet gets the whole top-up.

## The wallet page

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

## Money out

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

## Manual payments

Manual payments (a business without `online_payments`, the default for a plan without it):

- It records payments by hand: bank transfer, cash or POS (`PAYMENT_METHODS`; `paystack` is what
  lands online). Customers see its own bank account (`farmBankOf(settings)`, Settings' bank
  fields) instead of Pay now: the pay page (`payPage().bank`, `online: false`), the invoice email
  and overdue reminders (no pay link, "Pay by bank transfer"), the PDF ("How to pay") and the portal
  (no `PayNow`). Finance shows the quiet `WalletPromo` card (what online payments and the wallet
  add; owners get a link to `/settings/billing?feature=online_payments`) where the wallet would be.

## Withdrawals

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

## Treasury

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

## Fowlex's own withdrawal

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

## Fowlex's charges for now

Fowlex's charges are only collected once money flows through wallets (5.6–5.8). Until then, keep
them at ₦0. Screens already show them.
