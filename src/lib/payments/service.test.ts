import { describe, expect, it } from "vitest";

import { listPayments, PAYMENT_SORTS, pagePayments, paymentRows, recordPayment, removePayment } from "./service";
import { createBatch } from "@/lib/batches/service";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { createInvoice, getInvoice, voidInvoice } from "@/lib/invoices/service";
import { createOrder, deliverOrder, outstanding } from "@/lib/sales/service";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";
import { PaymentModel } from "@/models/payment";

setupTestDb();

const TODAY = "2026-11-27";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

/** A ₦500,000 invoice: 50 birds at ₦10,000, sent to The Grill. */
async function invoiced() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-15",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  const grill = await createCustomer(owner, { name: "The Grill", type: "lounge" });
  const o = await createOrder(owner, {
    customerId: grill.id,
    deliveryDate: TODAY,
    lines: [{ batchId: batch.id, birds: 50, weightGrams: 0, priceKobo: 1_000_000, pricing: "perBird" }],
  });
  await deliverOrder(owner, o.id, {}, o.version, TODAY);
  const invoice = await createInvoice(owner, { orderIds: [o.id] }, TODAY);
  return { owner, grill, invoice };
}

describe("payments by hand", () => {
  it("paying ₦300,000 of a ₦500,000 invoice makes it part paid with ₦200,000 left; the rest makes it paid", async () => {
    const { owner, grill, invoice } = await invoiced();
    expect(invoice.totalKobo).toBe(50_000_000);
    const first = await recordPayment(
      owner,
      invoice.id,
      { amountKobo: 30_000_000, method: "bank-transfer", reference: " GTB-1234 ", date: "2026-11-26" },
      TODAY,
    );
    expect(first).toMatchObject({
      amountKobo: 30_000_000,
      method: "bank-transfer",
      reference: "GTB-1234",
      invoiceNumber: invoice.number,
    });
    const part = (await getInvoice(owner.businessId, invoice.id, TODAY))!;
    expect(part).toMatchObject({ status: "part-paid", paidKobo: 30_000_000, balanceKobo: 20_000_000 });
    expect(await outstanding(owner.businessId, grill.id)).toBe(20_000_000);

    expect(
      await refusal(recordPayment(owner, invoice.id, { amountKobo: 20_000_001, method: "cash" }, TODAY)),
    ).toMatchObject({
      field: "amountKobo",
    });
    await recordPayment(owner, invoice.id, { amountKobo: 20_000_000, method: "cash" }, TODAY);
    const paid = (await getInvoice(owner.businessId, invoice.id, TODAY))!;
    expect(paid).toMatchObject({ status: "paid", balanceKobo: 0 });
    expect(await refusal(recordPayment(owner, invoice.id, { amountKobo: 1, method: "cash" }, TODAY))).toMatchObject({
      code: "paid",
    });
    expect(await refusal(voidInvoice(owner, invoice.id, "x", TODAY))).toMatchObject({ code: "has_payments" });
    expect((await listPayments(owner.businessId, { customerId: grill.id })).map((p) => p.amountKobo)).toEqual([
      20_000_000, 30_000_000,
    ]);
  });

  it("two payments recorded at once can't together pay more than the invoice is for", async () => {
    const { owner, invoice } = await invoiced();
    const results = await Promise.allSettled([
      recordPayment(owner, invoice.id, { amountKobo: 40_000_000, method: "cash" }, TODAY),
      recordPayment(owner, invoice.id, { amountKobo: 40_000_000, method: "cash" }, TODAY),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getInvoice(owner.businessId, invoice.id, TODAY))!.paidKobo).toBe(40_000_000);
  });

  it("takes back a payment recorded by mistake, and refuses bad input", async () => {
    const { owner, invoice } = await invoiced();
    const p = await recordPayment(owner, invoice.id, { amountKobo: 10_000_000, method: "paystack" }, TODAY);
    expect(p.date).toBe(TODAY);
    await removePayment(owner, p.id);
    expect((await getInvoice(owner.businessId, invoice.id, TODAY))!.paidKobo).toBe(0);
    expect(await listPayments(owner.businessId, { invoiceId: invoice.id })).toEqual([]);
    expect(await refusal(removePayment(owner, p.id))).toMatchObject({ status: 404 });

    const pay = (input: Record<string, unknown>) => refusal(recordPayment(owner, invoice.id, input, TODAY));
    expect(await pay({ amountKobo: 0, method: "cash" })).toMatchObject({ field: "amountKobo" });
    expect(await pay({ amountKobo: 1, method: "cheque" })).toMatchObject({ field: "method" });
    expect(await pay({ amountKobo: 1, method: "cash", date: "2030-01-01" })).toMatchObject({ field: "date" });
    expect(await refusal(recordPayment(owner, "nope", { amountKobo: 1, method: "cash" }, TODAY))).toMatchObject({
      status: 404,
    });
    expect(await listPayments(owner.businessId, { invoiceId: "nope" })).toEqual([]);
    await voidInvoice(owner, invoice.id, "Mistake", TODAY);
    expect(await pay({ amountKobo: 1, method: "cash" })).toMatchObject({ code: "void" });
  });
});

