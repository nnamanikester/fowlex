import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { quickSale } from "./quick";
import { createBatch, getBatch } from "@/lib/batches/service";
import {
  checkCollection,
  collectByTransfer,
  listCollections,
  payerEmail,
  settleByReference,
} from "@/lib/collections/service";
import {
  createCustomer,
  deleteCustomer,
  inviteCustomer,
  listCustomers,
  setCustomerStatus,
  walkInCustomer,
} from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { chickItemId, chicksInStock, eggTraysInStock } from "@/lib/inventory/movements";
import { getInvoice, voidInvoice } from "@/lib/invoices/service";
import { createLog } from "@/lib/logs/service";
import { listPayments, recordPayment } from "@/lib/payments/service";
import { payCharge, resetSimulator } from "@/lib/paystack/simulator";
import { paystack } from "@/lib/paystack/client";
import { handleWebhook } from "@/lib/paystack/webhook";
import { CollectionModel } from "@/models/collection";
import { SalesOrderModel } from "@/models/sales-order";
import { StockMovementModel } from "@/models/stock-movement";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator();
});
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-11-27";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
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
  const sale = (over: Record<string, unknown> = {}) => ({
    birds: 2,
    pricing: "perBird",
    priceKobo: 700_000,
    paidBy: "cash",
    ...over,
  });
  return { owner, batch, sale };
}

