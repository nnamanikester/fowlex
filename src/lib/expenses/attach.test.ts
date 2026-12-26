import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { attachableExpenses, attachToExpense } from "./attach";
import { createExpense, deleteExpense, getExpense, rejectExpense, updateExpense } from "./service";
import { costSheets } from "@/lib/finance/batch-costs";
import { monthPnl } from "@/lib/finance/pnl";
import { wholeBusiness } from "@/lib/finance/scope";
import { createHealthEvent } from "@/lib/health/service";
import { createItem, listItems } from "@/lib/inventory/items";
import { stockLevels } from "@/lib/inventory/movements";
import { readSettings, updateSettings } from "@/lib/settings/service";
import { createFarm } from "@/lib/businesses/service";
import { ExpenseModel } from "@/models/expense";
import { PayoutModel } from "@/models/payout";
import { StockMovementModel } from "@/models/stock-movement";
import { actor } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { moneyFarm, TODAY } from "@/test/money";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
});
afterEach(() => vi.unstubAllEnvs());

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
 * The farm of moneyFarm, with drugs used and never bought. Amprolium: 2 sachets bought at ₦1,500 on
 * 10 Nov, 6 given to the batch on 20 Nov, so 4 were never bought (its usual price ₦1,500). Lasota:
 * never bought, 2 vials given on 21 Nov (no price at all). Vitamins: 1 bottle bought at ₦500 on 10
 * Nov, 3 given on 22 Nov, so 2 short. Then ₦10,000 of "drugs from the vet", paid in cash on 24 Nov.
 */
async function shortDrugs() {
  const farm = await moneyFarm();
  const { owner, drug, batch } = farm;
  const lasota = await createItem(owner, { name: "Lasota", category: "vaccine", unit: "vial" });
  const vitamins = await createItem(owner, { name: "Vitamins", category: "medication", unit: "bottle" });
  await createExpense(
    owner,
    {
      date: "2026-11-10",
      lines: [
        { itemId: drug.id, quantity: 2, unitCostKobo: 150_000 },
        { itemId: vitamins.id, quantity: 1, unitCostKobo: 50_000 },
      ],
      method: "cash",
    },
    {},
    TODAY,
  );
  // Drugs and vaccines are given through the batch's health record.
  const give = (itemId: string, quantity: number, date: string) =>
    createHealthEvent(
      owner,
      {
        batchId: batch.id,
        date,
        kind: itemId === lasota.id ? "vaccination" : "medication",
        product: "Given",
        itemId,
        quantity,
      },
      {},
      TODAY,
    );
  await give(drug.id, 6, "2026-11-20");
  await give(lasota.id, 2, "2026-11-21");
  await give(vitamins.id, 3, "2026-11-22");
  const { expense: vet } = await createExpense(
    owner,
    {
      date: "2026-11-24",
      category: "medication",
      description: "Drugs from the vet",
      amountKobo: 1_000_000,
      method: "cash",
    },
    {},
    TODAY,
  );
  return { ...farm, lasota, vitamins, vet };
}

const attach = (who: Parameters<typeof attachToExpense>[0], id: string, itemId: string, quantity: number) =>
  attachToExpense(who, id, { itemId, quantity });

