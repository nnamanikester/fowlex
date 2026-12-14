import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { findGaps, fixGap, markChecked } from "./service";
import { createBatch, getBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { stockLevels } from "@/lib/inventory/movements";
import { AssetModel } from "@/models/asset";
import { BalanceEntryModel } from "@/models/balance-entry";
import { DailyLogModel } from "@/models/daily-log";
import { ExpenseModel } from "@/models/expense";
import { StockMovementModel } from "@/models/stock-movement";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
});
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-12-02";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; field?: string }) => ({ status: e.status, field: e.field }),
  );

/** A farm recorded the old way: things that cost money, with no expense behind them. */
async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const base = { farmId: owner.farmId, createdBy: owner.id };
  const feed = await createItem(owner, { name: "Grower mash", category: "feed", unit: "bag", unitKg: 25 });
  const drug = await createItem(owner, { name: "Amprolium", category: "medication", unit: "litre" });
  const opening = await StockMovementModel.create({
    ...base,
    itemId: feed.id,
    type: "opening",
    date: "2026-10-01",
    quantity: 10,
    unitCostKobo: 1_800_000,
  });
  const gain = await StockMovementModel.create({
    ...base,
    itemId: feed.id,
    type: "adjustment",
    date: "2026-11-01",
    quantity: 3,
    notes: "Counted 13 bags",
  });
  await StockMovementModel.create({ ...base, itemId: drug.id, type: "usage", date: "2026-11-05", quantity: -4 });
  const generator = await AssetModel.create({
    ...base,
    name: "Generator",
    kind: "generator",
    costKobo: 60_000_000,
    purchasedOn: "2026-01-10",
    usefulLifeMonths: 24,
  });
  const house = await createHouse(owner, { name: "House 1", capacity: 9000 });
  const broilers = (
    await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-11-01",
        breed: "Ross 308",
        delivered: 500,
        pricePerChickKobo: 80_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      { confirm: true },
      TODAY,
    )
  ).batch;
  // Placed before chicks became an expense by themselves.
  await ExpenseModel.deleteMany({ farmId: owner.farmId, "source.kind": "batch" });
  const breeders = (
    await createBatch(
      owner,
      {
        type: "layer",
        houseId: house.id,
        placedOn: "2026-11-02",
        breed: "Isa Brown",
        delivered: 1000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
        breeder: true,
        cocks: 100,
        chicksPaidBy: "cash",
      },
      { confirm: true },
      TODAY,
    )
  ).batch;
  await DailyLogModel.create({ ...base, batchId: broilers.id, date: "2026-11-20", feedKg: 40 });
  await DailyLogModel.create({ ...base, batchId: broilers.id, date: "2026-11-21", feedKg: 42.5 });
  const entry = (over: Record<string, unknown>) =>
    BalanceEntryModel.create({
      farmId: owner.farmId,
      mode: "simulated",
      key: `ledger:${new Types.ObjectId()}`,
      direction: "debit",
      channel: "paystack",
      amountKobo: 2_500_000,
      occurredAt: new Date("2026-11-15T10:00:00Z"),
      description: "Transfer to Musa",
      ...over,
    });
  const sent = await entry({
    category: "transfer",
    counterparty: { name: "Musa Vet", bankName: "", accountNumber: "" },
  });
  // A refund and Fowlex's own transfers aren't spending to find.
  await entry({ category: "refund" });
  await entry({ category: "transfer", channel: "fowlex" });
  await ExpenseModel.create({
    ...base,
    number: "EXP-2026-9001",
    date: "2026-11-30",
    category: "transport",
    description: "Big truck",
    amountKobo: 9_000_000,
    method: "cash",
    paymentStatus: "paid",
    approval: "pending",
  });
  return { owner, feed, drug, opening, gain, generator, broilers, breeders, sent };
}

