import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { wholeBusiness } from "@/lib/finance/scope";
import { addMonths, forecastPoints } from "./points";
import { businessForecast, HISTORY_MONTHS } from "./series";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

/** A farm that spent and invoiced these amounts (₦) in these months, in round kobo. */
async function farm(months: Record<string, { income?: number; costs?: number }>) {
  const businessId = new Types.ObjectId();
  for (const [month, { income = 0, costs = 0 }] of Object.entries(months)) {
    if (costs)
      await ExpenseModel.collection.insertOne({
        businessId,
        number: `EXP-${Math.random()}`,
        category: "rent",
        date: `${month}-05`,
        amountKobo: costs * 100,
        batchId: null,
        approval: "approved",
        capital: false,
        deletedAt: null,
      });
    if (income)
      await InvoiceModel.collection.insertOne({
        businessId,
        customerId: new Types.ObjectId(),
        number: `INV-${Math.random()}`,
        state: "sent",
        issueDate: `${month}-10`,
        dueDate: `${month}-24`,
        orderIds: [],
        subtotalKobo: income * 100,
        discountKobo: 0,
        vatKobo: 0,
        totalKobo: income * 100,
        paidKobo: 0,
        deletedAt: null,
      });
  }
  return String(businessId);
}

const means = (points: { actualKobo: number | null; forecastKobo: number | null }[]) =>
  points.filter((p) => p.actualKobo === null).map((p) => p.forecastKobo);

describe("addMonths and forecastPoints", () => {
  it("moves months across years", () => {
    expect(addMonths("2026-11", 2)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });

  it("joins the forecast on where history ends, in whole kobo", () => {
    expect(
      forecastPoints(
        [
          { month: "2026-09", value: 100 },
          { month: "2026-10", value: 200 },
        ],
        ["2026-11"],
        [{ mean: 300.4, low: 250.6, high: 349.5 }],
      ),
    ).toEqual([
      { month: "2026-09", actualKobo: 100, forecastKobo: null, lowKobo: null, highKobo: null },
      { month: "2026-10", actualKobo: 200, forecastKobo: 200, lowKobo: 200, highKobo: 200 },
      { month: "2026-11", actualKobo: null, forecastKobo: 300, lowKobo: 251, highKobo: 350 },
    ]);
    // No forecast, or no history to join: history alone.
    expect(forecastPoints([{ month: "2026-10", value: 5 }], ["2026-11"], null)).toHaveLength(1);
    expect(forecastPoints([], ["2026-11"], [{ mean: 1, low: 0, high: 2 }])).toEqual([]);
  });
});

describe("businessForecast", () => {
  it("forecasts nothing for a farm with no whole month behind it", async () => {
    const empty = await businessForecast(wholeBusiness(String(oid())), TODAY);
    expect(empty.months).toEqual(["2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04"]);
    expect(empty.history).toEqual([]);
    expect(empty.revenue).toEqual({ method: null, lowConfidence: false, points: [] });
    // Only this month so far: still nothing whole to go on.
    const fresh = await businessForecast(wholeBusiness(await farm({ "2026-11": { income: 1000 } })), TODAY);
    expect(fresh.history).toEqual([]);
  });

  it("draws a line under six months, saying it's rough, and Holt's trend from six", async () => {
    // Income climbing ₦1m a month from June; rent a steady ₦100,000.
    const months = {
      "2026-06": { income: 1_000_000, costs: 100_000 },
      "2026-07": { income: 2_000_000, costs: 100_000 },
      "2026-08": { income: 3_000_000, costs: 100_000 },
      "2026-09": { income: 4_000_000, costs: 100_000 },
      "2026-10": { income: 5_000_000, costs: 100_000 },
    };
    const short = await businessForecast(wholeBusiness(await farm(months)), TODAY, 2);
    expect(short.history.map((m) => m.month)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]);
    expect(short.revenue).toMatchObject({ method: "line", lowConfidence: true });
    expect(means(short.revenue.points)).toEqual([600_000_000, 700_000_000]);
    expect(means(short.costs.points)).toEqual([10_000_000, 10_000_000]);
    // Profit is income less costs, so the three agree; a perfect line has no spread.
    expect(short.profit.points.at(-1)).toMatchObject({
      forecastKobo: 690_000_000,
      lowKobo: 690_000_000,
      highKobo: 690_000_000,
    });

    const six = await businessForecast(
      wholeBusiness(await farm({ "2026-05": { income: 0, costs: 100_000 }, ...months })),
      TODAY,
      2,
    );
    expect(six.revenue).toMatchObject({ method: "holt", lowConfidence: false });
    // May's nothing then a climb: the trend carries it on.
    expect(means(six.revenue.points)[0]).toBeGreaterThan(500_000_000);
  });

  it("shows a year of history, then a forecast whose range widens further out", async () => {
    // A year of a growing farm, uneven month to month.
    const income = [2.1, 2.8, 2.4, 3.3, 3.0, 3.9, 3.5, 4.4, 4.1, 4.9, 4.6, 5.5];
    const months = Object.fromEntries(
      income.map((m, i) => [addMonths("2025-11", i), { income: m * 1_000_000, costs: m * 600_000 }]),
    );
    const f = await businessForecast(wholeBusiness(await farm(months)), TODAY, 6);
    expect(f.history).toHaveLength(12);
    expect(f.revenue).toMatchObject({ method: "holt", lowConfidence: false });
    const ahead = f.revenue.points.filter((p) => p.actualKobo === null);
    expect(ahead).toHaveLength(6);
    const widths = ahead.map((p) => p.highKobo! - p.lowKobo!);
    for (let i = 1; i < widths.length; i++) expect(widths[i]).toBeGreaterThan(widths[i - 1]);
    // Carrying the climb on.
    expect(ahead[0].forecastKobo!).toBeGreaterThan(500_000_000);
  });

  it("never forecasts income or costs below nothing", async () => {
    const falling = await businessForecast(
      wholeBusiness(
        await farm({
          "2026-07": { income: 4_000_000 },
          "2026-08": { income: 3_000_000 },
          "2026-09": { income: 2_000_000 },
          "2026-10": { income: 1_000_000 },
        }),
      ),
      TODAY,
      3,
    );
    expect(means(falling.revenue.points)).toEqual([0, 0, 0]);
    expect(falling.revenue.points.every((p) => (p.lowKobo ?? 0) >= 0)).toBe(true);
  });

  it("looks back at most three years", async () => {
    const old = await farm({ "2021-03": { costs: 1000 }, "2026-10": { income: 1000 } });
    const f = await businessForecast(wholeBusiness(old), TODAY, 1);
    expect(f.history).toHaveLength(HISTORY_MONTHS);
    expect(f.history[0].month).toBe("2023-11");
    expect(f.revenue.method).toBe("holt-winters");
  }, 30_000);
});
