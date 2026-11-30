import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { costPerChick, hatchRates, validateHatch } from "./rules";
import { createIncubator } from "./service";
import { createSetting, deleteSetting, hatchCostSoFar, recordCandling, recordHatch } from "./settings";
import type { CurrentUser } from "@/lib/auth/current-user";
import { batchCosts } from "@/lib/batches/costs";
import { createBatch, getBatch } from "@/lib/batches/service";
import { createExpense } from "@/lib/expenses/service";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { getInvoice } from "@/lib/invoices/service";
import { chicksInStock } from "@/lib/inventory/movements";
import { createLog } from "@/lib/logs/service";
import { orderGoods, validateOrder } from "@/lib/sales/rules";
import { createOrder, deleteOrder, deliverOrder } from "@/lib/sales/service";
import { ExpenseModel } from "@/models/expense";
import { SalesOrderModel } from "@/models/sales-order";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const SET = "2026-11-10";
const HATCH = "2026-12-01";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string; message: string }) => ({
      status: e.status,
      code: e.code,
      field: e.field,
      message: e.message,
    }),
  );

/**
 * 600 eggs set on 10 November and candled with 48 clears (552 fertile). The farm sells eggs at
 * ₦3,000 a tray, so they're worth ₦60,000; ₦80,000 of diesel ran the hatchery in November.
 */
async function farm() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const house = await createHouse(owner, { name: "Breeders", capacity: 5000 });
  const brooder = await createHouse(owner, { name: "Brooder", capacity: 5000 });
  const { batch: flock } = await createBatch(
    owner,
    {
      type: "layer",
      houseId: house.id,
      placedOn: "2026-04-01",
      breed: "Isa Brown",
      delivered: 1000,
      pricePerChickKobo: 70_000,
      pointOfLayAgeDays: 126,
      layWeeks: 52,
      breeder: true,
      cocks: 100,
    },
    { confirm: true },
    SET,
  );
  await createLog(
    owner,
    { batchId: flock.id, date: "2026-11-09", feedKg: 110, eggs: { collected: 900, cracked: 0 } },
    {},
    SET,
  );
  await SalesOrderModel.collection.insertOne({
    farmId: new Types.ObjectId(owner.farmId),
    customerId: oid(),
    number: "SO-1",
    deliveryDate: "2026-11-01",
    deliveredOn: "2026-11-01",
    status: "delivered",
    lines: [],
    eggLines: [{ trays: 10, priceKobo: 300_000 }],
    deliveryKobo: 0,
    totalKobo: 3_000_000,
    deletedAt: null,
  });
  await createExpense(
    owner,
    {
      date: "2026-11-15",
      category: "fuel",
      description: "Diesel for the incubators",
      amountKobo: 8_000_000,
      hatchery: true,
      payeeName: "",
      method: "cash",
    },
    {},
    HATCH,
  );
  const incubator = await createIncubator(owner, { name: "Incubator 1", capacity: 1000 });
  const setting = await createSetting(
    owner,
    { flockId: flock.id, incubatorId: incubator.id, collectedOn: "2026-11-09", eggs: 600 },
    SET,
  );
  const candled = await recordCandling(
    owner,
    setting.id,
    { on: "2026-11-17", clear: 48, earlyDead: 0, clearsTo: "discarded" },
    setting.version,
    "2026-11-17",
  );
  return { owner, flock, house, brooder, setting: candled };
}