describe("attaching stock used but never bought to an expense recorded first", () => {
  it("makes it a stock purchase at its whole amount, with no price asked, and puts the stock right", async () => {
    const { owner, drug, vet } = await shortDrugs();
    expect((await stockLevels(owner.farmId)).get(drug.id)).toMatchObject({ onHand: -4, shortSince: "2026-11-20" });

    const e = await attach(owner, vet.id, drug.id, 4);
    expect(e).toMatchObject({ amountKobo: 1_000_000, description: "Drugs from the vet", category: "medication" });
    expect(e.lines).toEqual([
      { itemId: drug.id, quantity: 4, unitCostKobo: 250_000, totalKobo: 1_000_000, bulk: true },
    ]);
    // Stock is right, and the purchase came in by the day it ran short.
    expect((await stockLevels(owner.farmId)).get(drug.id)).toMatchObject({ onHand: 0, shortSince: null });
    const moved = await StockMovementModel.findOne({ farmId: owner.farmId, "source.id": vet.id }).lean();
    expect(moved).toMatchObject({
      date: "2026-11-20",
      quantity: 4,
      unitCostKobo: 250_000,
      costKobo: 1_000_000,
      bulk: true,
    });
    // Its last price is now the share's.
    const items = await listItems(owner.farmId);
    expect(items.find((i) => i.id === drug.id)?.lastBought).toMatchObject({ unitCostKobo: 250_000 });
  });

  it("shares again by usual prices when more is attached, and equally once one has no price", async () => {
    const { owner, drug, vitamins, lasota, vet } = await shortDrugs();
    await attach(owner, vet.id, drug.id, 4);
    // Amprolium ₦1,500 × 4 = ₦6,000 to Vitamins ₦500 × 2 = ₦1,000: 6 to 1.
    let e = await attach(owner, vet.id, vitamins.id, 2);
    expect(e.lines.map((l) => l.totalKobo)).toEqual([857_143, 142_857]);
    expect(e.lines.map((l) => l.unitCostKobo)).toEqual([214_286, 71_429]);
    const cost = async (itemId: string) =>
      (await StockMovementModel.findOne({ farmId: owner.farmId, "source.id": vet.id, itemId }).lean())?.costKobo;
    expect(await cost(drug.id)).toBe(857_143);
    expect(await cost(vitamins.id)).toBe(142_857);

    // Lasota was never bought: everything is shared equally, thing by thing.
    e = await attach(owner, vet.id, lasota.id, 2);
    expect(e.lines.map((l) => l.totalKobo)).toEqual([333_334, 333_333, 333_333]);
    expect(e.amountKobo).toBe(1_000_000);
    expect(await cost(drug.id)).toBe(333_334);
    // The same item again adds to its line.
    e = await attach(owner, vet.id, lasota.id, 1);
    expect(e.lines).toHaveLength(3);
    expect(e.lines[2]).toMatchObject({ quantity: 3, bulk: true });
    expect(await StockMovementModel.countDocuments({ farmId: owner.farmId, "source.id": vet.id })).toBe(3);
    expect((await stockLevels(owner.farmId)).get(lasota.id)).toMatchObject({ onHand: 1 });
  });

  it("charges the shares to the batches that used the items, and counts nothing twice", async () => {
    const { owner, drug, batch, vet } = await shortDrugs();
    const scope = wholeBusiness(owner.businessId);
    const before = await monthPnl(scope, "2026-11", "accrual", TODAY);
    const sheetBefore = (await costSheets(scope, [batch.id])).get(batch.id)!;

    await attach(owner, vet.id, drug.id, 4);
    const after = await monthPnl(scope, "2026-11", "accrual", TODAY);
    const sheet = (await costSheets(scope, [batch.id])).get(batch.id)!;
    // The batch used 6 sachets: the 2 bought at ₦1,500 and the 4 that came in at ₦10,000 in all.
    // (Before, the 4 short were costed at the last price: 6 × ₦1,500.)
    expect(sheet.stockKobo - sheetBefore.stockKobo).toBe(300_000 + 1_000_000 - 900_000);
    // The expense no longer counts as a shared cost of its own: only through the stock it bought.
    expect(after.sharedKobo).toBe(before.sharedKobo - 1_000_000);
    // In all: what the drugs cost in money, once.
    expect(after.costKobo - before.costKobo).toBe(1_000_000 + 300_000 - 900_000 - 1_000_000);
  });

  it("shares only what priced lines and delivery leave, and refuses when nothing is left", async () => {
    const { owner, feed, drug, purchase } = await shortDrugs();
    const { expense: bought } = await createExpense(owner, purchase(), {}, TODAY);
    expect(await refusal(attach(owner, bought.id, drug.id, 4))).toMatchObject({
      status: 409,
      code: "nothing_left",
      message: expect.stringMatching(/^All of ₦360,000\.00 on EXP-2026-\d{4} is already on what it bought/),
    });
    // It isn't offered while nothing is left.
    expect((await attachableExpenses(owner, TODAY)).map((x) => x.id)).not.toContain(bought.id);
    // One with money beyond its priced lines (from before lines were checked) shares the rest.
    await ExpenseModel.updateOne({ _id: bought.id }, { $set: { amountKobo: 36_000_000 + 400_000, deliveryKobo: 0 } });
    const e = await attach(owner, bought.id, drug.id, 4);
    expect(e.lines).toEqual([
      { itemId: feed.id, quantity: 20, unitCostKobo: 1_800_000, totalKobo: null, bulk: false },
      { itemId: drug.id, quantity: 4, unitCostKobo: 100_000, totalKobo: 400_000, bulk: true },
    ]);
    // Still offered: more can share what's left; it bought feed and drugs, so it fits either.
    expect((await attachableExpenses(owner, TODAY)).find((x) => x.id === bought.id)?.boughtKinds.sort()).toEqual([
      "feed",
      "medication",
    ]);
  });

  it("offers the farm's own and shared expenses of the last 90 days that can take it, newest first", async () => {
    const { owner, vet, drug } = await shortDrugs();
    const old = await createExpense(
      owner,
      { date: "2026-08-01", category: "medication", description: "Old", amountKobo: 50_000, method: "cash" },
      {},
      TODAY,
    );
    const rent = await createExpense(
      owner,
      {
        date: "2026-11-25",
        category: "rent",
        description: "Rent",
        amountKobo: 70_000,
        method: "later",
        supplierId: null,
        payeeName: "Landlord",
      },
      {},
      TODAY,
    );
    const list = await attachableExpenses(owner, TODAY);
    const ids = list.map((x) => x.id);
    expect(ids).toContain(vet.id);
    expect(ids).toContain(rent.expense.id);
    expect(ids).not.toContain(old.expense.id);
    // The batch's chicks are Fowlex's own; the purchase on 10 Nov has nothing left.
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: rent.expense.id, payee: "Landlord", category: "Rent", leftKobo: 70_000 });
    expect(list[1]).toMatchObject({
      number: vet.number,
      category: "Drugs and vaccines",
      categoryKey: "medication",
      boughtKinds: [],
      amountKobo: 1_000_000,
      bulkCount: 0,
    });
    await attach(owner, vet.id, drug.id, 4);
    expect((await attachableExpenses(owner, TODAY))[1]).toMatchObject({ bulkCount: 1, leftKobo: 1_000_000 });
  });

  it("names a saved supplier as the one paid", async () => {
    const { owner, mill } = await shortDrugs();
    const { expense } = await createExpense(
      owner,
      {
        date: TODAY,
        category: "medication",
        description: "Bulk",
        amountKobo: 90_000,
        method: "later",
        supplierId: mill.id,
      },
      {},
      TODAY,
    );
    expect((await attachableExpenses(owner, TODAY)).find((x) => x.id === expense.id)?.payee).toBe("Feed mill");
  });

  it("follows the approval rules: waiting may take it, rejected may not, deleted isn't there", async () => {
    const { owner, manager, drug, lasota } = await shortDrugs();
    await updateSettings(owner, { ...(await readSettings(owner.businessId)), expenseApprovalLimitKobo: 100_000 });
    const asks = () =>
      createExpense(
        manager,
        { date: TODAY, category: "medication", description: "Vet", amountKobo: 500_000, method: "cash" },
        {},
        TODAY,
      );
    const { expense: waiting } = await asks();
    expect(waiting.approval).toBe("pending");
    expect((await attach(manager, waiting.id, drug.id, 4)).lines).toHaveLength(1);
    // Rejected: its stock comes off, and nothing more can be added.
    await rejectExpense(owner, waiting.id, "Not ours");
    expect((await stockLevels(owner.farmId)).get(drug.id)?.onHand).toBe(-4);
    expect(await refusal(attach(owner, waiting.id, lasota.id, 2))).toMatchObject({ status: 409, code: "rejected" });
    const { expense: gone } = await asks();
    await deleteExpense(owner, gone.id);
    expect(await refusal(attach(owner, gone.id, lasota.id, 2))).toMatchObject({ status: 404 });
  });

  it("refuses Fowlex's own, equipment, money sent through Paystack and another farm's", async () => {
    const { owner, drug, batch, vet } = await shortDrugs();
    const chicks = await ExpenseModel.findOne({
      businessId: owner.businessId,
      "source.id": new Types.ObjectId(batch.id),
    }).lean();
    expect(await refusal(attach(owner, String(chicks!._id), drug.id, 4))).toMatchObject({ code: "automatic" });

    await ExpenseModel.updateOne({ _id: vet.id }, { $set: { capital: true } });
    expect(await refusal(attach(owner, vet.id, drug.id, 4))).toMatchObject({ code: "equipment" });
    await ExpenseModel.updateOne({ _id: vet.id }, { $set: { capital: false, paymentStatus: "paying" } });
    expect(await refusal(attach(owner, vet.id, drug.id, 4))).toMatchObject({ code: "has_payout" });
    await ExpenseModel.updateOne({ _id: vet.id }, { $set: { paymentStatus: "paid" } });
    await PayoutModel.collection.insertOne({
      businessId: new Types.ObjectId(owner.businessId),
      expenseId: new Types.ObjectId(vet.id),
      status: "success",
    });
    expect(await refusal(attach(owner, vet.id, drug.id, 4))).toMatchObject({ code: "has_payout" });
    expect((await attachableExpenses(owner, TODAY)).map((x) => x.id)).not.toContain(vet.id);

    const south = await createFarm(owner.businessId, { name: "South" });
    const there = { ...owner, farmId: String(south._id) };
    const { expense: theirs } = await createExpense(
      there,
      { date: TODAY, category: "medication", description: "South's", amountKobo: 90_000, method: "cash" },
      {},
      TODAY,
    );
    expect(await refusal(attach(owner, theirs.id, drug.id, 4))).toMatchObject({ code: "other_farm" });
  });

  it("makes a shared expense this farm's when its stock comes in", async () => {
    const { owner, drug, vet } = await shortDrugs();
    await ExpenseModel.updateOne({ _id: vet.id }, { $set: { farmId: null, description: "" } });
    expect((await attachableExpenses(owner, TODAY)).map((x) => x.id)).toContain(vet.id);
    const e = await attach(owner, vet.id, drug.id, 4);
    expect(e).toMatchObject({ farmId: owner.farmId, description: "4 sachets Amprolium" });
  });

  it("checks what it's given, and keeps to the business", async () => {
    const { owner, drug, vet } = await shortDrugs();
    expect(await refusal(attachToExpense(owner, vet.id, { itemId: drug.id, quantity: 0 }))).toMatchObject({
      status: 400,
      field: "quantity",
    });
    expect(await refusal(attachToExpense(owner, vet.id, { itemId: "nope", quantity: 1 }))).toMatchObject({
      status: 400,
      field: "itemId",
    });
    expect(await refusal(attach(owner, "nope", drug.id, 1))).toMatchObject({ status: 404 });
    // Another business can't find it, nor its item.
    const stranger = actor({ email: "x@other.ng" });
    expect(await refusal(attach(stranger, vet.id, drug.id, 4))).toMatchObject({ status: 404 });
    expect(await getExpense(owner.businessId, vet.id)).toMatchObject({ lines: [] });
  });

  it("keeps a bulk line's share when the expense's notes change, and says stale when it moved", async () => {
    const { owner, drug, vet } = await shortDrugs();
    const e = await attach(owner, vet.id, drug.id, 4);
    const changed = await updateExpense(owner, vet.id, { notes: "From Dr Bello" }, e.version);
    expect(changed.lines[0]).toMatchObject({ bulk: true, totalKobo: 1_000_000 });
    vi.spyOn(StockMovementModel, "create").mockImplementationOnce(() => {
      throw Object.assign(new Error("moved"), { name: "VersionError" });
    });
    const { lasota } = { lasota: (await listItems(owner.farmId)).find((i) => i.name === "Lasota")! };
    expect(await refusal(attach(owner, vet.id, lasota.id, 2))).toMatchObject({ status: 409, code: "stale" });
    vi.spyOn(StockMovementModel, "create").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    await expect(attach(owner, vet.id, lasota.id, 2)).rejects.toThrow("disk full");
    // Neither saved: the expense is as it was.
    expect((await getExpense(owner.businessId, vet.id))?.lines).toHaveLength(1);
  });
});

