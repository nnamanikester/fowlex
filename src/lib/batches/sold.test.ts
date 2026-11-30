import { describe, expect, it } from "vitest";

import { batchCosts, breakEvens } from "./costs";
import { createBatch, getBatch } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { quickSale } from "@/lib/sales/quick";
import { createOrder, deliverOrder } from "@/lib/sales/service";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-27";

async function farm() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const flock = async (name: string) => {
    const house = await createHouse(owner, { name, capacity: 5000 });
    return (
      await createBatch(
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
      )
    ).batch;
  };
  return { owner, a: await flock("House 1"), b: await flock("House 2") };
}

describe("what a batch's birds have sold for", () => {
  it("counts its own birds on delivered orders and sales, not another batch's or one still to deliver", async () => {
    const { owner, a, b } = await farm();
    expect((await batchCosts(owner.farmId, a.id, TODAY)).soldKobo).toBe(0);

    // Two birds sold at the gate for ₦7,000 each.
    await quickSale(owner, { birds: 2, batchId: a.id, pricing: "perBird", priceKobo: 700_000, paidBy: "cash" }, TODAY);
    // One order with birds from both batches, eggs aside: only A's line is A's.
    const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", creditLimitKobo: 200_000_000 });
    const line = (batchId: string, birds: number) => ({
      batchId,
      birds,
      weightGrams: 0,
      priceKobo: 650_000,
      pricing: "perBird",
    });
    const both = await createOrder(owner, {
      customerId: grill.id,
      deliveryDate: TODAY,
      lines: [line(a.id, 10), line(b.id, 5)],
      deliveryKobo: 300_000,
      notes: "",
    });
    await deliverOrder(owner, both.id, {}, both.version, TODAY);
    // Booked, not yet delivered: not sold yet.
    await createOrder(owner, {
      customerId: grill.id,
      deliveryDate: TODAY,
      lines: [line(a.id, 20)],
      deliveryKobo: 0,
      notes: "",
    });

    expect((await batchCosts(owner.farmId, a.id, TODAY)).soldKobo).toBe(1_400_000 + 6_500_000);
    expect((await batchCosts(owner.farmId, b.id, TODAY)).soldKobo).toBe(3_250_000);
    expect((await batchCosts(owner.farmId, "not-an-id", TODAY)).soldKobo).toBe(0);
  });

  it("prices each batch to make back what it cost, less what it has sold for", async () => {
    const { owner, a } = await farm();
    // 100 chicks at ₦850: ₦85,000 spent. Two sell for ₦7,000 each, so ₦71,000 over the 98 left.
    await quickSale(owner, { birds: 2, batchId: a.id, pricing: "perBird", priceKobo: 700_000, paidBy: "cash" }, TODAY);
    const view = (await getBatch(owner.farmId, a.id, TODAY))!;
    expect((await batchCosts(owner.farmId, a.id, TODAY)).totalKobo).toBe(8_500_000);
    const { [a.id]: price } = await breakEvens(owner.farmId, [view], TODAY);
    // ₦71,000 / 98 = ₦724.49, up to ₦725 a bird; no kg price before they're weighed.
    expect(price).toEqual({ toCoverKobo: 7_100_000, covered: false, perBirdKobo: 72_500, perKgKobo: null });
    expect(await breakEvens(owner.farmId, [], TODAY)).toEqual({});
  });
});
