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

Until the counts share what was used (14.2 to 14.4), a counted item's use reaches batches only
through what's logged by hand; the store count already takes the difference off stock.