describe("a purchase given as a total", () => {
  it("counts the line at its total and works out the price for one", async () => {
    const { owner, drug } = await moneyFarm();
    const { expense } = await createExpense(
      owner,
      { date: TODAY, lines: [{ itemId: drug.id, quantity: 3, totalKobo: 100_000 }], method: "cash" },
      {},
      TODAY,
    );
    expect(expense.amountKobo).toBe(100_000);
    expect(expense.lines[0]).toMatchObject({ unitCostKobo: 33_333, totalKobo: 100_000, bulk: false });
    expect((await stockLevels(owner.farmId)).get(drug.id)).toMatchObject({ onHand: 3, valueKobo: 100_000 });
    expect(
      await refusal(
        createExpense(
          owner,
          { date: TODAY, lines: [{ itemId: drug.id, quantity: 3, totalKobo: -5 }], method: "cash" },
          {},
          TODAY,
        ),
      ),
    ).toMatchObject({ status: 400, field: "lines.0" });
    // Nobody makes a bulk line by sending one.
    const { expense: plain } = await createExpense(
      owner,
      { date: TODAY, lines: [{ itemId: drug.id, quantity: 1, unitCostKobo: 500, bulk: true }], method: "cash" },
      {},
      TODAY,
    );
    expect(plain.lines[0].bulk).toBe(false);
  });
});
