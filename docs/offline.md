# Works without internet

Fowlex is used in the pen and on the road, where the signal comes and goes. This page says how the
app keeps working with none: what's kept on the phone, how saves wait and send, and what still needs
a signal. Phase 18; 18.1 is the foundation every area builds on.

## What's kept on the phone

Everything is kept per person and business, in one store each: an IndexedDB database named
`fowlex:<accountId>:<businessId>` (`src/lib/offline/store.ts`). A browser without IndexedDB keeps the
same thing in localStorage under that name (files as data URLs), so nothing is lost there either.
Each store has three shelves:

- **outbox**: the saves waiting to send, and those the server refused.
- **files**: what a save carries with it, such as a receipt photo taken with no signal (a blob).
- **snapshots**: what was last seen, so a screen opens with no signal.

A phone may be shared. The outbox reads only the store of the person and business signed in now
(`setOutboxOwner`, from the signed-in layout), so nobody ever sees another person's saves, and the
server refuses a save sent under someone else's session (409 `saved_by_someone_else`).

## The outbox (`src/lib/offline/outbox.ts`)

- **Saved first.** `sendOrKeep(url, body, { requestId, label, ... })` sends at once with a signal; with
  none (or when what it needs is still waiting), it keeps the save on the phone and answers `queued`.
  A flow's done screen then says "Saved on this phone" and "It sends by itself when you're online." (`FlowDone
