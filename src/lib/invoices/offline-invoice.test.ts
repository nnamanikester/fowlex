// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as makeRoute } from "@/app/api/invoices/route";
import { POST as payRoute } from "@/app/api/invoices/[id]/payments/route";
import { POST as sendRoute } from "@/app/api/invoices/[id]/send/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createCustomer } from "@/lib/customers/service";
import { addDays, today as lagosToday } from "@/lib/dates";
import { outbox as emails } from "@/lib/email";
import { createHouse } from "@/lib/houses/service";
import { INVOICES, invoiceOnPhoneWords, invoicesOnPhone } from "@/lib/invoices/on-phone";
import { getInvoice } from "@/lib/invoices/service";
import { newObjectId } from "@/lib/offline/object-id";
import { flushOutbox, sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { createOrder, deliverOrder } from "@/lib/sales/service";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Invoices with no signal (18.9): an invoice made, sent and paid in cash on a phone; on sending it
 * gets its number, then one email, then the payment and one receipt, in that order.
 */
const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

// The PDF is drawn in node, not in a browser page: here it's a stand-in (its drawing has its own tests).
vi.mock("@/lib/invoices/service/pdf", () => ({
  invoicePdf: async () => ({ bytes: new Uint8Array([37, 80, 68, 70]), filename: "invoice.pdf" }),
}));

setupTestDb();

const TODAY = lagosToday();
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

/** Every request the phone sends, in order, answered by the app's own routes. */
let calls: string[] = [];
function server() {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push(`${init.method ?? "GET"} ${url}`);
      const request = new Request(`https://app.fowlex.com${url}`, {
        method: init.method,
        headers: init.headers,
        body: init.body,
      });
      const send = /^\/api\/invoices\/([^/]+)\/send$/.exec(url);
      if (send) return sendRoute(request, { params: Promise.resolve({ id: send[1] }) });
      const pay = /^\/api\/invoices\/([^/]+)\/payments$/.exec(url);
      if (pay) return payRoute(request, { params: Promise.resolve({ id: pay[1] }) });
      if (url === INVOICES) return makeRoute(request);
      return new Response("{}", { status: 404 });
    }),
  );
}

/** A farm with a delivered order to Mama Ngozi, owing (its own draft invoice made with it). */
async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  session.user = owner;
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: addDays(TODAY, -40),
      breed: "Ross 308",
      delivered: 100,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  const customer = await createCustomer(owner, { name: "Mama Ngozi", type: "other", email: "mama@ngozi.ng" });
  const o = await createOrder(owner, {
    customerId: customer.id,
    deliveryDate: TODAY,
    lines: [{ batchId: batch.id, birds: 10, weightGrams: 0, priceKobo: 500_000, pricing: "perBird" }],
    deliveryKobo: 0,
  });
  const order = await deliverOrder(owner, o.id, {}, o.version, TODAY);
  // Its own draft invoice, made with it: what billing it takes over.
  const doc = (await InvoiceModel.findOne({ businessId: owner.businessId, orderIds: order.id }).lean())!;
  const own = { id: String(doc._id), number: doc.number, totalKobo: doc.totalKobo, orderIds: [order.id] };
  setOutboxOwner({ accountId: owner.accountId, businessId: owner.businessId, farmId: owner.farmId });
  return { owner, own };
}

beforeEach(() => {
  newPhone({ indexedDB: false });
  emails().length = 0;
  server();
});