describe("hatch rules", () => {
  it("works out hatch of set and of fertile, and what each chick cost", () => {
    expect(hatchRates(600, 552, 497)).toEqual({ ofSet: 82.8, ofFertile: 90 });
    expect(hatchRates(600, null, 497)).toEqual({ ofSet: 82.8, ofFertile: null });
    expect(hatchRates(0, 0, 0)).toEqual({ ofSet: null, ofFertile: null });
    expect(costPerChick(6_000_000, 8_000_000, 497)).toBe(28_169);
    expect(costPerChick(6_000_000, 0, 0)).toBeNull();
  });

  it("keeps hatch day from day 19, and never more chicks than eggs", () => {
    const s = { setOn: SET, eggsIn: 552 };
    const ok = { on: HATCH, hatched: 497, culls: 5, deadInShell: 55 };
    expect(validateHatch(ok, s, HATCH)).toEqual({});
    const v = (over: Record<string, unknown>) => validateHatch({ ...ok, ...over }, s, HATCH);
    expect(v({ on: "" }).on).toBe("Choose hatch day.");
    expect(v({ on: "2026-12-02" }).on).toBe("Use today or an earlier day, not the future.");
    expect(v({ on: "2026-11-28" }).on).toBe("Chicks hatch from day 19, usually day 21.");
    expect(v({ hatched: -1 }).hatched).toBe("Enter the chicks hatched, 0 if none.");
    expect(v({ hatched: 553 }).hatched).toBe("Only 552 eggs were still in.");
    expect(v({ culls: 1.5 }).culls).toBe("Enter the chicks culled, 0 if none.");
    expect(v({ culls: 498 }).culls).toBe("There can't be more culls than chicks hatched.");
    expect(v({ deadInShell: -3 }).deadInShell).toBe("Enter the dead in shell, 0 if none.");
    expect(v({ deadInShell: 56 }).deadInShell).toBe(
      "Chicks and dead in shell add up to more than the 552 eggs still in.",
    );
  });
});

