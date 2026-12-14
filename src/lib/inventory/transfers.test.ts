import { describe, expect, it } from "vitest";

import { inventoryAnalytics } from "./analytics";
import { createItem, listItems } from "./items";
import { deleteMovement, listMovements, recordMovement } from "./movements";
import { moveStock } from "./transfers";
import { periodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createFarm } from "@/lib/businesses/service";
import { ExpenseModel } from "@/models/expense";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-10";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string; message: string }) => ({
      status: e.status,
      field: e.field,
      message: e.message,
    }),
  );

/** One business, two farms: 30 bags of starter feed on the north site (20 at ₦18,000, 10 at ₦19,500). */
async function twoFarms() {
  const north = actor({ email: "a@f.com" });
  await seatActors();
  const southFarm = await createFarm(north.businessId, { name: "South site" });
  const south: CurrentUser = { ...north, farmId: String(southFarm._id) };
  const feed = await createItem(north, { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25 });
  for (const [quantity, unitCostKobo, date] of [
    [20, 1_800_000, "2026-12-01"],
    [10, 1_950_000, "2026-12-02"],
  ] as const)
    await recordMovement(
      north,
      { itemId: feed.id, type: "opening", paidBy: "cash", quantity, unitCostKobo, date },
      TODAY,
    );
  return { north, south, feed };
}

const itemOn = async (farmId: string, name: string) => (await listItems(farmId)).find((i) => i.name === name);

