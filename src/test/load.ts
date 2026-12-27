import type { Model } from "mongoose";
import { Types } from "mongoose";

import { listAssets } from "@/lib/assets/service";
import { todayFarm, todayFeed, todayNeeds, todayOwed, todaySales } from "@/lib/today/service";
import { listAudit } from "@/lib/audit/service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { listBatches } from "@/lib/batches/service";
import { createBusiness, createFarm } from "@/lib/businesses/service";
import { listContracts } from "@/lib/contracts/service";
import { listCustomers } from "@/lib/customers/service";
import { listExpenses } from "@/lib/expenses/service";
import { moneyScopeOf } from "@/lib/farms/service";
import { overview } from "@/lib/finance/overview";
import { financeAnalytics } from "@/lib/finance/analytics";
import { periodRange } from "@/lib/analytics/period";
import { batchAlerts } from "@/lib/batches/alerts";
import { batchCosts } from "@/lib/batches/costs";
import { listHealth } from "@/lib/health/service";
import { inventoryAnalytics } from "@/lib/inventory/analytics";
import { checklistFor } from "@/lib/onboarding/checklist";
import { listItems } from "@/lib/inventory/items";
import { listInvoices } from "@/lib/invoices/service";
import { listLogs } from "@/lib/logs/service";
import { listRuns } from "@/lib/payroll/service";
import { listEmployees } from "@/lib/people/service";
import { listRecurring } from "@/lib/recurring/service";
import { listOrders } from "@/lib/sales/service";
import { listSuppliers } from "@/lib/suppliers/service";
import { inBusiness } from "@/lib/tenancy/context";
import { listTeam } from "@/lib/users/service";
import { addDays } from "@/lib/dates";
import { AccountModel } from "@/models/account";
import { BatchModel } from "@/models/batch";
import { CustomerModel } from "@/models/customer";
import { DailyLogModel } from "@/models/daily-log";
import { EmployeeModel } from "@/models/employee";
import { ExpenseModel } from "@/models/expense";
import { HouseModel } from "@/models/house";
import { InventoryItemModel } from "@/models/inventory-item";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { SalesOrderModel } from "@/models/sales-order";
import { SupplierModel } from "@/models/supplier";
import { UserModel } from "@/models/user";

/**
 * A business with a year of records, for load tests (src/lib/load.test.ts) and the load script
 * (scripts/load.mts): two houses, a batch placed every six weeks with its daily logs, customers,
 * orders, invoices and payments, suppliers, expenses, stock items and staff. Written straight to
 * the collections (each document built by its model, so defaults and casting hold), fast enough
 * to seed hundreds of businesses.
 */
export const LOAD_YEAR = { customers: 40, orders: 200, expenses: 300, suppliers: 20, items: 15, staff: 8 };

const oid = () => new Types.ObjectId();
/** A document as its model builds it (defaults, casting), ready for a raw insert. */
function build<T>(model: Model<T>, doc: Record<string, unknown>, now: Date) {
  const built = new model(doc).toObject({ depopulate: true }) as Record<string, unknown>;
  return { ...built, createdAt: now, updatedAt: now, deletedAt: null };
}
async function insert<T>(model: Model<T>, docs: Record<string, unknown>[], now: Date) {
  if (docs.length) await model.collection.insertMany(docs.map((d) => build(model, d, now)));
}