describe("selling to anyone, in one go", () => {
  it("sells two birds to a walk-in for cash: delivered, invoiced and paid, with nobody added", async () => {
    const { owner, batch, sale } = await farm();
    const { invoice, collection } = await quickSale(owner, sale(), TODAY);
    expect(collection).toBeNull();
    expect(invoice).toMatchObject({
      customerName: "Walk-in customers",
      totalKobo: 1_400_000,
      status: "paid",
      state: "sent",
    });
    expect((await getBatch(owner.farmId, batch.id, TODAY))!.liveBirds).toBe(98);
    const customers = await listCustomers(owner.businessId);
    expect(customers.map((c) => [c.name, c.walkIn])).toEqual([["Walk-in customers", true]]);
    expect((await listPayments(owner.businessId, { invoiceId: invoice.id }))[0]).toMatchObject({
      method: "cash",
      amountKobo: 1_400_000,
    });
  });

  it("gives a transfer buyer an account that turns paid by itself when the money lands", async () => {
    const { owner, sale } = await farm();
    const { invoice, collection } = await quickSale(owner, sale({ paidBy: "transfer", name: "Mama Nkechi" }), TODAY);
    // ₦14,000 owed: the customer transfers it with Paystack's ₦314.73 on top, and the farm gets ₦14,000.
    expect(collection).toMatchObject({
      amountKobo: 1_431_473,
      invoiceKobo: 1_400_000,
      chargeKobo: 31_473,
      charges: { feePaidBy: "customer", paystackFee: 31_473, total: 1_431_473, fowlexCharge: 0, net: 1_400_000 },
      status: "waiting",
      bankName: "Paystack-Titan",
      invoiceNumber: invoice.number,
    });
    expect(collection!.accountNumber).toMatch(/^\d{10}$/);
    // Paystack was given an email made from the invoice number.
    expect((await CollectionModel.findOne({ _id: collection!.id, businessId: owner.businessId }).lean())!.email).toBe(
      `customer+${invoice.number.toLowerCase()}@fowlex.com`,
    );
    // Asked again for the same bill, it's the same account.
    expect((await collectByTransfer(owner.businessId, invoice.id, owner.id)).id).toBe(collection!.id);

    expect((await checkCollection(owner.businessId, collection!.id)).status).toBe("waiting");
    payCharge(collection!.reference);
    expect((await checkCollection(owner.businessId, collection!.id)).status).toBe("paid");
    expect(await getInvoice(owner.businessId, invoice.id, TODAY)).toMatchObject({
      status: "paid",
      paidKobo: 1_400_000,
    });
    // The webhook arriving after the check records nothing twice.
    expect(await settleByReference(collection!.reference)).toBe(false);
    expect(await listPayments(owner.businessId, { invoiceId: invoice.id })).toHaveLength(1);
    expect(await refusal(collectByTransfer(owner.businessId, invoice.id, owner.id))).toMatchObject({ code: "paid" });
  });

  it("settles from Paystack's webhook too, and a later account when the first runs out", async () => {
    const { owner, sale } = await farm();
    const { invoice, collection } = await quickSale(owner, sale({ paidBy: "later" }), TODAY);
    expect(collection).toBeNull();
    expect((await getInvoice(owner.businessId, invoice.id, TODAY))!.status).toBe("sent");
    const first = await collectByTransfer(owner.businessId, invoice.id, owner.id);
    // An hour and a bit later, unpaid: it's expired, and the next ask makes a new account.
    const later = new Date(Date.now() + 61 * 60_000);
    expect((await checkCollection(owner.businessId, first.id, later)).status).toBe("expired");
    const second = await collectByTransfer(owner.businessId, invoice.id, owner.id, later);
    expect(second.id).not.toBe(first.id);
    payCharge(second.reference);
    expect(
      await handleWebhook({ event: "charge.success", data: { reference: second.reference, status: "success" } }),
    ).toBe("handled");
    expect((await getInvoice(owner.businessId, invoice.id, TODAY))!.status).toBe("paid");
    expect((await listCollections(owner.businessId, invoice.id)).map((c) => c.status)).toEqual(["paid", "expired"]);
  });

  it("money landing after the bill was paid another way records nothing more", async () => {
    const { owner, sale } = await farm();
    const { invoice, collection } = await quickSale(owner, sale({ paidBy: "transfer" }), TODAY);
    await recordPayment(owner, invoice.id, { amountKobo: 1_400_000, method: "cash" }, TODAY);
    payCharge(collection!.reference);
    expect((await checkCollection(owner.businessId, collection!.id)).status).toBe("paid");
    expect(await listPayments(owner.businessId, { invoiceId: invoice.id })).toHaveLength(1);
  });

  it("with a phone, finds or adds the customer; per kg needs a weight; never sells more than there are", async () => {
    const { owner, batch, sale } = await farm();
    const known = await createCustomer(owner, {
      name: "Suya Spot",
      type: "restaurant",
      phone: "08031234567",
      email: "s@spot.ng",
    });
    const kg = await quickSale(
      owner,
      sale({ pricing: "perKg", priceKobo: 320_000, weightGrams: 4_400, phone: "0803 123 4567", paidBy: "transfer" }),
      TODAY,
    );
    expect(kg.invoice).toMatchObject({ customerId: known.id, totalKobo: 1_408_000 });
    // Their own email goes to Paystack.
    expect(
      (await CollectionModel.findOne({ _id: kg.collection!.id, businessId: owner.businessId }).lean())!.email,
    ).toBe("s@spot.ng");
    // Not weighed: sold on the batch's weight (2.2 kg a bird), and the invoice says so.
    const unweighed = await quickSale(owner, sale({ pricing: "perKg", priceKobo: 320_000 }), TODAY);
    expect(unweighed.invoice.totalKobo).toBe(Math.round((2 * 2200 * 320_000) / 1000));
    expect(unweighed.invoice.lines[0].description).toContain("about 4.4 kg (not weighed yet)");
    expect(await refusal(quickSale(owner, sale({ birds: 99 }), TODAY))).toMatchObject({ code: "not_enough_birds" });
    expect(await refusal(quickSale(owner, sale({ batchId: String(oid()) }), TODAY))).toMatchObject({
      code: "not_enough_birds",
    });
    expect(
      (await quickSale(owner, sale({ batchId: batch.id, phone: "0809 000 1111", name: "Bayo" }), TODAY)).invoice
        .customerName,
    ).toBe("Bayo");
    for (const [over, field] of [
      [{ birds: 0 }, "birds"],
      [{ pricing: "x" }, "pricing"],
      [{ priceKobo: 0 }, "priceKobo"],
      [{ weightGrams: -1 }, "weightGrams"],
      [{ paidBy: "cheque" }, "paidBy"],
      [{ phone: "12" }, "phone"],
      [{ email: "nope" }, "email"],
    ] as const)
      expect(await refusal(quickSale(owner, sale(over), TODAY))).toMatchObject({ field });
  });

  it("sells trays of eggs alone, or with birds, off the egg stock; never more trays than are in stock", async () => {
    const { owner, batch, sale } = await farm();
    const pullets = await createHouse(owner, { name: "Layers", capacity: 3000 });
    const { batch: hens } = await createBatch(
      owner,
      {
        type: "layer",
        houseId: pullets.id,
        placedOn: "2026-05-01",
        breed: "Isa Brown",
        delivered: 1000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
      },
      { confirm: true },
      TODAY,
    );
    // 900 good eggs: 30 trays.
    await createLog(
      owner,
      { batchId: hens.id, date: "2026-11-26", feedKg: 110, eggs: { collected: 900, cracked: 0 } },
      {},
      TODAY,
    );

    const eggs = await quickSale(owner, { trays: 10, trayPriceKobo: 300_000, paidBy: "cash" }, TODAY);
    expect(eggs.invoice).toMatchObject({ totalKobo: 3_000_000, status: "paid" });
    expect(eggs.invoice.lines.map((l) => l.description)).toEqual([expect.stringContaining("10 trays of eggs")]);
    // Laying hens aren't sold off by a quick sale: the birds come from the broilers.
    const both = await quickSale(owner, sale({ trays: 5, trayPriceKobo: 300_000 }), TODAY);
    expect(both.invoice.totalKobo).toBe(1_400_000 + 1_500_000);
    expect((await getBatch(owner.farmId, batch.id, TODAY))!.liveBirds).toBe(98);
    expect((await getBatch(owner.farmId, hens.id, TODAY))!.liveBirds).toBe(1000);
    expect(await eggTraysInStock(owner.farmId)).toBe(15);
    // Not even when chosen while they're laying; once their laying period is over, they're for sale.
    expect(await refusal(quickSale(owner, sale({ batchId: hens.id }), TODAY))).toMatchObject({
      code: "not_enough_birds",
    });
    const { batch: spent } = await createBatch(
      owner,
      {
        type: "layer",
        houseId: pullets.id,
        // Laid from May to September.
        placedOn: "2026-01-01",
        breed: "Isa Brown",
        delivered: 500,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 20,
      },
      { confirm: true },
      TODAY,
    );
    await quickSale(owner, sale({ batchId: spent.id }), TODAY);
    expect((await getBatch(owner.farmId, spent.id, TODAY))!.liveBirds).toBe(498);

    expect(await refusal(quickSale(owner, { trays: 16, trayPriceKobo: 300_000, paidBy: "cash" }, TODAY))).toMatchObject(
      { status: 409, code: "not_enough_eggs", field: "trays" },
    );
    for (const [over, field] of [
      [{ trays: 1.5, trayPriceKobo: 300_000 }, "trays"],
      [{ trays: 2 }, "trayPriceKobo"],
      [{ trays: 0 }, "birds"],
    ] as const)
      expect(await refusal(quickSale(owner, { paidBy: "cash", ...over }, TODAY))).toMatchObject({ field });
  });

  it("keeps the walk-in account: it can't be archived, deleted or invited", async () => {
    const { owner } = await farm();
    const walkIn = await walkInCustomer(owner.businessId);
    expect(String((await walkInCustomer(owner.businessId))._id)).toBe(String(walkIn._id));
    const id = String(walkIn._id);
    expect(await refusal(setCustomerStatus(owner, id, "archived"))).toMatchObject({ code: "walk_in" });
    expect(await refusal(deleteCustomer(owner, id))).toMatchObject({ code: "walk_in" });
    expect(await refusal(inviteCustomer(owner, id, "x"))).toMatchObject({ code: "walk_in" });
    expect(payerEmail("", "INV-2026-0007")).toBe("customer+inv-2026-0007@fowlex.com");
    vi.stubEnv("PAYSTACK_PLACEHOLDER_DOMAIN", "pay.fowlex.ng");
    expect(payerEmail(null, "INV-2026-0007")).toBe("customer+inv-2026-0007@pay.fowlex.ng");
    expect(payerEmail("me@x.ng", "INV-1")).toBe("me@x.ng");
    expect(await refusal(checkCollection(owner.businessId, "nope"))).toMatchObject({ status: 404 });
    expect(await refusal(collectByTransfer(owner.businessId, "nope", owner.id))).toMatchObject({ status: 404 });
    expect(await listCollections(owner.businessId, "nope")).toEqual([]);
  });

  it("won't make an account for a void invoice, and leaves unknown or settled ones alone", async () => {
    const { owner, sale } = await farm();
    const { invoice, collection } = await quickSale(owner, sale({ paidBy: "transfer" }), TODAY);
    await voidInvoice(owner, invoice.id, "Wrong price");
    expect(await refusal(collectByTransfer(owner.businessId, invoice.id, owner.id))).toMatchObject({ code: "void" });
    expect(await settleByReference("nobody")).toBe(false);
    payCharge(collection!.reference);
    expect(await settleByReference(collection!.reference)).toBe(true);
    // Settled already: a check just reads it back.
    expect((await checkCollection(owner.businessId, collection!.id)).status).toBe("paid");
    expect(payCharge("nobody")).toBe(false);
    expect((await paystack("/charge", { method: "POST", body: { amount: 1 } })).httpStatus).toBe(400);
    expect(
      (
        await paystack("/charge", {
          method: "POST",
          body: { email: "a@b.c", amount: 1, reference: collection!.reference },
        })
      ).message,
    ).toBe("Duplicate Transaction Reference");
    expect((await paystack("/transaction/verify/nobody")).httpStatus).toBe(404);
  });
});

