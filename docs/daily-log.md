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
