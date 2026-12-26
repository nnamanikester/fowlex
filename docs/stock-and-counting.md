# Stock and counting

Nobody weighs feed or counts charcoal as they use it; they know they bought 5 bags and 3 are left.
So the store's everyday things are **counted**, and what was used is shared across the batches that
had birds (Phase 14). Only what's delicate stays tied to one batch.

## Which things are counted (14.1)

Each kind of stock item has one rule (`USE_OF` in `src/lib/inventory/rules.ts`):

| Kind                                               | Rule      | How it's used up                                                                                          |
| -------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| Feed, litter, fuel, disinfectant, packaging, other | `counted` | The farm says what's left; the use is shared across the batches. The daily log doesn't ask for them.      |
| Drugs (`medication`), vaccines                     | `batch`   | Always for one batch, through its health record (the dose, the batch, the withdrawal days). Never shared. |
| Eggs, chicks, small equipment                      | `kept`    | As they always were: eggs and chicks counted as they're laid, hatched and sold; equipment isn't used up.  |

- **Log it instead**: a farm that wants to keep logging one counted item every day can, per item
  (`InventoryItem.logDaily`, the "How it's used" switch on the item's page; `setLogDaily` through
  `PATCH /api/inventory/items/[id]/log-daily`, `inventory.write`). The daily log then asks
  for it again; a count only corrects the difference. `trackingOf(item)` says which of `count`,
  `log`, `batch` or `kept` an item is; `logDaily` means nothing for a kind that isn't counted (an
  item whose kind changes to one stops being logged).
