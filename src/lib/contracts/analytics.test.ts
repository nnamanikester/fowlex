import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { askContractFilters, contractAnalytics, contractList, readContractFilters } from "./analytics";
import { contractCsvLine, shortfall } from "./csv";
import { contractDashboard } from "./dashboard";
import { countContracts, createContract, pageContracts, pageTemplates } from "./service";
import { ContractModel, ContractTemplateModel } from "@/models/contract";
import { periodRange } from "@/lib/analytics/period";
import { createCustomer } from "@/lib/customers/service";
import { SalesOrderModel } from "@/models/sales-order";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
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
      businessId: new Types.ObjectId(owner.businessId),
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
    const a = await contractAnalytics(owner.businessId, periodRange("month", TODAY), TODAY);

    const own = (await contractDashboard(owner.businessId, grillDeal.id, TODAY))!.fulfilment;
    expect(own.customer.state).toBe("behind");
    expect(a.atRisk.map((r) => r.id)).toEqual([grillDeal.id]);
    const list = await contractList(owner.businessId, { today: TODAY, filters: {}, ask: { page: 1, size: 50 } });
    const grill = list.rows.find((r) => r.id === grillDeal.id)!;
    expect(grill.fulfilment).toEqual(own);
    // Bukka is keeping to theirs and ends in 22 days: due for renewal.
    expect(list.rows.find((r) => r.id === bukkaDeal.id)!.atRisk).toBe(false);
    expect(a.renewals.map((r) => [r.id, r.endsIn])).toEqual([[bukkaDeal.id, 22]]);
    // A draft isn't running: no fulfilment, never at risk, and not in the summary.
    expect(list.rows.find((r) => r.id === draft.id)).toMatchObject({ fulfilment: null, atRisk: false });
    expect(a.valued.map((r) => r.id).sort()).toEqual([grillDeal.id, bukkaDeal.id].sort());

    // Across the running contracts, to date.
    expect(a.active).toBe(2);
    const bukka = (await contractDashboard(owner.businessId, bukkaDeal.id, TODAY))!.fulfilment;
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
    expect(a).toMatchObject({ valued: [], active: 0, rate: null, atRisk: [], renewals: [], delivered: 0 });
    expect(a.months.map((m) => m.promised)).toEqual([0, 0, 0]);
  });
});

/** A contract stored as it is, for ones the screens can't make (long ended) and for many at once. */
const stored = (businessId: string, customerId: string, i: number, extra: Record<string, unknown> = {}) => ({
  businessId: new Types.ObjectId(businessId),
  customerId: new Types.ObjectId(customerId),
  number: `CON-OLD-${String(i).padStart(5, "0")}`,
  pricing: "perBird",
  priceKobo: 500_000,
  minBirds: null,
  minPer: "week",
  deliveryEvery: "weekly",
  termsDays: 7,
  startDate: "2025-01-01",
  endDate: "2025-06-30",
  reviewOn: null,
  notes: "",
  document: null,
  status: "terminated",
  terminatedOn: "2025-03-01",
  deletedAt: null,
  ...extra,
});