describe("moving stock between farms", () => {
  it("moves 10 bags from one farm to the other at the same value (the plan's check)", async () => {
    const { north, south, feed } = await twoFarms();
    const spent = await ExpenseModel.countDocuments({ businessId: north.businessId });

    const moved = await moveStock(
      north,
      { itemId: feed.id, quantity: 10, toFarmId: south.farmId, date: "2026-12-05", notes: "For the new house" },
      TODAY,
    );
    expect(moved).toMatchObject({ quantity: 10, unitCostKobo: 1_850_000, valueKobo: 18_500_000 });
    expect(moved.toFarm).toEqual({ id: south.farmId, name: "South site" });

    const there = (await itemOn(north.farmId, "Starter feed"))!;
    const here = (await itemOn(south.farmId, "Starter feed"))!;
    expect(there).toMatchObject({ onHand: 20, valueKobo: 37_000_000 });
    // Made on the other farm like the first: same kind, unit and bag size.
    expect(here).toMatchObject({ id: moved.toItemId, onHand: 10, valueKobo: 18_500_000, category: "feed", unitKg: 25 });
    expect(there.valueKobo + here.valueKobo).toBe(55_500_000);

    // Each farm's history says where it went, or came from.
    const [out] = await listMovements(north.farmId, feed.id);
    expect(out).toMatchObject({ type: "transfer", quantity: -10, valueKobo: -18_500_000, notes: "For the new house" });
    expect(out.transfer).toEqual({ farmId: south.farmId, farm: "South site" });
    const [into] = await listMovements(south.farmId, moved.toItemId);
    expect(into).toMatchObject({ type: "transfer", quantity: 10, valueKobo: 18_500_000 });
    expect(into.transfer).toEqual({ farmId: north.farmId, farm: "Fowlex Farms" });

    // Not spending, and not feed used.
    expect(await ExpenseModel.countDocuments({ businessId: north.businessId })).toBe(spent);
    for (const farmId of [north.farmId, south.farmId])
      expect((await inventoryAnalytics(farmId, periodRange("month", TODAY), TODAY)).dailyKg).toBe(0);
  });

  it("adds to the other farm's item of the same name, and is recorded once when sent twice", async () => {
    const { north, south, feed } = await twoFarms();
    const theirs = await createItem(south, { name: "starter FEED", category: "feed", unit: "bag", unitKg: 25 });
    const send = () =>
      moveStock(north, { itemId: feed.id, quantity: 4, toFarmId: south.farmId, requestId: "move-0001" }, TODAY);
    const first = await send();
    expect(first.toItemId).toBe(theirs.id);
    expect((await send()).id).toBe(first.id);
    expect(await StockMovementModel.countDocuments({ "transfer.id": first.id })).toBe(2);
    expect((await itemOn(south.farmId, "starter FEED"))!.onHand).toBe(4);
    expect(await InventoryItemModel.countDocuments({ farmId: south.farmId })).toBe(1);
  });

  it("refuses more than is in store, the same farm, another business's farm, and roles that don't keep stock", async () => {
    const { north, south, feed } = await twoFarms();
    const move = (input: Record<string, unknown>, who = north) =>
      refusal(moveStock(who, { itemId: feed.id, quantity: 5, toFarmId: south.farmId, ...input }, TODAY));

    expect(await move({ quantity: 31 })).toMatchObject({
      status: 400,
      field: "quantity",
      message: "Only 30 bags in store to move.",
    });
    // Only 20 were there on the first.
    expect(await move({ quantity: 25, date: "2026-12-01" })).toMatchObject({ field: "quantity" });
    expect(await move({ toFarmId: north.farmId })).toMatchObject({ status: 400, field: "toFarmId" });
    const stranger = actor();
    await seatActors();
    expect(await move({ toFarmId: stranger.farmId })).toMatchObject({ status: 400, field: "toFarmId" });
    expect(await move({}, { ...north, role: "staff" })).toMatchObject({ status: 403 });
    expect(await move({ quantity: 0 })).toMatchObject({ field: "quantity" });
    expect(await move({ date: "2026-12-11" })).toMatchObject({ field: "date" });
    expect(await move({ itemId: "nope" })).toMatchObject({ field: "itemId" });
    // An item kept in another unit on the other farm can't take bags.
    await createItem(south, { name: "Starter feed", category: "feed", unit: "kg" });
    expect(await move({})).toMatchObject({
      field: "itemId",
      message: "South site counts Starter feed in kg. Make the two items match first.",
    });

    // Nothing moved, and nothing to move from an empty item.
    expect(await StockMovementModel.countDocuments({ businessId: north.businessId, type: "transfer" })).toBe(0);
    const empty = await createItem(north, { name: "Litter", category: "litter", unit: "bag" });
    expect(await move({ itemId: empty.id })).toMatchObject({ message: "There's no Litter in store to move." });
  });

  it("can't leave stock short later: what's used after the day still counts", async () => {
    const { north, south, feed } = await twoFarms();
    await recordMovement(north, { itemId: feed.id, type: "usage", quantity: 25, date: "2026-12-08" }, TODAY);
    expect(
      await refusal(
        moveStock(north, { itemId: feed.id, quantity: 10, toFarmId: south.farmId, date: "2026-12-05" }, TODAY),
      ),
    ).toMatchObject({ message: "Only 5 bags in store to move." });
  });

  it("undoes both movements when either is deleted", async () => {
    const { north, south, feed } = await twoFarms();
    const archived = await createItem(south, { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25 });
    await InventoryItemModel.updateOne({ _id: archived.id }, { archived: true });
    const first = await moveStock(north, { itemId: feed.id, quantity: 10, toFarmId: south.farmId }, TODAY);
    // Stock arriving brings an archived item back.
    expect((await itemOn(south.farmId, "Starter feed"))!.archived).toBe(false);
    await deleteMovement(north, first.outId);
    expect((await itemOn(north.farmId, "Starter feed"))!.onHand).toBe(30);
    expect((await itemOn(south.farmId, "Starter feed"))!.onHand).toBe(0);

    // From the other end too.
    const second = await moveStock(north, { itemId: feed.id, quantity: 3, toFarmId: south.farmId }, TODAY);
    await deleteMovement(south, second.inId);
    expect((await itemOn(north.farmId, "Starter feed"))!.onHand).toBe(30);
    expect(await StockMovementModel.countDocuments({ businessId: north.businessId, type: "transfer" })).toBe(0);
  });
});