- **The daily log** (`simple-log.tsx`, `log-form.tsx`) asks for feed only when a feed is logged
  every day, or when the store keeps no feed at all (then it isn't counted, and the log's feed makes
  a feed item that's logged every day, as before). Other things used are those logged every day and
  small equipment (`askedInLog`); with none, the step is skipped. The full form shows a log's own
  feed and things used from before, so an old log can still be changed.
- **Drugs and vaccines** only through the health record: the daily log refuses them as things used
  (`SUPPLY_CATEGORIES` no longer has them; one already on a log from before stays when it's edited),
  and so does using stock by hand (`recordMovement` `usage`). The log's medicine and vaccine
  questions write health records, as before.
- **Existing items**: migration `2027-01-13-counted-items` gives each item its kind's rule, except
  a counted item a daily log already takes from, which keeps being logged every day until the farm
  switches it. It only sets items without `logDaily`, so it's safe to run again. Migration
  `2027-01-14-counted-guides` refreshes the daily log and health guides (unless staff edited them).

## The count: what's left, in bags (14.2)

- **One screen** (`/inventory/count`, `store-count.tsx`, `log.write`): every counted item (the
  counted kinds, logged every day or not), each with whole units on − and +, and for bags **+¼**,
  **+½**, **+¾** of the open bag, or **None left**. Anything not touched is **Not counted** and left
  out. `countSentence` says it back ("Starter feed: 3 bags left. Charcoal: 1½ bags left.") above
  **Save the count**. It goes through the outbox (`sendOrKeep`), so with no signal it waits on the
  phone. Drugs and vaccines are counted on their own page (Count stock); eggs and chicks aren't.
- **Less than expected applies at once** (`submitCount` → `takeShortfalls`): each short line becomes
  an `adjustment` movement marked `source: { kind: "count", id }` (so deleting it alone is refused),
  and the line `applied`. Only the difference found applies: what moved between counting and saving
  still counts. A count with nothing over is `applied` there and then, by whoever counted.
- **More than expected waits** (`waiting`) for an owner or manager under Store counts to check, who
  says where it came from (bought, or miscounted before) as before; `applyCount` only puts right the
  lines not yet applied. Counts from before 14.2 (no line applied) are checked the old way.
- **Throwing a count away** (`discardCount`) soft-deletes the movements it made, so stock is as if
  it was never counted. A count already put right with something over can't be (that's a purchase
  now).
- **The weekly reminder**: `Farm.countDay` (0 Sunday, the default), chosen by owners and managers at
  the foot of the count (`PATCH /api/inventory/count-day`, `inventory.write`); see
  [engagement.md](engagement.md).

## Sharing the use across batches (14.3)

From each count (`takeShortfalls`), what was used of an item (what the store showed less what was
counted: the last count, plus what came in, less what was logged or used by hand, less what's left)
is shared by `countShares` (`src/lib/inventory/sharing.ts`, the pure rules in `share-rules.ts`):

- **The days**: from the day after the item's last count (its last `adjustment` or count line, else
  its first movement) to the count's day (`daysCovered`).
- **The batches**: the farm's open batches with birds then (not closed, picked up), each with its
  birds alive day by day: placed, less deaths, culls and birds taken from logs (a week's log spread
  over its days), less birds delivered on orders.
- **The rule** (`ruleOf`): feed by intake (`intakeGrams`: a broiler's from Ross 308's cumulative
  feed by age, the breed the growth curve uses; a layer's by age), so a week-5 batch takes far more
  than week-1 chicks; charcoal (and firewood) to the batches still brooding (under 21 days), else by
  bird-days; litter, disinfectant, packaging, diesel and the rest by bird-days.
- **Exactly**: `splitExactly` shares to the thousandth and gives the thousandths left to the largest
  remainders, so the shares add up to what was used.

Each share is a `usage` movement on its batch (`batchId`), at the store's own cost (the ledger's
average), `source: { kind: "count", id }` and `sharedFrom` (the first day it covers), so batch costs, the cost sheet and profit include it.
Nothing is shared for an item logged every day (its logs say which batch), a drug or vaccine, or
when no batch had birds: the count's own `adjustment` stays, as in 14.2. Throwing the count away
takes every share back. Closed batches are never charged after they close.

## What it changes on the screens (14.4)

- **A batch's feed** (`countedFeed`, `src/lib/inventory/batch-feed.ts`): its count shares of feed (kg
  by each item's bag size), each spread over the days it covers (`sharedFrom` to the count's day),
  and since the farm's last feed count (or since its counted feed came in, before any count) "about"
  what its birds ate (alive × `intakeGrams` for their age), replaced when the next count comes.
  `withCountedFeed` adds them to the logs, a day at a time, so feed per bird, FCR, EPEF and the
  growth chart read logged and counted feed alike: the batch page's Performance, the batches
  compared, and the projections to sale. `feedWords` says where it comes from ("Feed from counts,
  last on 22 Dec 2026, and about 120 kg since from what birds of their age eat, until the next
  count."), and the figures read "about" while part of them is. Nothing changes for a farm that logs
  all its feed.
- **Days of feed left** (`inventoryAnalytics`): a counted feed is used at the rate between its last
  two counts (its last count's use over the days it covers); since then about that much more is
  gone, so `leftKg` (what's likely left) and `daysLeft` are "about". A feed logged every day, or not
  counted yet, keeps the last seven days' rate; with feed counted, never counted, and nothing used by
  hand, the rate is the farm's birds' intake today. Today and the weekly email use `leftKg`, so their
  days of feed are right too. The usage chart spreads each count over its days. Low-stock alerts
  still go by what's in stock (`onHand`), which a count puts right.
- **Reports and exports**: a batch's Costs tab says how much of each item's use was shared from
  counts (`sharedQuantity`); the business export's stock movements start with a **How** column
  (`movementHow`: "Logged (daily log)", "Shared from a count", "Store count", "Used, by hand"…).
- Migration `2027-01-17-batch-feed-guides` refreshes the batch guide.

## The store check: more gone than birds could use (14.5)

- After a count's use is shared (`takeShortfalls`), `raiseStoreCheck` (`src/lib/inventory/store-check.ts`)
  compares it with what the birds could use over the same days: feed with their intake
  (`shareWeights("intake")`, in the item's bags); charcoal with brooding (any chicks under 21 days).
  Feed over the intake by more than the farm's margin (`Farm.checkMargin`, 30% unless an owner chose
  another at the foot of the count, `PATCH /api/inventory/check-margin`), or charcoal with no chicks
  brooding, makes a `StoreCheck` (`open`; once per count and item) with what was used, what the birds
  could use and the extra. Items logged every day, and the rest (shavings, disinfectant…), aren't
  checked.
- It's said plainly (`checkWords`: "About 4 bags more feed went than the birds could eat this week.
  Check the store."), pushed to the farm's owners (kind `log`), and raised on an owner's Today under
  Needs you (`store-check`).
- The owner decides on Inventory → Stock (`store-checks.tsx`, a flow: share it anyway, or record the
  extra as lost with what happened, then the sentence), `POST /api/inventory/store-checks/[id]`
  (`decideStoreCheck`, owners only). **Shared**: the shares stand. **Lost**: the batches' shares are
  cut to what the birds could use (`splitExactly` over the shares, so they still add up), and the
  extra leaves the store as the count's own `adjustment` with `notes: "Lost: …"` (no batch), so it's
  never a batch's feed. Throwing the count away takes its check with it.
- A lost line is stock gone, not an expense: the profit and loss reads batch costs, so it isn't in it
  (as with any stock count's difference).
- Migration `2027-01-18-store-check-guides` refreshes the store count guide.