offline`, `SAVED_ON_PHONE`), never a spinner that waits.
- **POST, PATCH and DELETE.** A change carries the record's `version` (the `__v` its form loaded), so a
  change made on another phone since comes back as a conflict (409 `stale`), not a silent overwrite.
- **Files.** `files: [{ field, file }]` uploads each file just before its record and puts the upload
  into that field of the body; with no signal the file is kept in the store and uploaded when the
  save sends. Once uploaded, the save is kept without it, so a resend never uploads twice.
- **In order.** Saves send oldest first, one at a time. What depends on another save (`after`, a sale
  to a customer added offline) waits until it lands, and is held while it's refused. Ids are made on
  the phone as ObjectIds (`newObjectId`, 19.4), which the server keeps, so nothing needs swapping
  when the first lands.
- **Sent once.** Every save has its request id. Adds keep it as `clientRequestId`, with a unique
  partial index under the business or farm, and look it up with `requestIdOf` and `sentBefore`
  (`src/lib/offline/once.ts`): sent again, the server answers with the record it already made. A
  change or removal sends its request id in the `x-fowlex-request` header too; every API route
  (`apiRoute`, through `changedOnce`) remembers it once it went through (`AppliedChange`, kept 60
  days), so the same change sent again is answered as done, and a removal sent again is still
  removed (a 404 on a resent removal counts as done).
- **Older phones.** Saves kept by the localStorage outbox (`fowlex_outbox`, its refusals, and the
  daily log's own before that) move into the person's store once, when they're signed in
  (`src/lib/offline/legacy.ts`). Saves from before the outbox kept who made them can't be matched
  to anyone: they're dropped and listed once, so they can be recorded again.

## Saying where things are

- The header shows how many saves are waiting, and its list says what each is in a few words.
- A list shows records still on the phone with "On this phone" (`useWaiting`, `OnThisPhone`), and a
  simple total they change is "about" until the server agrees (`About`).
- With no signal, the app says "You're offline" and "What you record is kept on this phone and
  sends when the signal is back. Payments, codes and sign-in wait for a signal."

## When the server says no

A refused save is kept under **Not sent**, in plain words worded from its code (`refusalOf`,
`src/lib/offline/refusals.ts`), and thrown away only by hand:

- **A mistake in the answers** (400): "Fix it" opens its flow again with its answers filled in
  (`reopen` on the save, `reopenStuck`), and once it's saved afresh the refused one goes.
- **Changed on another phone since** (409 `stale`): "Keep mine" sends it again over the version
  saved now; "Keep what's saved" throws it away.
- **Another conflict** (409, such as the day already logged): its own words, and Fix it where there's a flow.
- **Not allowed** (403 `forbidden`): kept so it can be shown to an owner, who can record it.
- **The plan** (`limit_reached`, `feature_locked`, `feature_paused`): what, and to an owner, See the plans.
- **A business that only reads** (403 `read_only`): nothing is refused; everything waits on the phone
  until the subscription is paid, and the list says so.
- **Signed out on the server** (401): everything waits, and the list asks them to sign in again.
- An add refused (a name already taken) is put right in place: another name, or the one already there
  (19.4, `StuckAdd`).

## Snapshots (`src/lib/offline/snapshots.ts`)

- One entry per farm, part and its arguments (`snapshotId`), with when it was taken. At most
  `SNAPSHOT_CAP` (300) per store; the oldest taken go first. Saves waiting to send are on another
  shelf and never dropped.
- A part needed offline draws through a view that takes plain data, inside `<Snapshotted>`
  (`src/components/offline/snapshot-part.tsx`): with a signal it draws the server's data and keeps it;
  without, it draws the newer of the page's own copy and the snapshot, with "As of 09:14" (`AsOf`).
  Never seen on this phone, it says so calmly.
- A part that reloads on the phone uses `fetchOrSnapshot(url, key)` as its React Query `queryFn`.
- **Choices**: what forms pick from (open batches, houses, items, customers, suppliers, expense
  categories, the price list, staff), one snapshot per farm from `GET /api/offline/choices`
  (`choicesFor`, only what the person may read), kept afresh on each visit with a signal and after
  every save that sends (`refreshChoices`); flows read it with `useChoices()`.

## Batches and houses (18.4)

- **A batch made offline, used offline.** Chicks go in (or are booked) with the batch's id made on the
  phone (`id`, taken by `createBatch` as its `_id`; sent again, the same batch). Until it lands it's
  "New batch, House 2, placed today (number when it sends)" on the batches page (`batchesOnPhone`,
  `onPhoneWords`, `src/lib/batches/on-phone.ts`): its code (B-2026-05) is the server's. The daily
  log offers it at once (`useBatchesOnPhone`), its log waiting behind it (`after`); a flow that adds
  a batch inside another gets it back the same way.
- **The chicks' cost** is booked with the batch on the server, in the same request, so they land
  together or not at all.
- **Picking chicks up and closing a batch** save through the outbox with the batch's version, after
  anything of the batch's still on the phone. Deaths and culls logged on this phone count towards
  every bird being accounted for before it closes (`goneOnPhone`).
- **What the server asks to check** (a house over its room, resting, an old date) comes back as a
  refusal with its reasons and **Send it anyway** (`needs_confirmation`, sent again with `confirm`).
- **The plan's room** (`active_batches`, `houses`) is checked by the server; refused, the batch says
  so plainly ("The plan has no room for another.") and what waits on it is held, never lost.

## Customers, sales and orders (18.8)

- **A customer added offline is used offline** (19.4): a sale or an order to them is saved behind them.
- **What's sold comes off at once.** Sell now and orders for today or before, waiting on this phone,
  come off the birds, trays and chicks for sale: each batch its own, then from any batch oldest first,
  as the server takes them; the Sales page says "About 90 birds free." until they send
  (`lessSoldOnPhone`, `src/lib/sales/on-phone.ts`). The price list comes from the page, or from the
  choices snapshot when the page brought none.
- **Never more than is left.** Sell now won't count past what's left on the phone, and the server checks
  again: refused, it says what's really left ("There are 100 birds free to sell.") and is kept to throw
  away by hand.
- **Numbers come from the server.** A sale or order waiting on this phone is listed first on the orders
  list as "Order (number when it sends)", with "On this phone".
- **Orders change offline**: delivered (packed and picked up), changed or deleted through the outbox,
  with the order's version; so are a customer's changes, archiving and deleting.
- **Online only**: the farm's transfer account in Sell now (and Pay now) is offered but calmly off with
  no signal: "Needs a signal. Take cash, or say they'll pay later: that's kept on this phone." Cash, bank
  and POS payments are recorded offline.

## Today and the Overview (18.2)

The first screens people open draw from what this phone last saw when there's no signal.

- **Each part keeps its snapshot as it's drawn.** Today's needs and tiles and the Overview's money
  board, low stock and pick-ups draw through a client view (`today-on-phone.tsx`,
  `overview-on-phone.tsx`) inside `<Snapshotted>`, keyed by the farm in view (or every farm) and
  the part (the money board by its period too). Offline, Today says "As of 09:14" once, above what
  needs doing; the tiles say nothing more.
- **What needs doing works offline.** A task done from Today is that area's own flow, kept on the
  phone like any other save; its row ticks at once: a house not logged today whose log is waiting on
  this phone reads "Logged on this phone. It sends by itself when you're online." (`doneOnPhone`, the
  need's `onPhone`), or "(1 on this phone)" while others are still to log.
- **Low stock and pick-ups count what's waiting.** Stock used on this phone comes off at once, "about
  4 bags left" (`usedOnPhone`); chicks picked up on this phone read "Picked up, on this phone"
  (`pickedUpOnPhone`).
- **Getting started ticks only from the server.** Its items tick from records the server has, never
  from what's waiting on a phone, so it never says something is done that isn't.

## The daily log (18.3)

The log saves through the outbox like everything else: its own outbox view (`useLogOutbox`) and
its banners are gone; the header counts what's waiting and the done screen says it's on the phone.

- **One log per batch per day on this phone.** Choosing a batch and days already logged on this
  phone, waiting to send, opens that log with its numbers and says "This is already logged on this
  phone, waiting to send. Saving changes it." Saving keeps its request id, so it replaces the one
  waiting (`waitingLogFor`, `src/lib/logs/offline.ts`). The full form does the same.
- **Changing a log already saved** sends a change from the version it was opened at (PATCH with
  `version`), with or without a signal, so a change made on two phones is a conflict, never a silent
  overwrite.
- **Logged on another phone too.** The server refuses the second log (409 `already_logged`) with the
  one it has (`details.saved`: its numbers and version). The header shows both, side by side
  (`LogConflict`): **Keep what's saved** throws this phone's away; **Keep this phone's** sends it as a
  change to the saved log from its version; **Add them together** reads the saved log and adds this
  phone's deaths, sick, culls and eggs to it, keeping its feed, what was used and its notes
  (`addedTo`).

## Health (18.5)

A batch's vaccines, medicine and vet visits are recorded where the birds are.

- **The health tab opens offline.** It's kept on the phone as it's drawn (`HealthOnPhone`, part
  `batch.health` by batch) and drawn from there with no signal, with "As of". The programme is worked
  out on the phone for today (`planOnPhone`), so "Gumboro (IBD) vaccine for B-2026-05 is due today.
  Given?" asks offline too, and a dose due is two taps.
- **What's waiting shows on the batch.** A record made on this phone shows in the health record as
  "On this phone"; a programme dose given on this phone shows "On this phone" in place of Due, and
  isn't offered again (`waitingHealth`).
- **The same sums as the server.** The last day birds can't be sold (`withdrawalEnds`) and the first
  day they can go for meat (`meatFrom`) are one function each in `src/lib/health/rules.ts`, used by the
  flow's words, the batch and the server alike.
- **The store, at once.** A vaccine or drug taken from the store by a save waiting on this phone (a
  health record or a log) comes off what the flow offers, "about 2 vials left" (`takenOnPhone`,
  `stockOnPhone`).
- **A vet visit with a cost** books its expense in the same save, on the server, in one transaction:
  sent twice, it's one visit and one expense.
- **Fixing or deleting a record** goes through the outbox too: a change from the version it was opened
  at, so a change made on another phone since is a conflict, never an overwrite.
- The done screen says "Saved on this phone" only while it's waiting, then "Sent" (`FlowDone requestId`).
- **Pages opened before open offline.** The service worker copies a page or file as it fetches it,
  before the page reads it (`keep` in `public/sw.js`): copied after, the body was already used and
  nothing was kept, so only the daily warm-up's pages opened offline, and a page's own scripts could
  fail to load.

## Stock, the store count and the hatchery (18.6)

- **Everything in the store saves offline**: adding an item, using it, counting it (one item, or the
  whole store), moving it to another farm, equipment bought or sold, and changing or removing an item,
  a piece of equipment or a stock record (a change from the version it was opened at). An item added
  with no signal can be used, counted or moved at once: each waits behind it (`after`) and lands on
  its id.
- **A count is what was there then.** It carries the moment it was taken (`countedAt`), and the server
  checks it against the store as it stood then (`movedSince`, `src/lib/inventory/counted-at.ts`): a
  count taken at 08:00 and sent at noon, after a use recorded at 10:00 from another phone, takes off
  only what was short at 08:00, and the 10:00 use stays. A moment ahead of the server's clock (more than
  five minutes) or over 60 days old isn't trusted, and the count is checked against now, as before.
- **The store shows what's waiting.** Uses, moves, openings and counts waiting on this phone count at
  once (`waitingMoves`, `withWaiting`, `src/lib/inventory/on-phone.ts`): the stock table says "about 7
  bags" with "On this phone", and an item's page says its stock "about" and lists what's waiting above
  its history. A move between farms lands as both sides or neither, and the other farm sees it only
  once it lands.
- **Drawn from what this phone last saw.** The stock table (`StockOnPhone`), an item's history
  (`useKeptLater`), the hatchery's calendar and its incubators (`HatcheryOnPhone`, `IncubatorsOnPhone`)
  keep their snapshots and draw from them offline, "As of 09:14".
- **The hatchery.** Setting eggs, candling, the move to the hatcher, the hatch and adding or changing an
  incubator are kept on the phone and sent once; done offline, each says "…: saved on this phone. It
  sends by itself when you're online." (`savedOnPhone`). A hatch whose house needs a second look (the
  placement warnings) comes back under Not sent, in the server's words, to put right.

**Since the farm's day (Phase 20)** the log is one save a farm a day (`FARM_DAYS`,
`/api/logs/day`): the same day logged again on this phone changes the save waiting, and a day
logged on another phone first opens what's saved there. The batch-by-batch conflict above is only
for logs saved before it, still waiting on a phone. See [daily-log.md](daily-log.md).

## Invoices, contracts and payments (18.9)

What reaches the customer waits for the signal; everything else is saved on the phone first.

- **An invoice made offline.** Bill a customer makes the invoice's id on the phone (`id`) and keeps it
  waiting; its list shows it under **On this phone** as "Invoice (number when it sends)"
  (`WaitingRecords`, `invoicesOnPhone`, `src/lib/invoices/on-phone.ts`). The number is the server's,
  given when it lands, and only then is its PDF made. With no signal the bill reads from what this
  phone last saw of the orders waiting to be billed (`fetchOrSnapshot`, part `invoices.billable`).
- **The phone's id finds it.** `createInvoice` takes the id as the new invoice's `_id`; billing orders
  whose own invoice takes the bill over, it keeps that invoice (its number) and records the phone's
  id on it (`phoneId`). Sending it, a payment on it and changing it find the invoice by either id
  (`byId`), so what was saved after it on the phone lands on it. Sent twice, it's the same invoice.
- **Sending it waits behind it.** "Send the invoice" offline keeps the email behind the invoice
  (`after`): "It will be emailed to Mama Ngozi when you're online." It goes once the invoice has its
  number, once: sent again with the same request id, it isn't emailed twice (`sendRequestId`).
- **Payments by hand** (cash, bank transfer, POS) save offline, after an invoice made on this phone;
  the receipt is emailed by the server once the payment lands. Sent twice, it's one payment
  (`clientRequestId` on the payment). Removing a payment, changing a draft (from its version) and
  voiding an invoice save offline too.
- **Contracts.** A new contract (19.4), changes to one (from its version, its signed copy kept on the
  phone and uploaded with the change), making it active, ending it early and deleting a draft save
  offline; a contract written on this phone is listed as "Contract (number when it sends)".
- **Online only:** the invoice's transfer account and pay link (Paystack). Offline their buttons are
  disabled and say "Needs a signal." and why; recording a payment by hand stays open.

## Spending: expenses, purchases and suppliers (18.7)

- **Money spent, owed or bought saves offline**, in Spend money and the full form. A purchase's lines
  raise stock once it lands (the server makes it once by its `requestId`). A supplier or an item added
  in the same flow goes first (`after`).
- **The receipt photo is kept with it.** It's saved on the phone (`files`) and uploaded just before its
  expense, into `receipt`, now or when the signal is back: never dropped. The done screen says "The
  receipt photo is kept with it" and turns to "Sent" once it has gone (`FlowDone`'s `requestId`).
- **Its number comes from the server.** Until then the expenses list shows it above the rest as
  "Expense (number when it sends)", with its amount and "On this phone" (`WaitingExpenses`,
  `expensesOnPhone` in `src/lib/expenses/on-phone.ts`).
- **Approving, turning down and marking paid** (cash, the farm's own transfer, POS) are kept and sent once
  (`expenseStep`, `src/lib/expenses/offline.ts`). An approval or a rejection carries when it was decided
  (`decidedAt`), so it lands with who decided and then, not when it arrived; a moment ahead of the
  server's clock or over 30 days old isn't trusted, and it's now.
- **Paying through Paystack needs a signal.** Offline, Pay now with Paystack is disabled and says
  "Needs a signal. Choose Still owed now, and pay once you're back online."; the expense is saved as
  owed and paid from its sheet once online, where Pay with Paystack is `needsSignal` (Paid outside
  Fowlex still works).
- **Budgets change offline**, as every setting does (`changeOrKeep`, "Settings, account and help").
- **Suppliers and monthly repeats change offline.** A supplier's change carries the version it was
  opened at (a change made since elsewhere is a conflict, put right under Not sent); deleting one is kept
  too. A monthly repeat's amount, day, stopping or starting again is kept and sent once.

## People and pay (18.10)

- **The day's attendance saves on the phone**, one sheet a day: marking the same day again on this
  phone changes the sheet already waiting (`waitingSheetFor`, `mergedMarks`,
  `src/lib/people/attendance-offline.ts`), and the people on it show "On this phone".
- **Only what changed is sent, each mark with what the sheet showed** (`was`). A person's day marked
  differently on another phone since comes back as a conflict that shows both (409
  `attendance_changed`, the saved and this phone's marks in its details): **Keep what's saved**
  throws this phone's away; **Keep this phone's** sends it again with `force` (`AttendanceConflict`).
  A mark that agrees with what's saved, or from a screen that doesn't say what it showed, is taken as
  ever.
- **A person added or changed, and an advance given in cash**, save offline: adds with the phone's id
  (19.4b), changes and leaving or coming back with `changeOrKeep` (a change from its version). The
  advance's expense is booked with it on the server, in the same request.
- **Payroll reads from what this phone last saw**: the months' pay and each month's lines and
  payslips (`RunsOnPhone`, `RunOnPhone`), "As of 09:14".
- **Working out a month's pay needs a signal**: everyone's pay comes from their attendance and
  advances, which may still be on other phones, so its button says "Needs a signal." and why.
  Paying through Paystack and giving someone a Fowlex login (an invite) need one too.

## Money pages, reports and forecasts (18.11)

These pages are for reading, so with no signal they show what this phone last saw and say when.

- **Drawn from what this phone last saw.** Finance (the wallet card and the board), a report (by its
  kind, how it's split and its days), the forecasts (by what's shown and how far ahead), the what-if
  planner and the wallet's figures and movements draw through client views
  (`finance-on-phone.tsx`, `reports-on-phone.tsx`, `forecasts-on-phone.tsx`, `what-if-on-phone.tsx`,
  `wallet-on-phone.tsx`) inside `<Snapshotted>`, keyed by the farm in view (or every farm), and say
  "As of 09:14" offline.
- **The what-if answers on the phone.** Its numbers are kept, and the plan is worked out in the
  browser from them (`plan`, the same as the server's), so moving a lever answers with no signal.
- **Downloads need a signal.** A report's PDF or CSV and the wallet's statements are made by Fowlex,
  so `DownloadLink` (`src/components/offline/download-link.tsx`) is a plain link with a signal and,
  with none, calmly disabled: "Needs a signal. Fowlex makes the file, so it downloads with a signal."
- **Top up and Withdraw** need a signal (real money): see "What needs a signal".

## What needs a signal (18.13)

Real money through Paystack (pay links and Pay now, top-ups, payouts and paying expenses, payroll
payouts, withdrawals and their PIN, code and bank account, billing checkout, card checks and plan
changes), proving who someone is (password and email changes, two-step, passkeys, devices, roles) and
reaching someone else at once (invites, a test notification) can't wait on a phone. Other emails (an
invoice, a receipt, payslips) go with their record once it lands.

- **The list** is `src/lib/offline/online-only.ts`: `ONLINE_ONLY` (each route as "METHOD path", with
  why: `money`, `identity`, `reach`, `file`, `setup`) and `ONLINE_PLACES`, whole places that stay
  online (the console, signing in, customers' pages and the portal, jobs, webhooks).
- **Never kept on the phone.** `sendOrKeep` refuses an online-only route with no signal (`needs_signal`,
  "Needs a signal." and why) and never keeps one when the signal drops on the way.
- **On screen.** Such a button takes `needsSignal` (the reason, `WHY.money` and the rest; a flow's
  main action takes it too): with no signal it's calmly disabled and says "Needs a signal." and why.
  `NeedsSignal` wraps one with a visible line and what can be saved instead ("Save it as owed").
- **Every other save is safe to send twice**, by construction: every save from the outbox names its
  request id in `x-fowlex-request`, and every API route (`apiRoute` → `changedOnce`) runs a save once
  per request id, so an add, a change, a removal or a step (approve, deliver, close) sent twice is
  taken once (`src/lib/offline/once.test.ts` sends each kind twice).
- **Keeping it so.** `src/app/api/offline-walk.test.ts` walks every route that changes something:
  each runs through `apiRoute` or is listed with its reason; nothing listed is missing; and no screen
  keeps an online-only route on the phone.

## Settings, account and help (18.12)

Used rarely, but they shouldn't break in a field.

- **Changed offline**: business settings, a farm's name, state and address, a house (from the version
  it opened at), an expense category, the price list and the order page, your name and phone, and
  your notification choices. Each saves through `changeOrKeep` (`src/lib/offline/change.ts`): sent at
  once with a signal; with none, kept on the phone ("Saved on this phone. It sends by itself when
  you're online.") and shown as changed meanwhile.
- **The price list is sold at before it sends.** A price list waiting on this phone is what Sell now
  prices at (`waitingPrices`, `src/lib/shop/on-phone.ts`), and what forms choose from takes it at
  once (`keepPricesOnPhone`).
- **Still with a signal**: adding a farm or an expense category, closing or opening a farm, and your
  photo (it goes up as the image itself, not as a save's file) say so or wait; the email, the
  password, two-step, passkeys, devices and invites need a signal and say "Needs a signal".
- **Help, kept for reading.** The guides' list is kept on the phone as it lands (`help.guides`), so
  the help centre opens and searches with no signal, saying "As of"; the same search
  (`src/lib/help/search.ts`) runs over it. Once a day every guide's page is kept by the service
  worker, and a guide's pictures with it (`/api/help/images/…` and `/help/shots/…` are kept once
  fetched, cache first). Any page the warm-up keeps keeps its scripts and styles too, so a page kept
  but never opened still opens with no signal.
- **A message to Fowlex** waits on the phone like any other save (a screenshot needs a signal, and
  says so). It lands once however often it's sent (`clientRequestId` on `SupportRequest`), and only
  the first copy counts against the hourly limit.
- **Billing** opens as the page last kept on the phone; paying and changing the plan need a signal.

## Real phones (18.14)

- **Kept for good once installed.** Opened from the home screen, Fowlex asks the browser to keep what's
  on the phone (`navigator.storage.persist()`, `keepStorage`, `src/lib/offline/storage.ts`), once per
  phone. Safari clears a site's storage after 7 days unused unless it's on the home screen, so the
  install nudge says why it matters ("keeps working with no signal", and on an iPhone, "what you save
  with no signal is kept safely only from the home screen").
- **A nearly full phone is told** before a save can't be kept: over 90% used, or under 20 MB left
  (`nearlyFull`), said once a visit and again as saves wait ("This phone is nearly full", then "Free
  some space so Fowlex can keep saving what you record with no signal.").
- **Snapshots are capped** (300 a store, the oldest dropped first) and never touch what's waiting to send.
- **A long queue sends in order**: 200 saves go oldest first, one at a time, each once; a week of logs
  sends without a conflict it shouldn't have (`src/lib/offline/phones.test.tsx`).

### Trying it on a real phone

On a mid-range Android (Chrome) and an iPhone (Safari), each with Fowlex on the home screen:

1. Open the daily log, Spend money and the store once with a signal, then turn on aeroplane mode.
2. Log a day, make a sale, record a purchase with a receipt photo, and count the store. Each says
   "Saved on this phone" and the header counts them.
3. Close Fowlex, open it again still offline: the pages open and the count is still there.
4. Turn the signal back on: everything sends in the order it was made, once each, and the header clears.
5. Leave the phone a week without opening Fowlex, then open it offline: what was waiting is still there.

## Signing out

The pages kept by the service worker and every snapshot on the phone go (`forgetOfflinePages`). With
saves still waiting it asks first: "3 things haven't sent yet. Send them now, or keep them for when
you sign in again." Kept ones stay in that person's store, unseen by whoever signs in next, and are
sent only with that person's session.
