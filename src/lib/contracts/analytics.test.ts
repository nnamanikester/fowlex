import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { contractAnalytics } from "./analytics";
import { contractDashboard } from "./dashboard";
import { createContract } from "./service";
import { periodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createCustomer } from "@/lib/customers/service";
import { SalesOrderModel } from "@/models/sales-order";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

async function farm() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", termsDays: 14 });
  const bukka = await createCustomer(owner, { name: "Bukka Hut", type: "restaurant", termsDays: 7 });
  const terms = {
    pricing: "perBird",
    priceKobo: 700_000,
    minPer: "week",
    deliveryEvery: "weekly",
    termsDays: 14,
    notes: "",
  };
  // The Grill: 200 birds a week from 1 November, a year. Bukka: no minimum, ending 20 December.
  const grillDeal = await createContract(
    owner,
    { ...terms, customerId: grill.id, minBirds: 200, startDate: "2026-11-01", endDate: "2027-10-31", activate: true },
    TODAY,
  );
  const bukkaDeal = await createContract(
    owner,
    { ...terms, customerId: bukka.id, startDate: "2026-06-21", endDate: "2026-12-20", activate: true },
    TODAY,
  );
  const draft = await createContract(
    owner,
    { ...terms, customerId: bukka.id, startDate: "2027-01-01", endDate: "2027-06-30" },
    TODAY,
  );
  const order = (contractId: string, customerId: string, deliveryDate: string, birds: number, status = "delivered") =>
    SalesOrderModel.collection.insertOne({
      farmId: new Types.ObjectId(owner.farmId),
      customerId: new Types.ObjectId(customerId),
      contractId: new Types.ObjectId(contractId),
      number: `SO-${Math.random()}`,
      status,
      deliveryDate,
      lines: [{ batchId: new Types.ObjectId(), birds, weightGrams: 0, priceKobo: 700_000, pricing: "perBird" }],
      totalKobo: birds * 700_000,
      deletedAt: null,
    });
  // The Grill took 150 a week for three weeks: under the 200 they agreed to.
  for (const d of ["2026-11-03", "2026-11-10", "2026-11-17"]) await order(grillDeal.id, grill.id, d, 150);
  // Bukka: 80 in October, 40 in November, and one still to deliver.
  await order(bukkaDeal.id, bukka.id, "2026-10-14", 80, "invoiced");
  await order(bukkaDeal.id, bukka.id, "2026-11-05", 40);
  await order(bukkaDeal.id, bukka.id, "2026-12-02", 30, "pending");
  return { owner, grillDeal, bukkaDeal, draft };
}

describe("contractAnalytics", () => {
  it("puts a contract that's behind in the at-risk list, as its own page says (the plan's check)", async () => {
    const { owner, grillDeal, bukkaDeal, draft } = await farm();
    const a = await contractAnalytics(owner.farmId, periodRange("month", TODAY), TODAY);

    const own = (await contractDashboard(owner.farmId, grillDeal.id, TODAY))!.fulfilment;
    expect(own.customer.state).toBe("behind");
    expect(a.atRisk.map((r) => r.id)).toEqual([grillDeal.id]);
    const grill = a.rows.find((r) => r.id === grillDeal.id)!;
    expect(grill.fulfilment).toEqual(own);
    // Bukka is keeping to theirs and ends in 22 days: due for renewal.
    expect(a.rows.find((r) => r.id === bukkaDeal.id)!.atRisk).toBe(false);
    expect(a.renewals.map((r) => [r.id, r.endsIn])).toEqual([[bukkaDeal.id, 22]]);
    // A draft isn't running: no fulfilment, never at risk.
    expect(a.rows.find((r) => r.id === draft.id)).toMatchObject({ fulfilment: null, atRisk: false });

    // Across the running contracts, to date.
    expect(a.active).toBe(2);
    const bukka = (await contractDashboard(owner.farmId, bukkaDeal.id, TODAY))!.fulfilment;
    expect(a.promisedToDate).toBe((own.promisedToDate ?? 0) + (bukka.promisedToDate ?? 0));
    expect(a.deliveredToDate).toBe(own.deliveredToDate + bukka.deliveredToDate);
    expect(a.rate).toBe(Math.round((a.deliveredToDate / a.promisedToDate) * 1000) / 10);

    // November: 450 to the Grill and 40 to Bukka delivered; October's 80 is the period before.
    expect(a.delivered).toBe(490);
    expect(a.previousDelivered).toBe(80);
    const [november] = a.months;
    expect(november.delivered).toBe(490);
    expect(november.promised).toBe(
      own.periods.filter((p) => p.start.startsWith("2026-11")).reduce((n, p) => n + (p.promised ?? 0), 0),
    );
  });

  it("is quiet with no contracts", async () => {
    const a = await contractAnalytics(String(oid()), periodRange("3m", TODAY), TODAY);
    expect(a).toMatchObject({ rows: [], active: 0, rate: null, atRisk: [], renewals: [], delivered: 0 });
    expect(a.months.map((m) => m.promised)).toEqual([0, 0, 0]);
  });
});
