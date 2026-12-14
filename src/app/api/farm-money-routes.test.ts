import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as reportFile } from "./reports/[kind]/route";
import { GET as summary } from "./reports/summary/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { customRange } from "@/lib/analytics/period";
import { createBatch } from "@/lib/batches/service";
import { createFarm } from "@/lib/businesses/service";
import { createExpense } from "@/lib/expenses/service";
import { moneyScopeOf } from "@/lib/farms/service";
import { financeAnalytics } from "@/lib/finance/analytics";
import { type Scope } from "@/lib/finance/scope";
import { plannerBaseline } from "@/lib/forecast/baseline";
import { businessForecast } from "@/lib/forecast/series";
import { forecastAccuracy, takeAllSnapshots } from "@/lib/forecast/snapshots";
import { createHouse } from "@/lib/houses/service";
import { buildReport } from "@/lib/reports/build";
import { ExpenseModel } from "@/models/expense";
import { ForecastSnapshotModel } from "@/models/forecast-snapshot";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
});

const TODAY = "2026-12-10";
const NOVEMBER = customRange("2026-11-01", "2026-11-30", TODAY);
const options = { period: NOVEMBER, basis: "accrual" as const, by: "month" as const, today: TODAY };
const get = (url: string) => new Request(`https://app.fowlex.com${url}`);
const kind = (k: string) => ({ params: Promise.resolve({ kind: k }) });

/**
 * One business, two farms, November. The north site: 1,000 birds, ₦700,000 of them sold, ₦10,000
 * of labour. The south site: 500 birds, ₦350,000 sold, ₦5,000 of labour. The business's own:
 * ₦100,000 invoiced for no batch (a delivery fee), and ₦30,000 rent every farm shares, by bird-days
 * two to one.
 */
