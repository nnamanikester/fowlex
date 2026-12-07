import { describe, expect, it } from "vitest";

import { orderGoods, orderTotal, validateOrder } from "./rules";
import { cancelOrder, createOrder, deleteOrder, deliverOrder, updateOrder } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { deleteMovement, eggItemId, eggTraysInStock, listMovements } from "@/lib/inventory/movements";
import { getInvoice } from "@/lib/invoices/service";
import { createLog, deleteLog, updateLog } from "@/lib/logs/service";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-26";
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

/** Hens laying since August, a log of 1,800 good eggs (60 trays), and a customer for them. */
async function farm() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const house = await createHouse(owner, { name: "Layer house", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      type: "layer",
      houseId: house.id,
      placedOn: "2026-04-01",
      breed: "Isa Brown",
      delivered: 2000,
      pricePerChickKobo: 70_000,
      pointOfLayAgeDays: 126,
      layWeeks: 52,
    },
    { confirm: true },
    TODAY,
  );
  const { log } = await createLog(
    owner,
    { batchId: batch.id, date: "2026-11-24", feedKg: 220, eggs: { collected: 1830, cracked: 30 } },
    {},
    TODAY,
  );
  const cafe = await createCustomer(owner, { name: "Sunrise Cafe", type: "restaurant" });
  const order = (eggLines: unknown[], over: Record<string, unknown> = {}) =>
    createOrder(owner, { customerId: cafe.id, deliveryDate: TODAY, lines: [], eggLines, ...over });
  return { owner, batch, log, cafe, order };
}

describe("egg stock", () => {
  it("takes a log's good eggs into stock as trays, and follows the log when it changes", async () => {
    const { owner, log } = await farm();
    // The farm's egg item was made with the first eggs.
    expect(await InventoryItemModel.findOne({ farmId: owner.farmId, category: "eggs" }).lean()).toMatchObject({
      name: "Eggs",
      unit: "tray",
    });
    expect(await eggTraysInStock(owner.farmId)).toBe(60);
    // Feed out and eggs in come from the same log, each its own movement. The feed isn't in the
    // store, so it comes off a feed item made for it.
    expect((await StockMovementModel.find({ "source.id": log.id }).lean()).map((m) => m.type).sort()).toEqual([
      "laid",
      "usage",
    ]);
    await updateLog(owner, log.id, { ...log, eggs: { collected: 915, cracked: 15 } }, log.version, TODAY);
    expect(await eggTraysInStock(owner.farmId)).toBe(30);
    await deleteLog(owner, log.id);
    expect(await eggTraysInStock(owner.farmId)).toBe(0);
  });

  it("selling 50 trays lowers egg stock by 50 (the plan's check), and an order's eggs follow it", async () => {
    const { owner, order } = await farm();
    const o = await order([{ trays: 50, priceKobo: 320_000 }]);
    expect(o).toMatchObject({ lines: [], eggLines: [{ trays: 50, priceKobo: 320_000 }], totalKobo: 16_000_000 });
    // Booked, not delivered: still on the farm.
    expect(await eggTraysInStock(owner.farmId)).toBe(60);
    const delivered = await deliverOrder(owner, o.id, {}, o.version, TODAY);
    expect(await eggTraysInStock(owner.farmId)).toBe(10);
    const ledger = await listMovements(owner.farmId, await eggItemId(null, owner));
    expect(ledger[0]).toMatchObject({ type: "sold", quantity: -50, date: TODAY, source: { kind: "sales-order" } });
    // The movement is the order's: change the order instead.
    expect(await refusal(deleteMovement(owner, ledger[0].id))).toMatchObject({ code: "has_source" });
    // The invoice bills the trays.
    expect((await getInvoice(owner.farmId, delivered.invoiceId!, TODAY))?.lines).toEqual([
      expect.objectContaining({
        description: "50 trays of eggs at ₦3,200.00 a tray (SO-2026-0001 on 26 Nov 2026)",
        amountKobo: 16_000_000,
      }),
    ]);
    // Fewer trays after delivery: the difference comes back.
    const edited = await updateOrder(
      owner,
      o.id,
      { ...delivered, eggLines: [{ trays: 40, priceKobo: 320_000 }] },
      delivered.version,
    );
    expect(await eggTraysInStock(owner.farmId)).toBe(20);
    await deleteOrder(owner, edited.id);
    expect(await eggTraysInStock(owner.farmId)).toBe(60);
  });

  it("won't deliver more trays than are in stock, and a cancelled order takes none", async () => {
    const { owner, order } = await farm();
    const big = await order([{ trays: 61, priceKobo: 300_000 }]);
    expect(await refusal(deliverOrder(owner, big.id, {}, big.version, TODAY))).toMatchObject({
      status: 409,
      code: "not_enough_eggs",
      field: "eggLines",
      message: "Only 60 trays of eggs are in stock; this order takes 61.",
    });
    const fine = await order([{ trays: 10, priceKobo: 300_000 }]);
    await cancelOrder(owner, fine.id);
    expect(await eggTraysInStock(owner.farmId)).toBe(60);
    // A farm with no egg stock at all has none to sell.
    expect(await eggTraysInStock(String(oid()))).toBe(0);
  });

  it("checks egg lines, and an order needs birds or eggs", () => {
    const base = { customerId: "a".repeat(24), deliveryDate: TODAY, deliveryKobo: 0, notes: "", lines: [] };
    expect(validateOrder({ ...base, eggLines: [] })).toEqual({
      lines: "Add the birds (which batch and how many), eggs or day-old chicks.",
    });
    expect(validateOrder({ ...base, eggLines: [{ trays: 0, priceKobo: 1.5 }] })).toEqual({
      "eggLines.0.trays": "Enter how many trays, as a whole number.",
      "eggLines.0.priceKobo": "Enter the price a tray.",
    });
    expect(
      validateOrder({ ...base, eggLines: Array.from({ length: 21 }, () => ({ trays: 1, priceKobo: 1 })) }),
    ).toHaveProperty("eggLines");
    expect(validateOrder({ ...base, eggLines: [{ trays: 2, priceKobo: 300_000 }] })).toEqual({});
    expect(orderTotal({ lines: [], eggLines: [{ trays: 2, priceKobo: 300_000 }], deliveryKobo: 500 })).toBe(600_500);
    expect(orderGoods({ lines: [{ birds: 200 }], eggLines: [{ trays: 1, priceKobo: 1 }] })).toBe(
      "200 birds and 1 tray of eggs",
    );
    expect(orderGoods({ lines: [], eggLines: [{ trays: 50, priceKobo: 1 }] })).toBe("50 trays of eggs");
    expect(orderGoods({ lines: [] })).toBe("0 birds");
  });
});