describe("selling now, from the guided flow (15.3)", () => {
  it("sells to a saved customer by name, with a delivery charge, a discount and a note", async () => {
    const { owner, sale } = await farm();
    const known = await createCustomer(owner, { name: "Mama Ngozi", phone: "08031234567", type: "individual" });
    const { invoice } = await quickSale(
      owner,
      sale({ birds: 4, customerId: known.id, deliveryKobo: 200_000, discountKobo: 100_000, notes: "Big ones" }),
      TODAY,
    );
    // 4 × ₦7,000 + ₦2,000 delivery − ₦1,000 off, paid in cash in full.
    expect(invoice).toMatchObject({
      customerName: "Mama Ngozi",
      discountKobo: 100_000,
      totalKobo: 2_900_000,
      paidKobo: 2_900_000,
      status: "paid",
    });
    // Sold by name: nobody else added, and no walk-in made.
    expect((await listCustomers(owner.businessId)).map((c) => c.name)).toEqual(["Mama Ngozi"]);
    const order = await SalesOrderModel.findOne({ businessId: owner.businessId }).lean();
    expect(order).toMatchObject({ notes: "Big ones", deliveryKobo: 200_000, contact: null });
  });

  it("refuses a customer who isn't on the list, and a discount or charge that isn't money", async () => {
    const { owner, sale } = await farm();
    const paused = await createCustomer(owner, { name: "Gone", phone: "08031234568", type: "individual" });
    await setCustomerStatus(owner, paused.id, "archived");
    expect(await refusal(quickSale(owner, sale({ customerId: paused.id }), TODAY))).toMatchObject({
      status: 404,
      field: "customerId",
    });
    expect(await refusal(quickSale(owner, sale({ customerId: "nope" }), TODAY))).toMatchObject({ status: 404 });
    expect(await refusal(quickSale(owner, sale({ discountKobo: -1 }), TODAY))).toMatchObject({ field: "discountKobo" });
    expect(await refusal(quickSale(owner, sale({ deliveryKobo: 1.5 }), TODAY))).toMatchObject({
      field: "deliveryKobo",
    });
    // A discount over the sale takes it to nothing, never below.
    const { invoice } = await quickSale(owner, sale({ birds: 1, discountKobo: 9_000_000, paidBy: "later" }), TODAY);
    expect(invoice).toMatchObject({ discountKobo: 700_000, totalKobo: 0 });
  });

  it("sells day-old chicks off the hatchery's stock, never more than there are", async () => {
    const { owner } = await farm();
    expect(
      await refusal(quickSale(owner, { chicks: 10, chickPriceKobo: 60_000, paidBy: "cash" }, TODAY)),
    ).toMatchObject({ status: 409, code: "not_enough_chicks" });
    const itemId = await chickItemId(null, owner);
    await StockMovementModel.create({ farmId: owner.farmId, itemId, type: "opening", date: TODAY, quantity: 300 });
    expect(await refusal(quickSale(owner, { chicks: 10, paidBy: "cash" }, TODAY))).toMatchObject({
      field: "chickPriceKobo",
    });
    expect(await refusal(quickSale(owner, { chicks: 1.5, chickPriceKobo: 1, paidBy: "cash" }, TODAY))).toMatchObject({
      field: "chicks",
    });
    expect(
      await refusal(quickSale(owner, { chicks: 301, chickPriceKobo: 60_000, paidBy: "cash" }, TODAY)),
    ).toMatchObject({ code: "not_enough_chicks" });
    const { invoice } = await quickSale(owner, { chicks: 100, chickPriceKobo: 60_000, paidBy: "cash" }, TODAY);
    expect(invoice).toMatchObject({ totalKobo: 6_000_000, status: "paid" });
    expect(await chicksInStock(owner.farmId)).toBe(200);
  });
});