async function twoFarms() {
  const north = actor({ email: "ada@farm.ng" });
  await seatActors();
  const southFarm = await createFarm(north.businessId, { name: "South site" });
  const south: CurrentUser = { ...north, farmId: String(southFarm._id) };
  const businessId = new Types.ObjectId(north.businessId);
  const customerId = new Types.ObjectId();
  const invoice = async (totalKobo: number, lines: Record<string, unknown>[]) => {
    const order = lines.length
      ? (
          await SalesOrderModel.collection.insertOne({
            businessId,
            customerId,
            number: `SO-${Math.random()}`,
            status: "delivered",
            deliveryDate: "2026-11-15",
            lines,
            deliveryKobo: 0,
          })
        ).insertedId
      : null;
    await InvoiceModel.collection.insertOne({
      businessId,
      customerId,
      number: `INV-${Math.random()}`,
      state: "sent",
      issueDate: "2026-11-15",
      dueDate: "2026-12-15",
      orderIds: order ? [order] : [],
      subtotalKobo: totalKobo,
      discountKobo: 0,
      vatKobo: 0,
      totalKobo,
      paidKobo: 0,
      deletedAt: null,
    });
  };
  for (const [who, birds, soldKobo, labourKobo] of [
    [north, 1000, 70_000_000, 1_000_000],
    [south, 500, 35_000_000, 500_000],
  ] as const) {
    const house = await createHouse(who, { name: "House 1", capacity: 5000 });
    const { batch } = await createBatch(
      who,
      {
        houseId: house.id,
        placedOn: "2026-11-01",
        breed: "Ross 308",
        delivered: birds,
        pricePerChickKobo: 0,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      { confirm: true },
      TODAY,
    );
    await invoice(soldKobo, [
      {
        batchId: new Types.ObjectId(batch.id),
        birds: 100,
        priceKobo: soldKobo / 100,
        pricing: "perBird",
        weightGrams: 0,
      },
    ]);
    await createExpense(
      who,
      {
        date: "2026-11-10",
        category: "labour",
        description: "Labour",
        amountKobo: labourKobo,
        batchId: batch.id,
        payeeName: "",
        method: "cash",
      },
      {},
      TODAY,
    );
  }
  // What belongs to no farm: income from no batch, and rent the whole business shares.
  await invoice(10_000_000, []);
  await ExpenseModel.collection.insertOne({
    businessId,
    farmId: null,
    number: "EXP-RENT",
    category: "rent",
    description: "Rent",
    date: "2026-11-05",
    amountKobo: 3_000_000,
    approval: "approved",
    capital: false,
    batchId: null,
    paymentStatus: "paid",
    paidOn: "2026-11-05",
    deletedAt: null,
  });
  const all: CurrentUser = { ...north, allFarms: true };
  return {
    north,
    south,
    all,
    scopes: { all: await moneyScopeOf(all), north: await moneyScopeOf(north), south: await moneyScopeOf(south) },
  };
}

const pnlOf = async (scope: Scope) => (await financeAnalytics(scope, NOVEMBER, TODAY)).pnl;

describe("Finance, Reports and Forecasts with two farms", () => {
  it("open on the whole business: both farms' figures added up, and what's no farm's", async () => {
    const { scopes } = await twoFarms();
    expect(scopes.all.farmId).toBeNull();
    const [all, north, south] = await Promise.all([pnlOf(scopes.all), pnlOf(scopes.north), pnlOf(scopes.south)]);
    // Each farm: its own batches' income and costs, and its share of the rent (by bird-days).
    expect(north).toMatchObject({ incomeKobo: 70_000_000, directKobo: 1_000_000 });
    expect(south).toMatchObject({ incomeKobo: 35_000_000, directKobo: 500_000 });
    expect(north.sharedKobo).toBeGreaterThan(south.sharedKobo);
    expect(north.sharedKobo + south.sharedKobo).toBe(3_000_000);
    // The whole business: both, and the ₦100,000 from no batch.
    expect(all.incomeKobo).toBe(north.incomeKobo + south.incomeKobo + 10_000_000);
    expect(all.costKobo).toBe(north.costKobo + south.costKobo);
    expect(all.profitKobo).toBe(north.profitKobo + south.profitKobo + 10_000_000);

    // Money in, out and owed stay the business's whichever farm is in view.
    const [a, s] = await Promise.all([
      financeAnalytics(scopes.all, NOVEMBER, TODAY),
      financeAnalytics(scopes.south, NOVEMBER, TODAY),
    ]);
    expect(s.farmId).toBe(scopes.south.farmId);
    expect(s.receivables).toEqual(a.receivables);
    expect(s.cashTotals).toEqual(a.cashTotals);
    expect(s.payables).toEqual(a.payables);

    // Reports: profit and spending follow the farm; the rest are the business's, and say so.
    const profit = async (scope: Scope) => (await buildReport(scope, "profit", options)).total!;
    const [pAll, pNorth, pSouth] = await Promise.all([profit(scopes.all), profit(scopes.north), profit(scopes.south)]);
    expect(pNorth[1]).toBe(70_000_000);
    expect(pSouth[1]).toBe(35_000_000);
    expect(pAll[1]).toBe((pNorth[1] as number) + (pSouth[1] as number) + 10_000_000);
    expect(pAll[4]).toBe((pNorth[4] as number) + (pSouth[4] as number) + 10_000_000);
    const spent = async (scope: Scope) => (await buildReport(scope, "expenses", options)).total![2];
    // Each farm's own costs; the shared rent is only in the business's.
    expect(await spent(scopes.north)).toBe(1_000_000);
    expect(await spent(scopes.south)).toBe(500_000);
    expect(await spent(scopes.all)).toBe(1_000_000 + 500_000 + 3_000_000);
    const southCash = await buildReport(scopes.south, "cashflow", options);
    expect(southCash.farm).toBe("All farms");
    expect(southCash.note).toMatch(/^Payments, invoices and pay go through the business's accounts/);
    expect((await buildReport(scopes.south, "expenses", options)).note).toMatch(/Costs shared by every farm/);

    // Forecasts: November's history the same way.
    const history = async (scope: Scope) => (await businessForecast(scope, TODAY, 3)).history;
    const [hAll, hNorth, hSouth] = await Promise.all([
      history(scopes.all),
      history(scopes.north),
      history(scopes.south),
    ]);
    expect(hNorth).toEqual([expect.objectContaining({ month: "2026-11", incomeKobo: 70_000_000 })]);
    expect(hAll[0].incomeKobo).toBe(hNorth[0].incomeKobo + hSouth[0].incomeKobo + 10_000_000);
    expect(hAll[0].costKobo).toBe(hNorth[0].costKobo + hSouth[0].costKobo);

    // The what-if planner starts from the farm in view.
    expect((await plannerBaseline(scopes.north, TODAY)).input.chicksPerBatch).toBe(1000);
    expect((await plannerBaseline(scopes.south, TODAY)).input.chicksPerBatch).toBe(500);
    expect((await plannerBaseline(scopes.all, TODAY)).input.chicksPerBatch).toBe(750);
  });

  it("keeps a forecast each month for the business and for each farm, and checks each against its own", async () => {
    const { scopes } = await twoFarms();
    expect(await takeAllSnapshots("2026-12-01")).toBe(3);
    expect(await takeAllSnapshots("2026-12-01")).toBe(0);
    const kept = await ForecastSnapshotModel.find({ businessId: scopes.all.businessId, month: "2026-12" }).lean();
    expect(kept.map((s) => (s.farmId ? String(s.farmId) : null)).sort()).toEqual(
      [null, scopes.north.farmId, scopes.south.farmId].sort(),
    );
    const first = (farmId: string | null) => kept.find((s) => String(s.farmId ?? null) === String(farmId))!.points[0];
    // A straight line from one month: each forecasts its own November again.
    expect(first(scopes.south.farmId).incomeKobo).toBe(35_000_000);
    expect(first(null).incomeKobo).toBe(115_000_000);

    const south = await forecastAccuracy(scopes.south, "2027-01-05");
    expect(south.income).toEqual([
      expect.objectContaining({ month: "2026-12", forecastKobo: 35_000_000, actualKobo: 0 }),
    ]);
    expect((await forecastAccuracy(scopes.all, "2027-01-05")).income[0].forecastKobo).toBe(115_000_000);
  });

  it("names the farm, or All farms, on a report's CSV and in its file name", async () => {
    const { all, south } = await twoFarms();
    const csv = async () => {
      const res = await reportFile(
        get("/api/reports/profit?period=custom&from=2026-11-01&to=2026-11-30&format=csv"),
        kind("profit"),
      );
      return { text: await res.text(), file: res.headers.get("Content-Disposition") };
    };
    session.user = all;
    const whole = await csv();
    expect(whole.text.replace(/^\uFEFF/, "").split("\r\n")[0]).toMatch(/^"Profit and loss by month · All farms","/);
    expect(whole.file).toMatch(/filename="fowlex-all-farms-profit-by-month-/);
    expect(whole.text).toContain('"Total",1150000,15000,30000,1105000,');

    session.user = south;
    const one = await csv();
    expect(one.text.replace(/^\uFEFF/, "").split("\r\n")[0]).toMatch(/^"Profit and loss by month · South site","/);
    expect(one.file).toMatch(/filename="fowlex-south-site-profit-by-month-/);
    // Its own income and costs; its share of the rent by bird-days.
    expect(one.text).toContain('"Total",350000,5000,');

    // The headline numbers follow the farm too.
    expect((await (await summary()).json()).revenueKobo).toBe(0);
    session.user = all;
    expect((await (await summary()).json()).farmId).toBeNull();
  });
});