describe("contractList", () => {
  const ask = (page = 1, size = 50) => ({ page, size });
  const ids = (p: { rows: { id: string }[] }) => p.rows.map((r) => r.id);

  it("puts those at risk first, then the newest start, a page at a time", async () => {
    const { owner, grillDeal, bukkaDeal, draft } = await farm();
    const list = (page: number, filters = {}) =>
      contractList(owner.businessId, { today: TODAY, filters, ask: ask(page, 2) });
    const first = await list(1);
    expect(ids(first)).toEqual([grillDeal.id, draft.id]);
    expect(first).toMatchObject({ total: 3, page: 1, size: 2 });
    expect(first.rows[0]).toMatchObject({ atRisk: true, customerName: "The Grill" });
    const second = await list(2);
    expect(ids(second)).toEqual([bukkaDeal.id]);
    expect(second.rows[0]).toMatchObject({ atRisk: false, endsIn: 22 });
    expect(second.rows[0].fulfilment).not.toBeNull();
  });

  it("sorts the whole list by a column when asked, those at risk no longer first", async () => {
    const { owner, grillDeal, bukkaDeal, draft } = await farm();
    const list = (page: number, sort: Parameters<typeof contractList>[1]["sort"]) =>
      contractList(owner.businessId, { today: TODAY, filters: {}, ask: ask(page, 2), sort });
    const byEnd = [...[grillDeal, bukkaDeal, draft]].sort(
      (a, b) => b.endDate.localeCompare(a.endDate) || b.id.localeCompare(a.id),
    );
    expect([
      ...ids(await list(1, { sort: "runs", dir: -1 })),
      ...ids(await list(2, { sort: "runs", dir: -1 })),
    ]).toEqual(byEnd.map((c) => c.id));
    const byStatus = await list(1, { sort: "status", dir: 1 });
    expect(byStatus.rows[0].status).toBe("active");
  });

  it("writes a contract's CSV line as the table shows it", async () => {
    const { owner, grillDeal } = await farm();
    const page = await contractList(owner.businessId, { today: TODAY, filters: {}, ask: ask() });
    const grill = page.rows.find((r) => r.id === grillDeal.id)!;
    const line = contractCsvLine(grill);
    expect(line.slice(0, 3)).toEqual([`The Grill ${grill.number}`, "Active", grill.priceKobo / 100]);
    expect(line[6]).toBe(shortfall(grill) ?? "Both sides");
    expect(shortfall({ ...grill, fulfilment: null })).toBeNull();
    expect(contractCsvLine({ ...grill, status: "draft", fulfilment: null })[6]).toBe("");
  });

  it("reads the filters an API is asked for, refusing one that can't be", () => {
    const ask = (q: string) => askContractFilters(new URLSearchParams(q));
    expect(ask("q= grill &status=active&health=risk")).toEqual({ q: "grill", status: "active", health: "risk" });
    expect(ask("")).toEqual({ q: "", status: undefined, health: undefined });
    expect(() => ask("status=lost")).toThrow(expect.objectContaining({ status: 400, field: "status" }));
    expect(() => ask("health=fine")).toThrow(expect.objectContaining({ status: 400, field: "health" }));
  });

  it("filters by where each stands, how it's kept and words, in the query", async () => {
    const { owner, grillDeal, bukkaDeal, draft } = await farm();
    const bukka = String(bukkaDeal.customerId);
    const old = await ContractModel.collection.insertOne(
      stored(owner.businessId, bukka, 1, { status: "active", terminatedOn: null }),
    );
    const gone = await ContractModel.collection.insertOne(stored(owner.businessId, bukka, 2));
    const list = async (filters: Parameters<typeof contractList>[1]["filters"]) =>
      ids(await contractList(owner.businessId, { today: TODAY, filters, ask: ask() }));

    expect(await list({ status: "active" })).toEqual([grillDeal.id, bukkaDeal.id]);
    expect(await list({ status: "draft" })).toEqual([draft.id]);
    expect(await list({ status: "expired" })).toEqual([String(old.insertedId)]);
    expect(await list({ status: "terminated" })).toEqual([String(gone.insertedId)]);
    expect(await list({ health: "risk" })).toEqual([grillDeal.id]);
    expect(await list({ health: "keeping" })).toEqual([bukkaDeal.id]);
    expect(await list({ health: "ending" })).toEqual([bukkaDeal.id]);
    expect(await list({ q: "grill" })).toEqual([grillDeal.id]);
    expect(await list({ q: grillDeal.number.toLowerCase() })).toEqual([grillDeal.id]);
    expect(await list({ q: "nobody at all" })).toEqual([]);
    expect(await list({ q: "bukka", status: "draft" })).toEqual([draft.id]);
    expect(await countContracts(owner.businessId)).toBe(5);
  });

  it("pages one customer's contracts, and none for a customer that can't be", async () => {
    const { owner, bukkaDeal, draft } = await farm();
    const page = await pageContracts(owner.businessId, { customerId: String(bukkaDeal.customerId) }, ask(), {
      today: TODAY,
    });
    expect(ids(page)).toEqual([draft.id, bukkaDeal.id]);
    expect(page.total).toBe(2);
    expect(await pageContracts(owner.businessId, { customerId: "nope" }, ask())).toMatchObject({ rows: [], total: 0 });
  });

  it("reads its filters from the address, leaving out what it doesn't know", () => {
    expect(readContractFilters({ q: " grill ", status: "expired", health: "risk" })).toEqual({
      q: "grill",
      status: "expired",
      health: "risk",
    });
    expect(readContractFilters({ status: "lost", health: ["risk"] })).toEqual({
      q: "",
      status: undefined,
      health: undefined,
    });
  });

  it("opens the first page of 10,000 contracts in under a second", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const customer = await createCustomer(owner, { name: "The Grill", type: "lounge", termsDays: 14 });
    await ContractModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => stored(owner.businessId, customer.id, i)),
    );
    await ContractModel.syncIndexes();
    const started = performance.now();
    const page = await contractList(owner.businessId, { today: TODAY, filters: {}, ask: ask() });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});

describe("pageTemplates", () => {
  it("pages the templates A to Z with the total, quickly with 10,000", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    await ContractTemplateModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: new Types.ObjectId(owner.businessId),
        name: `Template ${String(9_999 - i).padStart(5, "0")}`,
        pricing: "perBird",
        priceKobo: 500_000,
        minBirds: null,
        minPer: "week",
        deliveryEvery: "weekly",
        termsDays: 7,
        months: 6,
        deletedAt: null,
      })),
    );
    await ContractTemplateModel.syncIndexes();
    const started = performance.now();
    const page = await pageTemplates(owner.businessId, { page: 1, size: 50 });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, page: 1, size: 50 });
    expect(page.rows[0].name).toBe("Template 00000");
    const last = await pageTemplates(owner.businessId, { page: 200, size: 50 });
    expect(last.rows.at(-1)!.name).toBe("Template 09999");
    expect((await pageTemplates(owner.businessId, { page: 201, size: 50 })).rows).toEqual([]);
  }, 60_000);
});
