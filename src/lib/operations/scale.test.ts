import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { cronRoute, runJobOutcome } from "./jobs";
import { asJobRun, everyBusiness, noteJobFailure } from "@/lib/tenancy/jobs";
import { currentBusiness } from "@/lib/tenancy/context";
import { JobCursorModel } from "@/models/job-cursor";
import { JobRunModel } from "@/models/job-run";
import { setupTestDb } from "@/test/db";

// One business's farm breaks the low-stock job; every other farm has nothing low.
const broken = vi.hoisted(() => ({ farmId: "" }));
vi.mock("@/lib/inventory/items", async (load) => ({
  ...(await load<typeof import("@/lib/inventory/items")>()),
  listItems: async (farmId: string) => {
    if (farmId === broken.farmId) throw new Error("This farm's stock can't be read");
    return [];
  },
}));
const waitUntil = vi.hoisted(() => vi.fn());
vi.mock("@vercel/functions", async (load) => ({
  ...(await load<typeof import("@vercel/functions")>()),
  waitUntil,
}));

setupTestDb();
afterEach(() => {
  vi.useRealTimers();
  broken.farmId = "";
});

/** `count` active businesses, each with one farm, straight into the collections. Says their ids. */
async function seedBusinesses(count: number) {
  const db = mongoose.connection.db!;
  const businesses = Array.from({ length: count }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(),
    name: `Farm business ${i}`,
    slug: `scale-${i}`,
    status: "active",
    countryCode: "NG",
    currency: "NGN",
    timezone: "Africa/Lagos",
    locale: "en-NG",
    deletedAt: null,
  }));
  await db.collection("businesses").deleteMany({});
  await db.collection("farms").deleteMany({});
  await db.collection("businesses").insertMany(businesses);
  const farms = businesses.map((b) => ({
    _id: new mongoose.Types.ObjectId(),
    businessId: b._id,
    name: `${b.name} farm`,
    status: "active",
    deletedAt: null,
  }));
  await db.collection("farms").insertMany(farms);
  return { businesses: businesses.map((b) => String(b._id)), farms: farms.map((f) => String(f._id)) };
}

describe("jobs with many businesses", () => {
  it(
    "with 500 businesses, the low-stock job finishes within the limit, and one business's failure doesn't stop the rest",
    async () => {
      const { farms, businesses } = await seedBusinesses(500);
      broken.farmId = farms[137];
      const started = Date.now();
      const outcome = await runJobOutcome("low-stock", { budgetMs: 45_000 });
      const seconds = (Date.now() - started) / 1000;
      expect(seconds).toBeLessThan(45);
      expect(outcome).toMatchObject({ more: false, failures: 1, businesses: 499 });

      const run = (await JobRunModel.findOne({ job: "low-stock" }).lean())!;
      expect(run).toMatchObject({ ok: false, more: false, businesses: 499 });
      expect(run.failures).toEqual([{ businessId: businesses[137], error: "This farm's stock can't be read" }]);
      expect(run.error).toContain(businesses[137]);
      // Finished: no cursor left behind.
      expect(await JobCursorModel.countDocuments()).toBe(0);
    },
    120_000,
  );

  it("stops before its time is up, keeps its place, and the next run carries on without doing any business twice", async () => {
    const { businesses } = await seedBusinesses(120);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
    const seen: string[] = [];
    // Each business takes a second; the run has 30.
    const job = async () => {
      seen.push(currentBusiness()!);
      vi.setSystemTime(Date.now() + 1000);
      return 1;
    };
    const first = await asJobRun("test-job", 30_000, () => everyBusiness(job));
    expect(first.state.more).toBe(true);
    expect(first.result).toBe(30);
    expect(await JobCursorModel.countDocuments()).toBe(1);

    let runs = 1;
    for (let more = true; more && runs < 10; runs++) {
      const next = await asJobRun("test-job", 30_000, () => everyBusiness(job));
      more = next.state.more;
    }
    expect(runs).toBe(4);
    expect(seen).toEqual(businesses);
    expect(await JobCursorModel.countDocuments()).toBe(0);
  });

  it("starts afresh the next day, rather than carrying on from yesterday's place", async () => {
    await seedBusinesses(5);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
    const slow = async () => {
      vi.setSystemTime(Date.now() + 1000);
      return 1;
    };
    expect((await asJobRun("daily", 2_000, () => everyBusiness(slow))).result).toBe(2);
    vi.setSystemTime(new Date("2026-12-21T09:00:00Z"));
    expect((await asJobRun("daily", 60_000, () => everyBusiness(slow))).result).toBe(5);
  });

  it("outside a scheduled run, still goes through every business and notes a failure without stopping", async () => {
    const { businesses } = await seedBusinesses(3);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const total = await everyBusiness(async () => {
      if (currentBusiness() === businesses[1]) throw new Error("boom");
      return 1;
    });
    expect(total).toBe(2);
    expect(error).toHaveBeenCalled();
  });
});

describe("a job that walks its own list", () => {
  it("notes a business it failed for in the run", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { state } = await asJobRun("billing", 60_000, async () => noteJobFailure("b1", new Error("card refused"), "billing"));
    expect(state.failures).toEqual([{ businessId: "b1", error: "card refused" }]);
    noteJobFailure("b2", "plain");
  });
});

describe("a cron route that ran out of time", () => {
  it("calls itself again, with the secret and the next hop, after answering", async () => {
    await seedBusinesses(3);
    process.env.CRON_SECRET = "cron-secret";
    process.env.JOB_BUDGET_SECONDS = "0";
    try {
      const route = cronRoute("low-stock");
      const response = await route(
        new Request("https://app.fowlex.com/api/cron/low-stock", { headers: { authorization: "Bearer cron-secret" } }),
      );
      expect(response.headers.get("X-Job-More")).toBe("1");
      expect(await response.json()).toEqual({ sent: 0 });
      expect(waitUntil).toHaveBeenCalledTimes(1);
      expect((await JobRunModel.findOne().lean())!.more).toBe(true);

      // The last hop starts no more.
      waitUntil.mockClear();
      await route(
        new Request("https://app.fowlex.com/api/cron/low-stock?hop=20", {
          headers: { authorization: "Bearer cron-secret" },
        }),
      );
      expect(waitUntil).not.toHaveBeenCalled();
      expect(
        (await route(new Request("https://app.fowlex.com/api/cron/low-stock"))).status,
      ).toBe(401);
    } finally {
      delete process.env.JOB_BUDGET_SECONDS;
    }
  });
});
