import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { listOrders } from "./service";
import { createFarm } from "@/lib/businesses/service";
import { listInvoices } from "@/lib/invoices/service";
import { BatchModel } from "@/models/batch";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const line = (batchId: unknown) => ({ batchId, birds: 10, weightGrams: 0, priceKobo: 100, pricing: "perBird" });

/** Two farms in one business, a batch on each, and orders selling from one, both, or no batch. */
async function twoFarms() {
  const owner = actor();
  await seatActors();
  const south = String((await createFarm(owner.businessId, { name: "South site" }))._id);
  const batch = async (farmId: string, code: string) =>
    (
      await BatchModel.collection.insertOne({
        businessId: new Types.ObjectId(owner.businessId),
        farmId: new Types.ObjectId(farmId),
        code,
        deletedAt: null,
      })
    ).insertedId;
  const [north1, south1] = [await batch(owner.farmId, "N-1"), await batch(south, "S-1")];
  const order = (number: string, lines: unknown[], eggs = false) =>
    SalesOrderModel.create({
      businessId: owner.businessId,
      number,
      customerId: new Types.ObjectId(),
      deliveryDate: "2026-12-01",
      lines,
      ...(eggs && { eggLines: [{ trays: 2, priceKobo: 100 }] }),
      totalKobo: 1000,
    });
  const both = await order("SO-1", [line(north1), line(south1), line(north1)]);
  // A line whose batch can't be found (another business's id, say) is no farm's.
  const southOnly = await order("SO-2", [line(south1), line(new Types.ObjectId())]);
  const none = await order("SO-3", [], true);
  return { owner, south, both, southOnly, none };
}

describe("the farms an order sells from", () => {
  it("are its batch lines' farms, each once; none when it sells no batch", async () => {
    const { owner, south } = await twoFarms();
    const orders = new Map((await listOrders(owner.businessId)).map((o) => [o.number, o.farmIds]));
    expect(orders.get("SO-1")).toEqual([owner.farmId, south].sort());
    expect(orders.get("SO-2")).toEqual([south]);
    expect(orders.get("SO-3")).toEqual([]);
  });

  it("follow an order onto its invoice", async () => {
    const { owner, south, both, southOnly, none } = await twoFarms();
    const invoice = (number: string, orderIds: Types.ObjectId[]) =>
      InvoiceModel.create({
        businessId: owner.businessId,
        number,
        customerId: new Types.ObjectId(),
        orderIds,
        issueDate: "2026-12-01",
        dueDate: "2026-12-15",
        subtotalKobo: 1000,
        totalKobo: 1000,
      });
    await invoice("INV-1", [both._id]);
    await invoice("INV-2", [southOnly._id, none._id]);
    await invoice("INV-3", []);
    const invoices = new Map(
      (await listInvoices(owner.businessId, { today: "2026-12-02" })).map((i) => [i.number, i.farmIds]),
    );
    expect(invoices.get("INV-1")).toEqual([owner.farmId, south].sort());
    expect(invoices.get("INV-2")).toEqual([south]);
    expect(invoices.get("INV-3")).toEqual([]);
  });
});
