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

## Signing out

The pages kept by the service worker and every snapshot on the phone go (`forgetOfflinePages`). With
saves still waiting it asks first: "3 things haven't sent yet. Send them now, or keep them for when
you sign in again." Kept ones stay in that person's store, unseen by whoever signs in next, and are
sent only with that person's session.
