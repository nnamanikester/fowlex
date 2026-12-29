# The farm's day

A farm with ten batches used to log ten times a day. Now the daily log is the farm's: one a day,
whoever logs it, saying only what happened. Phase 20.

## One save, every batch (20.1)

- **`FarmDay`** (`src/models/farm-day.ts`, farm level): one per farm per day (unique `farmId` and
  `date`), with the answers as they were given (`answers`), so the day opens again as it was said.
- **`saveFarmDay`** (`src/lib/logs/farm-day/service.ts`, `POST /api/logs/day`, `log.write`) checks
  every batch with birds that day (open, picked up, placed by then, birds left), then, in one
  transaction, saves the farm's day and gives each batch its own `DailyLog` under it (`farmDayId`,
  `entry: "farm"`). A batch not named had a fine day (0 died). Batch pages, costs, profit, reminders
  and reports read those logs as before.
- **One mistake saves nothing**: each batch's day is checked with `validateLog` first; a refusal
  names the batch ("B-04: Only 1,000 birds were left…", field `<batchId>.<field>`).
- **Sent twice, saved once**: the phone's `requestId` is kept as `clientRequestId`; the outbox
  sending it again gets the saved day back (200).
- **Changed by opening it again**: `GET /api/logs/day?date=` (`farmDayOn`) gives the saved day with
  its `version`; saving with that `version` changes it (each batch's log changed in place). Saving a
  day already logged without one is 409 `day_logged` (with its id and version); from an older one,
  409 `stale`.
- **Logged on its own the old way**: a batch with a log covering that day that isn't the farm day's
  (a log from before, or one still waiting on a phone) is kept as it is and listed in `kept`.

## Is everything alright? (20.2)

The log (`/log`, `src/app/(dashboard)/log/_components/farm-day/`, one question a screen from the
flow kit) opens on the farm's day:

- **Already logged** (saved, or waiting on this phone): what it said in one sentence, and **Change
  it**, which opens it with every answer as it was and saves over it from its version.
- **"Is everything alright on the farm today?"** **Yes, all fine** goes straight to the sentence
  ("All 10 batches fine.") and Save: every batch, 0 died. **Something's wrong** asks **Which
  batches?** (tick one or more; with one batch it's that one), then for each ticked batch: how many
  died, any culled (and a breeder flock's cocks), what you see (`SIGNS`: not eating, coughing,
  droopy, loose droppings, something else) and a photo or a note behind "Add a photo or a note".
  The rest are fine. Signs and the photo are kept on the batch's log (`signs`, `photo`) and shown on
  the batch page.
- **An earlier day**: "Logging an earlier day?" asks which day first, and a day already saved opens
  as it was.
- **No signal**: one save in the outbox (`FARM_DAYS`), photos kept with it; the same day again
  changes that save, never a second. Logged on another phone a moment earlier (409 `day_logged`), it
  opens what's saved to change it.
- The old per-batch screens (the simple log and the full form) are gone. Logs from before stay on
  the batch page, and one still waiting on a phone sends as before (`/api/logs`, `LogConflict`).
- There's no alert of its own for deaths: what reads the batches' logs (mortality, Today, reports)
  reads the farm's day's logs the same.

## Medicine and vaccines, then tick the batches (20.3)

- After the batches, **"Did any birds get medicine or a vaccine today?"** (what's due today said under
  it). **Yes**: what was given (from the store's drugs and vaccines, those due today first; or
  **Something not in the store**, which opens the item flow over the log, `useFlows().open("item")`),
  then **Which batches got it?** (a batch due a dose it's for on its programme is ticked already,
  "Due today"), then how much each got, then **Anything else given?**
- Saved with the day (`medicine` in the answers: item, batches, how much each). In the same
  transaction each ticked batch gets a health record (`medicine.ts`, `saveGiven`): the item's
  withdrawal days, "From the farm's day", `farmDayId`, and its stock off once (`syncHealthLinks`). A
  vaccine counts as the batch's programme dose it's for when that dose is due or overdue and not
  recorded yet (`scheduleKey`), so the programme shows it given. The day saved again takes back what
  it wrote and writes it afresh.
- Due doses come from `dosesDue` (the programme less what's recorded), loaded with the page.
- An item added with no signal: the day waits behind it in the outbox (`after`,
  `medicine.<i>.itemId`).

## Eggs (20.4)

Asked only when the farm has laying batches: full trays, loose eggs and cracked, one screen per
laying batch ("How many eggs were collected?" when there's one). They go on each batch's log
(`eggs`), and the good ones into the store as before.

## Anything from the store today? (20.5)

Nobody counts the store every day; they know when a bag finishes.

- **"Anything from the store today?"** **A bag finished**: what (the store's counted things, feed
  first), how many of its unit, then **Anything else finished?** **We bought more**: Spend money
  opens over the log for stock (`useFlows().open("expense")`), stock and expense together, then
  back to the question. **No**: one tap. Never per batch.
- Saved with the day (`finished`), and in the same transaction each is taken off the store and
  shared across the batches with birds that day by Phase 14's rules (`store.ts`, `finishedUse`):
  feed by intake for their age and number, charcoal to brooding batches, the rest by birds. Each
  share is a `usage` on its batch, `source.kind: "farm-day"`, so batch costs include it; with no
  batch it's the store's own use. Changing the day takes it back and takes it afresh.
- **"Logged every day" is gone.** Migration `2027-01-26-counted-again` counts every item that was
  (`logDaily: false`); the item page's switch, the add-item question and
  `PATCH /api/inventory/items/[id]/log-daily` are gone, and `trackingOf` is `count`, `batch` or
  `kept`.
- **The store count stays as the check**: it only corrects what wasn't said. Its weekly reminder
  comes only when nothing was said to finish for two weeks (`QUIET_DAYS` in `count-reminders.ts`).

## Weighing, only when it's due (20.6)

On a broiler batch's weigh day (each full week of age, from day 7; not layers or breeders) the day
asks "Weigh a few birds from B-04?": their average in kg, or **Skip**. Never otherwise. The weight
goes on that batch's log (`avgWeightGrams`), so its growth chart reads it as before.

## Check it, save it, and one reminder (20.7)

- **The sentence**: the day ends on one sentence of what changed ("All 10 batches fine. 3 died in
  B-04. Gumboro vaccine to B-05 and B-06. 2 bags of starter feed finished."), a few batches named,
  many counted ("to 9 batches"), then **Save**.
- **One reminder a farm**: the daily log reminder asks once for the farm's day, never a house
  (`log-reminders.ts`, `notLogged`); a farm whose day is saved gets none.
- **Today** speaks of the farm's day: "Today's log isn't in yet" under Needs you (with several farms,
  which farms), and **Logged today** says Yes or Not yet (`todayFarm`'s `logged`: farms, done,
  missing farm names). The farm's day waiting on the phone ticks it at once (`doneOnPhone`).
- **Offline**: one outbox entry for the whole day (`FARM_DAYS`), sent once (`clientRequestId`).
- **Help**: migration `2027-01-27-farm-day-guides` rewrites the daily log guides ("Log the day",
  "Change a day, or log one you missed") and the store, count, Today and health guides, unless staff
  edited them. The old simple and detailed log screenshots are gone; `farm-day.webp` shows the first
  question.