describe("an invoice's payments, a page at a time", () => {
  it("pages them newest first with the total, and finds none for an id that can't be", async () => {
    const { owner, invoice } = await invoiced();
    for (const [amountKobo, date] of [
      [1_000_000, "2026-11-20"],
      [2_000_000, "2026-11-26"],
      [3_000_000, "2026-11-24"],
    ] as const)
      await recordPayment(owner, invoice.id, { amountKobo, method: "cash", date }, TODAY);
    const first = await pagePayments(owner.businessId, invoice.id, { page: 1, size: 2 });
    expect(first).toMatchObject({ total: 3, page: 1, size: 2 });
    expect(first.rows.map((p) => p.amountKobo)).toEqual([2_000_000, 3_000_000]);
    expect((await pagePayments(owner.businessId, invoice.id, { page: 2, size: 2 })).rows.map((p) => p.date)).toEqual([
      "2026-11-20",
    ]);
    expect(await pagePayments(owner.businessId, "nope", { page: 1, size: 50 })).toEqual({
      rows: [],
      total: 0,
      page: 1,
      size: 50,
    });
  });

  it("sorts an invoice's payments by date, amount or method either way, ties by id", async () => {
    const { owner, invoice } = await invoiced();
    for (const [amountKobo, date, method] of [
      [1_000_000, "2026-11-20", "cash"],
      [3_000_000, "2026-11-24", "pos"],
      [500_000, "2026-11-22", "bank-transfer"],
      [500_000, "2026-11-23", "cash"],
    ] as const)
      await recordPayment(owner, invoice.id, { amountKobo, method, date }, TODAY);
    const sorted = async (sort: (typeof PAYMENT_SORTS)[number], dir: 1 | -1, size = 50) => {
      const out: string[] = [];
      for (let page = 1; out.length < 4; page++)
        out.push(...(await paymentRows(owner.businessId, invoice.id, { page, size }, { sort, dir })).map((p) => p.id));
      return out;
    };
    const all = await listPayments(owner.businessId, { invoiceId: invoice.id });
    const ids = (pick: (p: (typeof all)[number]) => string | number, dir: 1 | -1) =>
      [...all]
        .sort((a, b) => {
          const x = pick(a);
          const y = pick(b);
          return (x < y ? -1 : x > y ? 1 : a.id.localeCompare(b.id)) * dir;
        })
        .map((p) => p.id);
    for (const dir of [1, -1] as const) {
      expect(await sorted("date", dir, 3)).toEqual(ids((p) => p.date, dir));
      expect(await sorted("amount", dir, 1)).toEqual(ids((p) => p.amountKobo, dir));
      expect(await sorted("method", dir, 2)).toEqual(ids((p) => p.method, dir));
    }
    const page = await pagePayments(owner.businessId, invoice.id, { page: 1, size: 2 }, { sort: "amount", dir: 1 });
    expect(page).toMatchObject({ total: 4 });
    expect(page.rows.map((p) => p.amountKobo)).toEqual([500_000, 500_000]);
    expect(await paymentRows(owner.businessId, "nope", { page: 1, size: 2 })).toEqual([]);
  });

  it("opens the first page of 10,000 payments in under a second", async () => {
    const businessId = oid();
    const invoiceId = oid();
    const customerId = oid();
    await PaymentModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId,
        // Most are other invoices': the page is one invoice's, found by its index.
        invoiceId: i % 2 ? invoiceId : oid(),
        customerId,
        amountKobo: 100 + i,
        method: "cash",
        reference: "",
        date: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
        notes: "",
        deletedAt: null,
        __v: 0,
      })),
    );
    await PaymentModel.syncIndexes();
    const started = performance.now();
    const page = await pagePayments(String(businessId), String(invoiceId), { page: 1, size: 50 });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page.total).toBe(5_000);
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});
