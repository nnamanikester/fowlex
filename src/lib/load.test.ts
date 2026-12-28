import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { setupTestDb } from "@/test/db";
import { LOAD_YEAR, loadTimings, seedLoadBusiness } from "@/test/load";

setupTestDb();

const TODAY = "2026-12-20";
/**
 * A load check, also run by hand with timings printed: `yarn load` (LOAD_BUSINESSES=50 for fewer).
 * Businesses seeded with a year of records each (src/test/load.ts), then every part's own loader
 * (17.13: the busiest pages' parts, and every list's service) run for one of them.
 *
 * What's checked always is what makes it fast: no query reads other businesses' records (MongoDB's
 * profiler counts the documents each one examined). Wall-clock time depends on the machine (CI's
 * shared runners, coverage instrumentation), so the one-second limit is checked only by hand.
 */
const BUSINESSES = Number(process.env.LOAD_BUSINESSES ?? 200);
const LIMIT_MS = 1000;
const BY_HAND = Boolean(process.env.LOAD_REPORT);

type Profiled = { ns: string; op: string; docsExamined?: number; command?: Record<string, unknown> };

describe("speed with many businesses", () => {
  it(`with ${BUSINESSES} businesses each holding a year of records, every part's loader reads only that business's records`, async () => {
    const seeded = [];
    for (let i = 0; i < BUSINESSES; i++) seeded.push(await seedLoadBusiness(i, TODAY));

    const db = mongoose.connection.db!;
    await db.command({ profile: 0 });
    await db
      .collection("system.profile")
      .drop()
      .catch(() => undefined);
    await db.command({ profile: 2 });
    // The business in the middle: its records sit among everyone else's.
    const { timings, results } = await loadTimings(seeded[Math.floor(BUSINESSES / 2)], TODAY);
    await db.command({ profile: 0 });
    const ops = (await db.collection("system.profile").find({}).toArray()) as unknown as Profiled[];
    // The profile is the server's own collection: gone before the next test empties every collection.
    await db.collection("system.profile").drop();

    // It really is a year of records, and only this business's.
    expect((results.invoices as unknown[]).length).toBe(LOAD_YEAR.orders);
    expect((results.customers as unknown[]).length).toBe(LOAD_YEAR.customers);
    expect((results.expenses as unknown[]).length).toBe(LOAD_YEAR.expenses);

    // Each query examined at most a few times one business's share of its collection; a query that
    // scanned across businesses would examine about BUSINESSES times that.
    const counts = new Map<string, number>();
    const wide: string[] = [];
    for (const op of ops) {
      const collection = op.ns.slice(op.ns.indexOf(".") + 1);
      if (!op.docsExamined || collection.startsWith("system.")) continue;
      if (!counts.has(collection)) counts.set(collection, await db.collection(collection).estimatedDocumentCount());
      const share = Math.ceil(counts.get(collection)! / BUSINESSES);
      if (op.docsExamined > share * 3 + 50)
        wide.push(`${collection} ${op.op}: ${op.docsExamined} of ${counts.get(collection)}`);
    }
    expect(ops.length).toBeGreaterThan(0);
    expect(wide).toEqual([]);

    if (BY_HAND) {
      process.stdout.write(
        `\n${Object.entries(timings)
          .map(([page, ms]) => `${page.padEnd(26)} ${String(ms).padStart(5)} ms`)
          .join("\n")}\n`,
      );
      expect(Object.entries(timings).filter(([, ms]) => ms >= LIMIT_MS)).toEqual([]);
    }
  }, 600_000);
});
