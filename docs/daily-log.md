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
