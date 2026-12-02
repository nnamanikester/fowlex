import { describe, expect, it } from "vitest";

import { chickCostKobo, validateBatch } from "./rules";
import { createBatch, getBatch, updateBatch } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createHouse } from "@/lib/houses/service";
import { ExpenseModel } from "@/models/expense";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-02";
const layer = {
  type: "layer",
  placedOn: "2026-11-20",
  breed: "Isa Brown",
  delivered: 1000,
  deadOnArrival: 0,
  freeExtras: 0,
  pricePerChickKobo: 70_000,
  supplierName: "Zartech",
  ageAtPlacementDays: 0,
  targetSellAgeDays: 42,
  targetWeightGrams: 2200,
  pointOfLayAgeDays: 126,
  layWeeks: 52,
  notes: "",
};

async function farm() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const house = await createHouse(owner, { name: "Breeder house", capacity: 5000 });
  return { owner, houseId: house.id };
}

/** A breeder flock's cocks were bought with the hens: they're in the same chicks expense. */
describe("what the cocks cost", () => {
  it("adds 100 cocks at ₦1,500 to 1,000 hens at ₦700: one ₦850,000 expense", async () => {
    const { owner, houseId } = await farm();
    const { batch } = await createBatch(
      owner,
      { ...layer, houseId, breeder: true, cocks: 100, pricePerCockKobo: 150_000, chicksPaidBy: "cash" },
      { confirm: true },
      TODAY,
    );
    expect(batch).toMatchObject({ cocks: 100, pricePerCockKobo: 150_000, chickCostKobo: 85_000_000 });
    const expense = (await ExpenseModel.findOne({ farmId: owner.farmId, batchId: batch.id }).lean())!;
    expect(expense).toMatchObject({ amountKobo: 85_000_000, category: "chicks", paymentStatus: "paid" });
    expect(expense.description).toBe(`1,000 day-old chicks for ${batch.code}, and 100 cocks`);

    // A price put right later follows into the expense.
    const fixed = await updateBatch(
      owner,
      batch.id,
      { ...layer, houseId, breeder: true, cocks: 100, pricePerCockKobo: 200_000 },
      { version: batch.version, confirm: true },
      TODAY,
    );
    expect(fixed.chickCostKobo).toBe(90_000_000);
    expect((await ExpenseModel.findById(expense._id).lean())!.amountKobo).toBe(90_000_000);
  });

  it("costs nothing extra for free cocks, or for a flock that isn't a breeder", async () => {
    const { owner, houseId } = await farm();
    const { batch } = await createBatch(
      owner,
      { ...layer, houseId, breeder: true, cocks: 50 },
      { confirm: true },
      TODAY,
    );
    expect((await getBatch(owner.farmId, batch.id, TODAY))!).toMatchObject({
      pricePerCockKobo: 0,
      chickCostKobo: 70_000_000,
    });
    // Not a breeder: a cock price sent anyway is ignored.
    const plain = await createBatch(
      owner,
      { ...layer, houseId, placedOn: "2026-11-21", pricePerCockKobo: 150_000 },
      { confirm: true },
      TODAY,
    );
    expect(plain.batch).toMatchObject({ cocks: 0, pricePerCockKobo: 0, chickCostKobo: 70_000_000 });
  });

  it("wants a whole, sensible price per cock", () => {
    const check = (price: unknown) =>
      validateBatch({ ...layer, houseId: "h", breeder: true, cocks: 10, pricePerCockKobo: price }, TODAY)
        .pricePerCockKobo;
    expect(check(150_000)).toBeUndefined();
    expect(check(0)).toBeUndefined();
    expect(check(-1)).toBe("Enter the price per cock (0 if they were free).");
    expect(check(1.5)).toBe("Enter the price per cock (0 if they were free).");
    expect(check(10_000_001)).toBe("That's more than any cock costs. Check the amount.");
  });

  it("counts cocks still being typed in as nothing yet", () => {
    const b = { delivered: 10, freeExtras: 0, bookedChicks: null, pricePerChickKobo: 100 };
    expect(chickCostKobo({ ...b, cocks: Number.NaN, pricePerCockKobo: 500 })).toBe(1000);
    expect(chickCostKobo({ ...b, cocks: 2, pricePerCockKobo: Number.NaN })).toBe(1000);
    expect(chickCostKobo({ ...b, cocks: 2, pricePerCockKobo: 500 })).toBe(2000);
  });
});
