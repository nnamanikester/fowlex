import { describe, expect, it } from "vitest";

import { cancelOrder, createOrder, deliverOrder, updateOrder } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { getInvoice } from "@/lib/invoices/service";
import { recordPayment } from "@/lib/payments/service";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-27";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; message: string }) => ({ status: e.status, code: e.code, message: e.message }),
  );

/** 200 birds at ₦3,200 a kg, about 440 kg before they're weighed, and ₦5,000 delivery: paid in full up front. */
async function paidAhead() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-20",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  const customer = await createCustomer(owner, { name: "The Grill", type: "lounge" });
  const order = await createOrder(owner, {
    customerId: customer.id,
    deliveryDate: TODAY,
    lines: [{ batchId: batch.id, birds: 200, weightGrams: 0, priceKobo: 320_000, pricing: "perKg" }],
    deliveryKobo: 500_000,
    notes: "",
  });
  expect(order.totalKobo).toBe(141_300_000);
  await recordPayment(owner, order.invoiceId!, { amountKobo: order.totalKobo, method: "bank-transfer" }, TODAY);
  return { owner, order, line: order.lines[0] };
}

describe("orders paid in advance", () => {
  it("are delivered as booked, and their invoice stays paid", async () => {
    const { owner, order } = await paidAhead();
    const done = await deliverOrder(owner, order.id, {}, order.version, TODAY);
    expect(done).toMatchObject({ status: "delivered", deliveredOn: TODAY, totalKobo: 141_300_000 });
    expect((await getInvoice(owner.farmId, order.invoiceId!, TODAY))!).toMatchObject({
      status: "paid",
      totalKobo: 141_300_000,
      balanceKobo: 0,
    });
  });

  it("weighed heavier, leave the difference to pay on the same invoice", async () => {
    const { owner, order, line } = await paidAhead();
    await deliverOrder(
      owner,
      order.id,
      { lines: [{ ...line, weighed: true, weightGrams: 450_000 }] },
      order.version,
      TODAY,
    );
    expect((await getInvoice(owner.farmId, order.invoiceId!, TODAY))!).toMatchObject({
      status: "part-paid",
      totalKobo: 144_500_000,
      paidKobo: 141_300_000,
      balanceKobo: 3_200_000,
    });
  });

  it("weighed lighter than paid for, wait for a refund of the difference first", async () => {
    const { owner, order, line } = await paidAhead();
    expect(
      await refusal(
        deliverOrder(
          owner,
          order.id,
          { lines: [{ ...line, weighed: true, weightGrams: 400_000 }] },
          order.version,
          TODAY,
        ),
      ),
    ).toMatchObject({
      status: 409,
      code: "paid_more",
      message: `${order.number} comes to ₦1,285,000.00 delivered, but ₦1,413,000.00 was paid on ${(await getInvoice(owner.farmId, order.invoiceId!, TODAY))!.number}. Record a refund of ₦128,000.00 first.`,
    });
    // Changing or cancelling a paid order still waits for a refund, as before.
    expect(await refusal(updateOrder(owner, order.id, { deliveryKobo: 0 }, order.version))).toMatchObject({
      code: "paid",
    });
    expect(await refusal(cancelOrder(owner, order.id))).toMatchObject({ code: "paid" });
  });
});
