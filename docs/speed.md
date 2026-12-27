# Speed with many businesses

How Fowlex stays fast with many businesses: indexes and the load test.

- Every index on a business-level model starts with `businessId`, on a farm-level one with
  `farmId`; anything else is listed in `src/models/indexes.test.ts` with its reason (a public token
  or Paystack reference, a parent record's id, or Fowlex's own scan across businesses). `deletedAt`
  is never indexed alone. A schema's level is `levelOf(schema)` (basePlugin keeps it).
- `src/lib/load.test.ts` seeds 200 businesses with a year of records each (`src/test/load.ts`) and
  holds every part's own loader (the Overview's cards, Today's tiles, a batch's tabs, Finance) and
  every list's service under a second. `yarn load` runs it and prints the
  timings (`LOAD_BUSINESSES` for fewer or more).
