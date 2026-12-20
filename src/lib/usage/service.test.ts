import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { areaOf, USAGE_AREA_KEYS, USAGE_AREAS } from "./areas";
import { countUse, recordRequest, usageLast30Days } from "./service";
import { isFeature } from "@/lib/plans/features";
import { FeatureUseModel } from "@/models/feature-use";
import { setupTestDb } from "@/test/db";

setupTestDb();

const NOW = new Date("2026-12-20T10:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const all = () => FeatureUseModel.find().setOptions({ allBusinesses: true }).lean();

describe("the usage areas", () => {
  it("each belongs to a real plan feature (or none), and finds its own paths", () => {
    for (const key of USAGE_AREA_KEYS) {
      const { feature, paths } = USAGE_AREAS[key];
      expect(feature === null || isFeature(feature)).toBe(true);
      for (const path of paths) expect(areaOf(`${path}/123`)).toBe(key);
    }
    expect(areaOf("/api/invoices")).toBe("invoices");
    expect(areaOf("/api/logs/today")).toBe("daily_log");
    expect(areaOf("/api/invoicesx")).toBeNull();
    expect(areaOf("/api/auth/login")).toBeNull();
    expect(areaOf("/api/settings")).toBeNull();
  });
});

describe("counting a use", () => {
  it("keeps one count per business, area and Lagos day, and nothing else", async () => {
    const business = String(new Types.ObjectId());
    await countUse(business, "invoices", NOW);
    await countUse(business, "invoices", NOW);
    await countUse(business, "batches", NOW);
    // 23:30 UTC is the next day in Lagos.
    await countUse(business, "invoices", new Date("2026-12-20T23:30:00Z"));
    const rows = await all();
    expect(rows.map((r) => [r.area, r.day, r.count]).sort()).toEqual([
      ["batches", "2026-12-20", 1],
      ["invoices", "2026-12-20", 2],
      ["invoices", "2026-12-21", 1],
    ]);
    // Nothing personal: the business, the area, the day, the count and when it began.
    expect(Object.keys(rows[0]).sort()).toEqual(["_id", "area", "at", "businessId", "count", "day"]);
  });

  it("is atomic: fifty uses at once are fifty", async () => {
    const business = String(new Types.ObjectId());
    await Promise.all(Array.from({ length: 50 }, () => countUse(business, "sales", NOW)));
    const rows = await all();
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(50);
  });

  it("never throws: a bad business, or the database failing, is only logged", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(countUse("nope", "sales", NOW)).resolves.toBeUndefined();
    vi.spyOn(FeatureUseModel, "updateOne").mockImplementationOnce(() => {
      throw new Error("down");
    });
    await expect(countUse(String(new Types.ObjectId()), "sales", NOW)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
  });

  it("counts a request only for a business and a counted path", async () => {
    const business = String(new Types.ObjectId());
    expect(recordRequest(null, "/api/invoices", NOW)).toBeNull();
    expect(recordRequest(business, "/api/auth/login", NOW)).toBeNull();
    await recordRequest(business, "/api/expenses/abc", NOW);
    expect((await all()).map((r) => r.area)).toEqual(["expenses"]);
  });
});

describe("usage in the last 30 days", () => {
  it("counts the businesses that used each area, ignoring older days, and only counts", async () => {
    const [a, b, c] = [0, 1, 2].map(() => String(new Types.ObjectId()));
    await countUse(a, "invoices", NOW);
    await countUse(a, "invoices", daysAgo(3));
    await countUse(b, "invoices", daysAgo(29));
    await countUse(c, "invoices", daysAgo(30));
    await countUse(c, "payroll", daysAgo(31));
    await countUse(b, "batches", daysAgo(1));

    const usage = await usageLast30Days(NOW);
    expect(usage).toMatchObject({ from: "2026-11-21", to: "2026-12-20" });
    expect(usage.areas[0]).toEqual({
      area: "invoices",
      label: "Invoices",
      feature: "invoices",
      businesses: 2,
      uses: 3,
    });
    expect(usage.areas.find((x) => x.area === "batches")).toMatchObject({ businesses: 1, uses: 1 });
    expect(usage.areas.find((x) => x.area === "payroll")).toMatchObject({ businesses: 0, uses: 0 });
    // Every area is listed, used or not, and nothing names a business.
    expect(usage.areas).toHaveLength(USAGE_AREA_KEYS.length);
    expect(JSON.stringify(usage)).not.toMatch(new RegExp([a, b, c].join("|")));
  });
});
