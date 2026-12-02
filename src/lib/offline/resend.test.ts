import { describe, expect, it } from "vitest";

import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch, getBatch } from "@/lib/batches/service";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { recordMovement, stockLevels } from "@/lib/inventory/movements";
import { quickSale } from "@/lib/sales/quick";
import { createOrder, listOrders, requestIdOf } from "@/lib/sales/service";
import { SalesOrderModel } from "@/models/sales-order";
import { StockMovementModel } from "@/models/stock-movement";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-27";

async function farm() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-15",
      breed: "Ross 308",
      delivered: 100,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  return { owner, batch };
}

/**
 * A phone that saved something offline sends it when the signal is back, and may send it again (the
 * answer was lost, or two tabs flushed at once): each is recorded once.
 */
describe("sent twice, recorded once", () => {
  it("takes only ids of 8 to 64 letters, digits, - and _", () => {
    expect(requestIdOf("abcd-1234_x")).toBe("abcd-1234_x");
    expect(requestIdOf("short")).toBeNull();
    expect(requestIdOf("has space in it")).toBeNull();
    expect(requestIdOf("x".repeat(65))).toBeNull();
    expect(requestIdOf(42)).toBeNull();
  });

  it("books one order for the same request, sent one after another or both at once", async () => {
    const { owner, batch } = await farm();
    const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", creditLimitKobo: 200_000_000 });
    const order = (requestId: string) => ({
      customerId: grill.id,
      deliveryDate: TODAY,
      lines: [{ batchId: batch.id, birds: 20, weightGrams: 0, priceKobo: 700_000, pricing: "perBird" }],
      deliveryKobo: 0,
      notes: "",
      requestId,
    });
    const first = await createOrder(owner, order("order-req-0001"));
    const again = await createOrder(owner, order("order-req-0001"));
    expect(again.id).toBe(first.id);

    await SalesOrderModel.syncIndexes();
    const [a, b] = await Promise.all([
      createOrder(owner, order("order-req-0002")),
      createOrder(owner, order("order-req-0002")),
    ]);
    expect(a.id).toBe(b.id);
    expect(await listOrders(owner.farmId, {})).toHaveLength(2);
  });

  it("sells once for the same Sell now, cash or later", async () => {
    const { owner, batch } = await farm();
    const sale = { birds: 2, pricing: "perBird", priceKobo: 700_000, paidBy: "cash", requestId: "sale-req-0001" };
    const first = await quickSale(owner, sale, TODAY);
    const again = await quickSale(owner, sale, TODAY);
    expect(again.invoice.id).toBe(first.invoice.id);
    expect(again.invoice.status).toBe("paid");
    expect(again.collection).toBeNull();
    expect((await getBatch(owner.farmId, batch.id, TODAY))!.liveBirds).toBe(98);
    // Without an id, two sales are two sales.
    await quickSale(owner, { ...sale, requestId: undefined }, TODAY);
    expect((await getBatch(owner.farmId, batch.id, TODAY))!.liveBirds).toBe(96);
  });

  it("records a count or usage once, against the stock on hand when it first lands", async () => {
    const { owner } = await farm();
    const feed = await createItem(owner, { name: "Grower feed", category: "feed", unit: "bag", unitKg: 25 });
    await recordMovement(
      owner,
      { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 20, unitCostKobo: 1_800_000 },
      TODAY,
    );
    const used = { itemId: feed.id, type: "usage", quantity: 3, requestId: "usage-req-0001" };
    const first = await recordMovement(owner, used, TODAY);
    const again = await recordMovement(owner, used, TODAY);
    expect(again!.id).toBe(first!.id);
    const count = { itemId: feed.id, type: "count", counted: 15, requestId: "count-req-0001" };
    await recordMovement(owner, count, TODAY);
    await recordMovement(owner, count, TODAY);
    expect((await stockLevels(owner.farmId)).get(feed.id)!.onHand).toBe(15);
    expect(await StockMovementModel.countDocuments({ farmId: owner.farmId })).toBe(3);
  });
});