describe("hatch day", () => {
  it("hatches 497 of 600 (552 fertile): 82.8% of set, 90% of fertile, placed as a batch of 497 at cost", async () => {
    const { owner, brooder, setting } = await farm();
    // So far: the eggs' ₦60,000 and all of November's ₦80,000 (the only eggs in).
    expect(await hatchCostSoFar(owner.farmId, setting.id, HATCH)).toEqual({
      eggValueKobo: 6_000_000,
      hatcheryKobo: 8_000_000,
    });
    const hatched = await recordHatch(
      owner,
      setting.id,
      {
        on: HATCH,
        hatched: 497,
        culls: 0,
        deadInShell: 55,
        to: "batch",
        batch: { type: "broiler", houseId: brooder.id, breed: "Isa Brown cross" },
      },
      setting.version,
      {},
      HATCH,
    );
    expect(hatched).toMatchObject({
      status: "hatched",
      hatch: {
        on: HATCH,
        hatched: 497,
        good: 497,
        ofSet: 82.8,
        ofFertile: 90,
        hatcheryKobo: 8_000_000,
        costPerChickKobo: 28_169,
        to: "batch",
      },
    });
    const batch = (await getBatch(owner.farmId, hatched.hatch!.batchId!, HATCH))!;
    expect(hatched.hatch!.batchCode).toBe(batch.code);
    expect(batch).toMatchObject({
      type: "broiler",
      placedOn: HATCH,
      delivered: 497,
      placed: 497,
      breed: "Isa Brown cross",
      pricePerChickKobo: 28_169,
      supplierName: "Own hatchery",
      hatchedFrom: setting.id,
    });
    // No chicks expense: the chicks' cost came with them through stock.
    expect(await ExpenseModel.countDocuments({ batchId: batch.id })).toBe(0);
    const costs = await batchCosts(owner.farmId, batch.id, HATCH);
    expect(costs.byKind.chicks).toBe(497 * 28_169);
    expect(await chicksInStock(owner.farmId)).toBe(0);

    // Hatched: it can't hatch again, or be taken back.
    expect(await refusal(recordHatch(owner, setting.id, { hatched: 1 }, hatched.version, {}, HATCH))).toMatchObject({
      status: 409,
      code: "hatched",
    });
    expect(await refusal(deleteSetting(owner, setting.id))).toMatchObject({ status: 409, code: "hatched" });
  });

  it("puts good chicks into stock as day-old chicks to sell; culls aren't counted", async () => {
    const { owner, setting } = await farm();
    const hatched = await recordHatch(
      owner,
      setting.id,
      { on: HATCH, hatched: 497, culls: 7, deadInShell: 55, to: "stock" },
      setting.version,
      {},
      HATCH,
    );
    expect(hatched.hatch).toMatchObject({ good: 490, costPerChickKobo: 28_571, to: "stock", batchId: null });
    expect(await chicksInStock(owner.farmId)).toBe(490);

    // Sold per chick on an order: delivered, they leave the stock; the invoice says what they were.
    const customer = await createCustomer(owner, { name: "Agro shop", type: "other" });
    const order = await createOrder(owner, {
      customerId: customer.id,
      deliveryDate: HATCH,
      lines: [],
      chickLines: [{ chicks: 100, priceKobo: 50_000 }],
      deliveryKobo: 0,
    });
    expect(order).toMatchObject({ totalKobo: 5_000_000, chickLines: [{ chicks: 100, priceKobo: 50_000 }] });
    expect(orderGoods(order)).toBe("100 day-old chicks");
    expect(await chicksInStock(owner.farmId)).toBe(490);
    const delivered = await deliverOrder(owner, order.id, {}, order.version, HATCH);
    expect(await chicksInStock(owner.farmId)).toBe(390);
    const invoice = (await getInvoice(owner.farmId, delivered.invoiceId!, HATCH))!;
    expect(invoice.lines.map((l) => l.description)).toEqual([
      expect.stringContaining("100 day-old chicks at ₦500.00 a chick"),
    ]);
    // Fewer in stock than an order wants: it can't be delivered.
    const big = await createOrder(owner, {
      customerId: customer.id,
      deliveryDate: HATCH,
      lines: [],
      chickLines: [{ chicks: 391, priceKobo: 50_000 }],
      deliveryKobo: 0,
    });
    expect(await refusal(deliverOrder(owner, big.id, {}, big.version, HATCH))).toMatchObject({
      status: 409,
      code: "not_enough_chicks",
      message: "Only 390 day-old chicks are in stock; this order takes 391.",
    });
    expect(validateOrder({ ...big, chickLines: [{ chicks: 0, priceKobo: 0 }] })).toMatchObject({
      "chickLines.0.chicks": "Enter how many chicks, as a whole number.",
      "chickLines.0.priceKobo": "Enter the price a chick.",
    });
    // Deleted, the delivered order's chicks come back.
    await deleteOrder(owner, delivered.id);
    expect(await chicksInStock(owner.farmId)).toBe(490);
  });

  it("asks before placing in a house in use, and records nothing until it's placed", async () => {
    const { owner, house, setting } = await farm();
    const asked = await refusal(
      recordHatch(
        owner,
        setting.id,
        { on: HATCH, hatched: 497, culls: 0, deadInShell: 0, to: "batch", batch: { houseId: house.id } },
        setting.version,
        {},
        HATCH,
      ),
    );
    expect(asked).toMatchObject({ status: 409, code: "needs_confirmation" });
    expect(await chicksInStock(owner.farmId)).toBe(0);
    expect(
      await refusal(
        recordHatch(
          owner,
          setting.id,
          { on: HATCH, hatched: 0, culls: 0, deadInShell: 0, to: "batch" },
          setting.version,
          {},
          HATCH,
        ),
      ),
    ).toMatchObject({ status: 400, message: "There are no good chicks to place." });
    expect(
      await refusal(recordHatch(owner, setting.id, { on: "2026-11-25", hatched: 1 }, setting.version, {}, HATCH)),
    ).toMatchObject({ status: 400, field: "on" });
    // Placed anyway: the flock's breed when none is given.
    const placed = await recordHatch(
      owner,
      setting.id,
      { on: HATCH, hatched: 100, culls: 0, deadInShell: 0, to: "batch", batch: { houseId: house.id, type: "layer" } },
      setting.version,
      { confirm: true },
      HATCH,
    );
    expect((await getBatch(owner.farmId, placed.hatch!.batchId!, HATCH))!).toMatchObject({
      type: "layer",
      breed: "Isa Brown",
      delivered: 100,
    });
    expect(await hatchCostSoFar(owner.farmId, String(oid()), HATCH)).toBeNull();
  });
});