export async function seedLoadBusiness(i: number, today: string) {
  const now = new Date(`${today}T09:00:00Z`);
  const business = await createBusiness({ name: `Load farm ${i}` });
  const farm = await createFarm(business._id, { name: `Load farm ${i}` });
  const businessId = business._id;
  const farmId = farm._id;
  const start = addDays(today, -365);

  const account = await AccountModel.create({ email: `owner${i}@load.test`, name: `Owner ${i}` });
  const owner = await UserModel.create({
    businessId,
    accountId: account._id,
    email: account.email,
    name: account.name,
    role: "owner",
    allFarms: true,
  });

  const houses = [oid(), oid()];
  await insert(
    HouseModel,
    houses.map((_id, h) => ({
      _id,
      farmId,
      businessId,
      name: `House ${h + 1}`,
      nameKey: `house ${h + 1}`,
      capacity: 5000,
    })),
    now,
  );

  // A batch every six weeks, each with a daily log for its 42 days (or up to today).
  const batches: { _id: Types.ObjectId; placedOn: string }[] = [];
  for (let b = 0; b < 9; b++) batches.push({ _id: oid(), placedOn: addDays(start, b * 42) });
  await insert(
    BatchModel,
    batches.map((batch, b) => ({
      _id: batch._id,
      farmId,
      businessId,
      houseId: houses[b % 2],
      code: `B-${batch.placedOn.slice(0, 4)}-${String(b + 1).padStart(2, "0")}`,
      year: Number(batch.placedOn.slice(0, 4)),
      seq: b + 1,
      breed: "Arbor Acres",
      placedOn: batch.placedOn,
      delivered: 2000,
      pricePerChickKobo: 85_000,
      // Sold and closed after its six weeks, as a real farm's past batches are; the last still grows.
      ...(addDays(batch.placedOn, 42) < today && { status: "closed", closedOn: addDays(batch.placedOn, 42) }),
    })),
    now,
  );
  const logs: Record<string, unknown>[] = [];
  for (const batch of batches)
    for (let d = 0; d < 42; d++) {
      const date = addDays(batch.placedOn, d);
      if (date > today) break;
      logs.push({ farmId, businessId, batchId: batch._id, date, deaths: d % 5, feedKg: 40 + d * 4 });
    }
  await insert(DailyLogModel, logs, now);

  const customers = Array.from({ length: LOAD_YEAR.customers }, (_, c) => ({
    _id: oid(),
    businessId,
    name: `Customer ${c}`,
    type: c % 2 ? "restaurant" : "retailer",
    termsDays: 14,
  }));
  await insert(CustomerModel, customers, now);

  const orders: Record<string, unknown>[] = [];
  const invoices: Record<string, unknown>[] = [];
  const payments: Record<string, unknown>[] = [];
  for (let o = 0; o < LOAD_YEAR.orders; o++) {
    const date = addDays(start, Math.floor((o * 365) / LOAD_YEAR.orders));
    const customer = customers[o % customers.length];
    const totalKobo = 50_000_00 + o * 1000;
    const invoiceId = oid();
    orders.push({
      businessId,
      number: `SO-${String(o + 1).padStart(4, "0")}`,
      customerId: customer._id,
      deliveryDate: date,
      status: "invoiced",
      lines: [{ batchId: batches[o % batches.length]._id, birds: 20, priceKobo: totalKobo / 20, pricing: "perBird" }],
      totalKobo,
      invoiceId,
    });
    invoices.push({
      _id: invoiceId,
      businessId,
      number: `INV-${String(o + 1).padStart(4, "0")}`,
      customerId: customer._id,
      lines: [{ description: "Broilers", amountKobo: totalKobo }],
      issueDate: date,
      dueDate: addDays(date, 14),
      subtotalKobo: totalKobo,
      totalKobo,
      state: "sent",
    });
    if (o % 4 !== 0)
      payments.push({
        businessId,
        invoiceId,
        customerId: customer._id,
        amountKobo: totalKobo,
        method: "bank-transfer",
        date: addDays(date, 7),
      });
  }
  await insert(SalesOrderModel, orders, now);
  await insert(InvoiceModel, invoices, now);
  await insert(PaymentModel, payments, now);

  await insert(
    SupplierModel,
    Array.from({ length: LOAD_YEAR.suppliers }, (_, s) => ({
      businessId,
      name: `Supplier ${s}`,
      nameKey: `supplier ${s}`,
    })),
    now,
  );
  await insert(
    ExpenseModel,
    Array.from({ length: LOAD_YEAR.expenses }, (_, e) => ({
      businessId,
      farmId: e % 3 ? farmId : null,
      number: `EXP-${String(e + 1).padStart(4, "0")}`,
      date: addDays(start, Math.floor((e * 365) / LOAD_YEAR.expenses)),
      category: e % 2 ? "Feed" : "Fuel",
      amountKobo: 20_000_00 + e * 500,
      method: "transfer",
      paymentStatus: "paid",
    })),
    now,
  );
  await insert(
    InventoryItemModel,
    Array.from({ length: LOAD_YEAR.items }, (_, t) => ({
      farmId,
      businessId,
      name: `Item ${t}`,
      nameKey: `item ${t}`,
      category: "feed",
      unit: "kg",
    })),
    now,
  );
  await insert(
    EmployeeModel,
    Array.from({ length: LOAD_YEAR.staff }, (_, s) => ({
      businessId,
      name: `Worker ${s}`,
      startDate: start,
      payType: "monthly",
      rateKobo: 80_000_00,
    })),
    now,
  );
  return {
    businessId: String(businessId),
    farmId: String(farmId),
    ownerId: String(owner._id),
    accountId: String(account._id),
  };
}