describe("the money check", () => {
  it("finds everything that cost money with no expense, and nothing else", async () => {
    const { owner, feed, drug, opening, gain, generator, broilers, breeders, sent } = await farm();
    const gaps = await findGaps(owner.farmId);
    expect(gaps.map((g) => g.key).sort()).toEqual(
      [
        `opening:${opening._id}`,
        `gain:${gain._id}`,
        `short:${drug.id}:4`,
        `equipment:${generator._id}`,
        `chicks:${broilers.id}`,
        `cocks:${breeders.id}`,
        `paystack:${sent._id}`,
        `feed:${broilers.id}:82.5`,
        "waiting",
      ].sort(),
    );
    expect(gaps.find((g) => g.kind === "opening")).toMatchObject({
      title: "10 bags of Grower mash",
      amountKobo: 18_000_000,
      quantity: 10,
      unitCostKobo: 1_800_000,
      href: `/inventory/${feed.id}`,
    });
    expect(gaps.find((g) => g.kind === "chicks")).toMatchObject({ amountKobo: 40_000_000 });
    expect(gaps.find((g) => g.kind === "feed")!.detail).toBe("In 2 daily logs, not from the store");
    expect(gaps.find((g) => g.kind === "waiting")).toMatchObject({ amountKobo: 9_000_000 });
  });

  it("puts each right with the expense it was missing, keeping the stock as it was", async () => {
    const { owner, feed, drug, opening, gain, generator, broilers, breeders, sent } = await farm();
    const fix = (key: string, input: Record<string, unknown> = {}) => fixGap(owner, key, input, TODAY);
    const before = (await stockLevels(owner.farmId)).get(feed.id)!.onHand;

    await fix(`opening:${opening._id}`, { paidBy: "cash" });
    expect(await refusal(fix(`gain:${gain._id}`, { paidBy: "cash" }))).toEqual({ status: 400, field: "unitCostKobo" });
    await fix(`gain:${gain._id}`, { paidBy: "later", unitCostKobo: 1_900_000 });
    // Same stock, now bought: ₦180,000 and ₦57,000 in spending.
    expect((await stockLevels(owner.farmId)).get(feed.id)!.onHand).toBe(before);
    const bought = await ExpenseModel.find({ farmId: owner.farmId, "lines.0.itemId": new Types.ObjectId(feed.id) })
      .sort({ date: 1 })
      .lean();
    expect(bought.map((e) => [e.date, e.amountKobo, e.paymentStatus])).toEqual([
      ["2026-10-01", 18_000_000, "paid"],
      ["2026-11-01", 5_700_000, "unpaid"],
    ]);

    await fix(`short:${drug.id}:4`, { paidBy: "pos", unitCostKobo: 450_000, date: "2026-11-04" });
    expect((await stockLevels(owner.farmId)).get(drug.id)!.onHand).toBe(0);

    await fix(`equipment:${generator._id}`, { paidBy: "transfer" });
    const asset = (await AssetModel.findOne({ _id: generator._id, farmId: owner.farmId }).lean())!;
    expect((await ExpenseModel.findOne({ _id: asset.expenseId, farmId: owner.farmId }).lean())!).toMatchObject({
      amountKobo: 60_000_000,
      category: "equipment",
      capital: true,
      date: "2026-01-10",
    });

    await fix(`chicks:${broilers.id}`, { paidBy: "cash" });
    expect(
      await ExpenseModel.countDocuments({
        farmId: owner.farmId,
        "source.kind": "batch",
        "source.id": new Types.ObjectId(broilers.id),
      }),
    ).toBe(1);

    expect(await refusal(fix(`cocks:${breeders.id}`, { paidBy: "cash" }))).toEqual({
      status: 400,
      field: "pricePerCockKobo",
    });
    await fix(`cocks:${breeders.id}`, { paidBy: "cash", pricePerCockKobo: 150_000 });
    expect((await getBatch(owner.farmId, breeders.id, TODAY))!.chickCostKobo).toBe(85_000_000);

    expect(await refusal(fix(`paystack:${sent._id}`, { category: "vet" }))).toMatchObject({ field: "category" });
    expect(await refusal(fix(`paystack:${sent._id}`, { category: "transport" }))).toEqual({
      status: 400,
      field: "description",
    });
    await fix(`paystack:${sent._id}`, { category: "transport", description: "Truck to market" });
    expect(
      (await ExpenseModel.findOne({ farmId: owner.farmId, "source.kind": "paystack-charge" }).lean())!,
    ).toMatchObject({
      amountKobo: 2_500_000,
      date: "2026-11-15",
      payeeName: "Musa Vet",
      paymentStatus: "paid",
    });

    // Feed given from elsewhere: fine as it is. Approvals are put right where they wait.
    const feedKey = (await findGaps(owner.farmId)).find((g) => g.kind === "feed")!.key;
    await markChecked(owner, feedKey, "Given by the integrator");
    await markChecked(owner, feedKey, "Twice is fine");
    expect(await refusal(markChecked(owner, "waiting", ""))).toMatchObject({ status: 400 });
    expect((await findGaps(owner.farmId)).map((g) => g.kind)).toEqual(["waiting"]);

    // Put right once: asked again, it says so.
    expect(await refusal(fix(`opening:${opening._id}`, { paidBy: "cash" }))).toMatchObject({ status: 404 });
    expect(await refusal(fix(`equipment:${generator._id}`, { paidBy: "cash" }))).toMatchObject({ status: 404 });
    expect(await refusal(fix(`short:${drug.id}:4`, { paidBy: "cash", unitCostKobo: 1 }))).toMatchObject({
      status: 404,
    });
    expect(await refusal(fix(`paystack:${sent._id}`, { category: "transport", description: "x" }))).toMatchObject({
      status: 404,
    });
    expect(await refusal(fix("opening:nope"))).toMatchObject({ status: 404 });
    expect(await refusal(fix(`mystery:${new Types.ObjectId()}`))).toMatchObject({ status: 404 });
  });

  it("asks how it was paid, and a gap that changes comes back", async () => {
    const { owner, opening, broilers } = await farm();
    expect(await refusal(fixGap(owner, `opening:${opening._id}`, {}, TODAY))).toEqual({ status: 400, field: "paidBy" });
    await markChecked(owner, `feed:${broilers.id}:82.5`, "");
    await DailyLogModel.create({ farmId: owner.farmId, batchId: broilers.id, date: "2026-11-22", feedKg: 10 });
    expect((await findGaps(owner.farmId)).find((g) => g.kind === "feed")!.key).toBe(`feed:${broilers.id}:92.5`);
  });

  it("asks what one cost when the record doesn't say, and fixes only what it names", async () => {
    const { owner, feed, drug, gain, broilers, breeders } = await farm();
    const base = { farmId: owner.farmId, createdBy: owner.id, itemId: feed.id, date: "2026-09-01" };
    // Opening stock recorded with no cost: the check can't price it, so it asks.
    const free = await StockMovementModel.create({ ...base, type: "opening", quantity: 2, unitCostKobo: 0 });
    const gap = (await findGaps(owner.farmId)).find((g) => g.key === `opening:${free._id}`)!;
    expect(gap).toMatchObject({ amountKobo: 0, unitCostKobo: null, detail: "Opening stock, on 1 Sept 2026" });
    expect(await refusal(fixGap(owner, gap.key, { paidBy: "cash" }, TODAY))).toEqual({
      status: 400,
      field: "unitCostKobo",
    });
    await fixGap(owner, gap.key, { paidBy: "cash", unitCostKobo: 1_700_000 }, TODAY);

    // A key that names the wrong kind of record, or another farm's, is nothing to fix.
    expect(await refusal(fixGap(owner, `opening:${gain._id}`, { paidBy: "cash" }, TODAY))).toMatchObject({
      status: 404,
    });
    expect(await refusal(fixGap(owner, `gain:${free._id}`, { paidBy: "cash" }, TODAY))).toMatchObject({ status: 404 });
    expect(await refusal(fixGap(owner, `short:${drug.id}:4`, { paidBy: "cash", unitCostKobo: 0 }, TODAY))).toEqual({
      status: 400,
      field: "unitCostKobo",
    });
    // Cocks are a breeder flock's: a broiler batch has none to price.
    expect(
      await refusal(fixGap(owner, `cocks:${broilers.id}`, { paidBy: "cash", pricePerCockKobo: 100 }, TODAY)),
    ).toMatchObject({ status: 409 });
    // A short of stock bought on an unknown day is put on today.
    await fixGap(owner, `short:${drug.id}:4`, { paidBy: "cash", unitCostKobo: 450_000 }, TODAY);
    expect((await ExpenseModel.findOne({ farmId: owner.farmId, notes: /Bought and used before/ }).lean())!.date).toBe(
      TODAY,
    );
    // Breeder chicks already in spending: the cocks' price grows that expense.
    await fixGap(owner, `cocks:${breeders.id}`, { paidBy: "later", pricePerCockKobo: 100_000 }, TODAY);
    expect(
      await ExpenseModel.countDocuments({
        farmId: owner.farmId,
        "source.kind": "batch",
        "source.id": new Types.ObjectId(breeders.id),
      }),
    ).toBe(1);
  });
});
