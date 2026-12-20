import { describe, expect, it } from "vitest";

import { setupTestDb } from "@/test/db";
import { LOAD_YEAR, loadTimings, seedLoadBusiness } from "@/test/load";

setupTestDb();

const TODAY = "2026-12-20";
/**
 * A load check, also run by hand with timings printed: `yarn load` (LOAD_BUSINESSES=50 for fewer).
 * Businesses seeded with a year of records each (src/test/load.ts), then the Overview and every
 * list's service timed for one of them.
 */
const BUSINESSES = Number(process.env.LOAD_BUSINESSES ?? 200);
const LIMIT_MS = 1000;

describe("speed with many businesses", () => {
  it(`with ${BUSINESSES} businesses each holding a year of records, the Overview and every list open in under a second`, async () => {
    const seeded = [];
    for (let i = 0; i < BUSINESSES; i++) seeded.push(await seedLoadBusiness(i, TODAY));
    // The business in the middle: its records sit among everyone else's.
    const { timings, results } = await loadTimings(seeded[Math.floor(BUSINESSES / 2)], TODAY);
    if (process.env.LOAD_REPORT)
      process.stdout.write(
        `\n${Object.entries(timings)
          .map(([page, ms]) => `${page.padEnd(10)} ${String(ms).padStart(5)} ms`)
          .join("\n")}\n`,
      );

    // It really is a year of records, and only this business's.
    expect((results.invoices as unknown[]).length).toBe(LOAD_YEAR.orders);
    expect((results.customers as unknown[]).length).toBe(LOAD_YEAR.customers);
    expect((results.expenses as unknown[]).length).toBe(LOAD_YEAR.expenses);
    const slow = Object.entries(timings).filter(([, ms]) => ms >= LIMIT_MS);
    expect(slow).toEqual([]);
  }, 600_000);
});