/** How long `fn` takes, best of two (the first call warms the connection, as a page's would). */
async function timed<T>(fn: () => Promise<T>) {
  let best = Infinity;
  let result: T | undefined;
  for (let i = 0; i < 2; i++) {
    const started = performance.now();
    result = await fn();
    best = Math.min(best, performance.now() - started);
  }
  return { ms: best, result: result as T };
}

/** The Overview and every list's service for a seeded business, timed (ms), with what each found. */
export async function loadTimings(me: Awaited<ReturnType<typeof seedLoadBusiness>>, today: string) {
  const user: CurrentUser = {
    id: me.ownerId,
    accountId: me.accountId,
    businessId: me.businessId,
    farmId: me.farmId,
    allFarms: true,
    access: { allFarms: true, farmIds: [] },
    name: "Owner",
    email: "owner@load.test",
    role: "owner",
  };
  const batch = (await BatchModel.findOne({ farmId: me.farmId }).sort({ placedOn: -1 }).lean())!;
  const id = String(batch._id);
  const onFarm = { ...user, allFarms: false };
  // Each part's own loader (17.13): a page shows its parts as each is ready, so each must be quick.
  const pages: Record<string, () => Promise<unknown>> = {
    "overview: money": async () => overview(await moneyScopeOf(user), today),
    "overview: getting started": () => checklistFor(user),
    "overview: alerts": async () => batchAlerts(me.farmId, await listBatches(me.farmId, today), today),
    "today: needs": () => todayNeeds(user, today),
    "today: farm": () => todayFarm(user, today),
    "today: feed": () => todayFeed(user, today),
    "today: sales": () => todaySales(user, today),
    "today: owed": () => todayOwed(user, today),
    "batch: health": () => listHealth(me.farmId, id),
    "batch: costs": () => batchCosts({ businessId: me.businessId, farmId: me.farmId }, id),
    finance: async () => financeAnalytics(await moneyScopeOf(onFarm), periodRange("6m", today), today),
    "inventory: analytics": () => inventoryAnalytics(me.farmId, periodRange("month", today), today),
    invoices: () => listInvoices(me.businessId, { today }),
    orders: () => listOrders(me.businessId),
    customers: () => listCustomers(me.businessId),
    expenses: () => listExpenses(me.businessId),
    suppliers: () => listSuppliers(me.businessId),
    batches: () => listBatches(me.farmId, today),
    "batch: logs": () => listLogs(me.farmId, id),
    inventory: () => listItems(me.farmId),
    people: () => listEmployees(me.businessId),
    payroll: () => listRuns(me.businessId),
    recurring: () => listRecurring(me.businessId),
    contracts: () => listContracts(me.businessId, { today }),
    assets: () => listAssets(me.businessId, today),
    team: () => listTeam(user),
    "audit log": () => listAudit(user, 200),
  };
  const timings: Record<string, number> = {};
  const results: Record<string, unknown> = {};
  for (const [page, load] of Object.entries(pages)) {
    const { ms, result } = await inBusiness(me.businessId, () => timed(load));
    timings[page] = Math.round(ms);
    results[page] = result;
  }
  return { timings, results };
}