describe("an invoice made, sent and paid with no signal", () => {
  it("lands in order: its number, then one email, then the payment and one receipt", async () => {
    const { owner, own } = await farm();
    setOnline(false);
    const id = newObjectId();
    await sendOrKeep(
      INVOICES,
      { id, orderIds: own.orderIds, discountKobo: 0, issueDate: TODAY, notes: "" },
      { requestId: "inv-0001-abcd", label: "Invoice for Mama Ngozi" },
    );
    await sendOrKeep(
      `${INVOICES}/${id}/send`,
      {},
      {
        requestId: "snd-0001-abcd",
        label: "Email the invoice to Mama Ngozi",
        after: [{ requestId: "inv-0001-abcd", field: "invoiceId" }],
      },
    );
    await sendOrKeep(
      `${INVOICES}/${id}/payments`,
      { amountKobo: own.totalKobo, method: "cash", date: TODAY, reference: "" },
      {
        requestId: "pay-0001-abcd",
        label: "Paid on the invoice",
        after: [{ requestId: "inv-0001-abcd", field: "invoiceId" }],
      },
    );
    // Meanwhile the screen says the number comes when it sends, and what waits behind it.
    expect(invoiceOnPhoneWords("Mama Ngozi", true)).toBe(
      "Invoice for Mama Ngozi saved on this phone. It gets its number when it sends, and will be emailed to Mama Ngozi when you're online.",
    );
    expect(invoicesOnPhone((await keptFor(owner)).queued)).toEqual([
      { id, requestId: "inv-0001-abcd", label: "Invoice for Mama Ngozi", emailed: true, paid: 1 },
    ]);
    expect(calls).toEqual([]);

    setOnline(true);
    await flushOutbox();
    expect(await keptFor(owner)).toEqual({ queued: [], failed: [] });
    expect(calls).toEqual([`POST ${INVOICES}`, `POST ${INVOICES}/${id}/send`, `POST ${INVOICES}/${id}/payments`]);

    // It took the number the order's own invoice had, and answers to the phone's id too.
    const invoice = (await InvoiceModel.findOne({ businessId: owner.businessId, phoneId: id }).lean())!;
    expect(invoice.number).toBe(own.number);
    const view = await getInvoice(owner.businessId, String(invoice._id), TODAY);
    expect(view).toMatchObject({ status: "paid", paidKobo: own.totalKobo, sentTo: "mama@ngozi.ng" });
    expect(await PaymentModel.countDocuments({ invoiceId: invoice._id })).toBe(1);
    // One email with the invoice, then one receipt, in that order.
    expect(emails().map((m) => m.subject)).toEqual([
      expect.stringMatching(new RegExp(`^Invoice ${own.number} from `)),
      expect.stringMatching(new RegExp(`^Payment received: .* for ${own.number}$`)),
    ]);

    // The email and the payment sent again from the phone (their answers lost): one of each still.
    const again = await sendRoute(
      new Request(`https://app.fowlex.com${INVOICES}/${id}/send`, {
        method: "POST",
        body: JSON.stringify({ requestId: "snd-0001-abcd" }),
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(again.status).toBe(200);
    const paidAgain = await payRoute(
      new Request(`https://app.fowlex.com${INVOICES}/${id}/payments`, {
        method: "POST",
        body: JSON.stringify({ amountKobo: own.totalKobo, method: "cash", date: TODAY, requestId: "pay-0001-abcd" }),
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(paidAgain.status).toBe(201);
    expect(await PaymentModel.countDocuments({ invoiceId: invoice._id })).toBe(1);
    expect(emails()).toHaveLength(2);
  });

  it("a new invoice takes the phone's id when no order has one of its own, and is the same sent twice", async () => {
    const { owner, own } = await farm();
    // An order with no invoice of its own (from before orders made theirs): billing it makes a new one.
    await InvoiceModel.deleteOne({ _id: own.id });
    await (
      await import("@/models/sales-order")
    ).SalesOrderModel.updateMany({ invoiceId: own.id }, { $set: { invoiceId: null } });
    const id = newObjectId();
    const body = JSON.stringify({ id, orderIds: own.orderIds });
    const first = await makeRoute(new Request(`https://app.fowlex.com${INVOICES}`, { method: "POST", body }));
    expect(first.status).toBe(201);
    expect((await first.json()).id).toBe(id);
    const again = await makeRoute(new Request(`https://app.fowlex.com${INVOICES}`, { method: "POST", body }));
    expect((await again.json()).id).toBe(id);
    expect(await InvoiceModel.countDocuments({ businessId: owner.businessId, _id: id })).toBe(1);
  });
});
