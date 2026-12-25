import { describe, expect, it } from "vitest";

import { filterExpenses } from "./filter";
import { expenseInsights, REST } from "./insights";
import { periodRange } from "@/lib/analytics/period";

const TODAY = "2026-11-20";

let n = 0;
const e = (date: string, category: string, amountKobo: number, more: Record<string, unknown> = {}) =>
  ({
    id: String(++n),
    number: `EXP-${n}`,
    date,
    category,
    description: `${category} ${n}`,
    amountKobo,
    approval: "approved",
    paymentStatus: "paid",
    batchId: null as string | null,
    payeeName: "",
    supplierId: null as string | null,
    method: "cash" as const,
    paidOn: date,
    notes: "",
    receipt: null,
    ...more,
  }) as unknown as Parameters<typeof filterExpenses>[0][number] & Parameters<typeof expenseInsights>[0][number];

const categories = [
  { key: "feed", name: "Feed" },
  { key: "transport", name: "Transport" },
  { key: "rent", name: "Rent" },
];

const expenses: Parameters<typeof filterExpenses>[0] & Parameters<typeof expenseInsights>[0] = [
  e("2026-11-02", "feed", 40_000_000, { batchId: "b1" }),
  e("2026-11-10", "feed", 20_000_000, { batchId: "b1", paymentStatus: "unpaid" }),
  e("2026-11-05", "rent", 30_000_000),
  e("2026-11-12", "transport", 5_000_000, { paymentStatus: "paying" }),
  // Waiting and rejected don't count.
  e("2026-11-14", "transport", 9_000_000, { approval: "pending", paymentStatus: "unpaid" }),
  e("2026-11-15", "rent", 7_000_000, { approval: "rejected", paymentStatus: "unpaid" }),
  // October, for the period before (to the 20th), and last month's whole.
  e("2026-10-08", "feed", 25_000_000),
  e("2026-10-25", "transport", 3_000_000, { paymentStatus: "failed" }),
];

describe("expenseInsights", () => {
  const period = periodRange("month", TODAY);
  const i = expenseInsights(expenses, categories, period, TODAY);

  it("adds up each category as the table does for the same period and filters (the plan's check)", () => {
    for (const c of i.categories) {
      const rows = filterExpenses(
        expenses,
        { query: "", month: "", category: c.key, status: "approved", from: period.from, to: period.to },
        { categories, suppliers: new Map() },
      );
      expect(c.kobo).toBe(rows.reduce((s, r) => s + r.amountKobo, 0));
    }
    expect(i.categories).toEqual([
      { key: "feed", name: "Feed", kobo: 60_000_000 },
      { key: "rent", name: "Rent", kobo: 30_000_000 },
      { key: "transport", name: "Transport", kobo: 5_000_000 },
    ]);
  });

  it("compares with the period before, splits batch and shared costs, and projects the month", () => {
    expect(i).toMatchObject({ spentKobo: 95_000_000, previousKobo: 25_000_000, count: 4 });
    expect(i).toMatchObject({ batchKobo: 60_000_000, sharedKobo: 35_000_000 });
    expect(i.split).toEqual([{ month: "2026-11", batchKobo: 60_000_000, sharedKobo: 35_000_000 }]);
    expect(i.months).toEqual([{ month: "2026-11", feed: 60_000_000, rent: 30_000_000, transport: 5_000_000 }]);
    // ₦950,000 in 20 days of 30: ₦1,425,000 by the month's end; October was ₦280,000.
    expect(i).toMatchObject({ monthSoFarKobo: 95_000_000, monthProjectedKobo: 142_500_000, lastMonthKobo: 28_000_000 });
    expect(i.largest.map((x) => x.amountKobo)).toEqual([40_000_000, 30_000_000, 20_000_000, 5_000_000]);
  });

  it("says what's owed, on its way and waiting", () => {
    // November's unpaid feed and October's failed transport; not the rejected rent or the waiting one.
    expect(i).toMatchObject({ owedKobo: 23_000_000 + 9_000_000, owedCount: 3, sendingKobo: 5_000_000 });
    expect(i).toMatchObject({ waitingKobo: 9_000_000, waitingCount: 1 });
  });

  it("folds categories past six into everything else, and sees January's last month as December", () => {
    const many = ["a", "b", "c", "d", "e", "f", "g"].map((k, x) => e("2026-01-10", k, (x + 1) * 100));
    const j = expenseInsights(many, [], periodRange("month", "2026-01-15"), "2026-01-15");
    expect(j.series).toHaveLength(6);
    expect(j.series.at(-1)).toEqual({ key: REST, label: "Everything else" });
    expect(j.months[0][REST]).toBe(300);
  });

  it("keeps the built-in Other category apart from everything else, each once", () => {
    const many = ["other", "b", "c", "d", "e", "f", "g"].map((k, x) => e("2026-01-10", k, (7 - x) * 100));
    const j = expenseInsights(many, [], periodRange("month", "2026-01-15"), "2026-01-15");
    const keys = j.series.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("other");
    expect(j.months[0].other).toBe(700);
    expect(j.months[0][REST]).toBe(300);
    expect(j.lastMonthKobo).toBe(0);
  });
});

describe("filterExpenses, by days, batch and approval", () => {
  const f = (more: Record<string, unknown>) =>
    filterExpenses(
      expenses,
      { query: "", month: "", category: "", status: "all", ...more },
      { categories, suppliers: new Map() },
    ).length;
  it("keeps what's between two days, on a batch or shared, waiting or approved", () => {
    expect(f({ from: "2026-11-01", to: "2026-11-10" })).toBe(3);
    expect(f({ batch: "b1" })).toBe(2);
    expect(f({ batch: "shared" })).toBe(6);
    expect(f({ status: "waiting" })).toBe(1);
    expect(f({ status: "approved" })).toBe(6);
  });
});
