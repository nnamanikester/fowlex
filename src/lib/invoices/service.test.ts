import { beforeEach, describe, expect, it } from "vitest";

import { invoiceStatus, invoiceTotals, vatOn } from "./rules";
import {
  createInvoice,
  getInvoice,
  hasInvoices,
  invoicePdf,
  INVOICE_SORTS,
  invoiceBatches,
  invoiceSums,
  listInvoices,
  pageInvoices,
  sendInvoice,
  updateInvoice,
  voidInvoice,
} from "./service";
import { createBatch } from "@/lib/batches/service";
import { createContract } from "@/lib/contracts/service";
import { createCustomer } from "@/lib/customers/service";
import { outbox } from "@/lib/email";
import { createHouse } from "@/lib/houses/service";
import { createOrder, deliverOrder, listOrders, outstanding } from "@/lib/sales/service";
import { getSettings, updateBrand } from "@/lib/settings/service";
import { BatchModel } from "@/models/batch";
import { InvoiceModel } from "@/models/invoice";
import { actor } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";
import { coloursOf } from "@/test/pdf";

setupTestDb();
beforeEach(() => {
  outbox().length = 0;
});

const TODAY = "2026-11-27";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

async function farm({ email = "orders@grill.ng", name = "Fowlex Farms" } = {}) {
  // The farm's name heads the invoice email.
  const f = await makeFarm({ name });
  const owner = actor({ farmId: String(f._id), businessId: String(f.businessId), email: "a@f.com" });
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
  const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", email, termsDays: 14 });
  /** A delivered order of `birds` at ₦8,500 a bird, with a ₦5,000 delivery charge. */
  const delivered = async (birds = 100, customerId = grill.id) => {
    const o = await createOrder(owner, {
      customerId,
      deliveryDate: TODAY,
      lines: [{ batchId: batch.id, birds, weightGrams: 0, priceKobo: 850_000, pricing: "perBird" }],
      deliveryKobo: 500_000,
    });
    return deliverOrder(owner, o.id, {}, o.version, TODAY);
  };
  return { owner, batch, grill, delivered };
}

describe("invoices", () => {
  it("bills delivered orders with INV numbers from Settings, the customer's terms and the orders marked invoiced", async () => {
    const { owner, grill, delivered } = await farm();
    const [a, b] = [await delivered(100), await delivered(50)];
    const inv = await createInvoice(owner, { orderIds: [a.id, b.id], discountKobo: 1_000_000 }, TODAY);
    expect(inv).toMatchObject({
      number: "INV-2026-0001",
      customerName: "The Grill",
      issueDate: TODAY,
      dueDate: "2026-12-11",
      subtotalKobo: 85_000_000 + 42_500_000 + 1_000_000,
      discountKobo: 1_000_000,
      vatKobo: 0,
      totalKobo: 127_500_000,
      balanceKobo: 127_500_000,
      state: "draft",
      status: "draft",
    });
    expect(inv.lines[0].description).toMatch(/^100 birds from B-\d{4}-\d{2} at ₦8,500\.00 a bird \(SO-2026-0001 on /);
    expect(inv.lines[1]).toMatchObject({ description: "Delivery (SO-2026-0001)", amountKobo: 500_000 });
    expect((await listOrders(owner.businessId, { customerId: grill.id })).every((o) => o.status === "invoiced")).toBe(
      true,
    );
    // What they owe now comes from the invoice, not the orders, and isn't counted twice.
    expect(await outstanding(owner.businessId, grill.id)).toBe(127_500_000);
    expect(await refusal(createInvoice(owner, { orderIds: [a.id] }, TODAY))).toMatchObject({ code: "not_delivered" });
  });

  it("never repeats or skips a number, even when two invoices are made at the same moment", async () => {
    const { owner, delivered } = await farm();
    const orders = await Promise.all([1, 2, 3, 4].map(() => delivered(10)));
    const made = await Promise.all(orders.map((o) => createInvoice(owner, { orderIds: [o.id] }, TODAY)));
    expect(made.map((i) => i.number).sort()).toEqual([
      "INV-2026-0001",
      "INV-2026-0002",
      "INV-2026-0003",
      "INV-2026-0004",
    ]);
    // A refused one takes no number.
    expect(await refusal(createInvoice(owner, { orderIds: [orders[0].id] }, TODAY))).toMatchObject({
      code: "not_delivered",
    });
    const next = await createInvoice(owner, { orderIds: [(await delivered(5)).id] }, TODAY);
    expect(next.number).toBe("INV-2026-0005");
  });

  it("adds VAT from Settings, follows the contract's terms, and changing the prefix changes the next number", async () => {
    const { owner, grill, delivered } = await farm();
    await (await getSettings(owner.businessId)).set({ vatEnabled: true, vatRateBps: 750, invoicePrefix: "FWX" }).save();
    await createContract(
      owner,
      {
        customerId: grill.id,
        pricing: "perBird",
        priceKobo: 850_000,
        deliveryEvery: "weekly",
        termsDays: 30,
        startDate: "2026-11-01",
        endDate: "2027-10-31",
        activate: true,
      },
      TODAY,
    );
    const inv = await createInvoice(owner, { orderIds: [(await delivered(10)).id] }, TODAY);
    expect(inv).toMatchObject({ number: "FWX-2026-0001", dueDate: "2026-12-27", vatRateBps: 750 });
    expect(inv.vatKobo).toBe(vatOn(9_000_000, 750));
    expect(inv.totalKobo).toBe(9_000_000 + 675_000);
  });

  it("changes a draft, sends it as a PDF by email, and keeps a sent one as the customer has it", async () => {
    const { owner, delivered } = await farm();
    const inv = await createInvoice(owner, { orderIds: [(await delivered(10)).id] }, TODAY);
    const changed = await updateInvoice(
      owner,
      inv.id,
      { discountKobo: 500_000, dueDate: "2026-12-31", notes: "Thanks" },
      inv.version,
      TODAY,
    );
    expect(changed).toMatchObject({
      discountKobo: 500_000,
      totalKobo: 8_500_000,
      dueDate: "2026-12-31",
      notes: "Thanks",
    });
    expect(await refusal(updateInvoice(owner, inv.id, {}, inv.version, TODAY))).toMatchObject({ code: "stale" });
    expect(await refusal(updateInvoice(owner, inv.id, { discountKobo: -1 }, changed.version, TODAY))).toMatchObject({
      field: "discountKobo",
    });
    expect(
      await refusal(updateInvoice(owner, inv.id, { dueDate: "2026-01-01" }, changed.version, TODAY)),
    ).toMatchObject({ field: "dueDate" });

    const sent = await sendInvoice(owner, inv.id, "https://app.fowlex.com", TODAY);
    expect(sent).toMatchObject({ state: "sent", status: "sent", sentTo: "orders@grill.ng" });
    const mail = outbox().at(-1)!;
    expect(mail).toMatchObject({
      to: "orders@grill.ng",
      subject: "Invoice INV-2026-0001 from Fowlex Farms: ₦85,000.00",
    });
    expect(mail.attachments?.[0].filename).toBe("Invoice INV-2026-0001.pdf");
    expect(Buffer.from(mail.attachments![0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(await refusal(updateInvoice(owner, inv.id, {}, sent.version, TODAY))).toMatchObject({ code: "not_draft" });
    // A day past due, it's overdue.
    expect((await getInvoice(owner.businessId, inv.id, "2027-01-01"))?.status).toBe("overdue");
  });

  it("bills in the business's own name: its email and PDF never say Fowlex Farms, and carry the quiet foot", async () => {
    const { owner, delivered } = await farm({ name: "Green Acres" });
    const inv = await createInvoice(owner, { orderIds: [(await delivered(10)).id] }, TODAY);
    await sendInvoice(owner, inv.id, "https://app.fowlex.com", TODAY);
    const mail = outbox().at(-1)!;
    expect(mail.subject).toMatch(/^Invoice INV-2026-0001 from Green Acres: ₦/);
    for (const body of [mail.html!, mail.text]) {
      expect(body).toContain("Green Acres");
      expect(body).not.toContain("Fowlex Farms");
    }
    expect(mail.html).toContain('Sent with <a href="https://fowlex.com"');
    expect(mail.text).toContain("Sent with Fowlex: https://fowlex.com");
    const { PDFDocument } = await import("pdf-lib");
    const pdf = await PDFDocument.load(Buffer.from(mail.attachments![0].content, "base64"));
    expect(pdf.getAuthor()).toBe("Green Acres");
    expect((await PDFDocument.load((await invoicePdf(owner.businessId, inv.id, TODAY)).bytes)).getAuthor()).toBe(
      "Green Acres",
    );
  });

  it("bills in the business's own colours: its email and PDF carry them with text that reads; others keep theirs", async () => {
    const sendAndDraw = async (name: string, colours: Record<string, string> | null) => {
      const { owner, delivered } = await farm({ name });
      if (colours) await updateBrand(owner, colours);
      const inv = await createInvoice(owner, { orderIds: [(await delivered(10)).id] }, TODAY);
      await sendInvoice(owner, inv.id, "https://app.fowlex.com", TODAY);
      const html = outbox().at(-1)!.html!;
      return { html, pdf: await coloursOf((await invoicePdf(owner.businessId, inv.id, TODAY)).bytes) };
    };
    const green = await sendAndDraw("Green Acres", { primary: "#1F6F43" });
    const navy = await sendAndDraw("Harbour Birds", { primary: "#1D3F6E", accent: "#E4572E" });
    const plain = await sendAndDraw("Plain Farms", null);

    // A deep green: the band and the button in it, white text on the button.
    expect(green.html).toContain("background:#1F6F43;");
    expect(green.html).toContain('bgcolor="#1F6F43"');
    expect(green.html).toMatch(/fillcolor="#1F6F43"><w:anchorlock\/><center style="color:#FFFFFF;/);
    expect(green.html).not.toContain("#BA2234");
    expect(green.pdf).toContain("#1F6F43");
    expect(green.pdf).toContain("#FFFFFF");
    expect(green.pdf).not.toContain("#BA2234");
    // A second business keeps its own.
    expect(navy.html).toContain('bgcolor="#1D3F6E"');
    expect(navy.html).not.toContain("#1F6F43");
    expect(navy.pdf).toContain("#1D3F6E");
    expect(navy.pdf).not.toContain("#1F6F43");
    // None set: Fowlex's red band and charcoal button, exactly as before.
    expect(plain.html).toContain("background:#BA2234;");
    expect(plain.html).toContain('bgcolor="#0E212A"');
    expect(plain.html).toContain(".fx-card .fx-btn{background:#EDE8DF!important;}");
    expect(plain.pdf).toContain("#BA2234");
    expect(plain.pdf).toContain("#0E212A");
  });

  it("voids one made in error: the number stays, the reason is kept and the orders can be billed again", async () => {
    const { owner, delivered } = await farm();
    const order = await delivered(10);
    const inv = await createInvoice(owner, { orderIds: [order.id] }, TODAY);
    expect(await refusal(voidInvoice(owner, inv.id, " ", TODAY))).toMatchObject({ field: "voidReason" });
    const voided = await voidInvoice(owner, inv.id, "Wrong customer", TODAY);
    expect(voided).toMatchObject({ state: "void", status: "void", balanceKobo: 0, voidReason: "Wrong customer" });
    expect(await refusal(voidInvoice(owner, inv.id, "again", TODAY))).toMatchObject({ code: "void" });
    expect(await refusal(sendInvoice(owner, inv.id, "", TODAY))).toMatchObject({ code: "void" });
    const again = await createInvoice(owner, { orderIds: [order.id] }, TODAY);
    expect(again.number).toBe("INV-2026-0002");
    expect((await listInvoices(owner.businessId)).map((i) => i.number)).toEqual(["INV-2026-0002", "INV-2026-0001"]);
    expect((await invoicePdf(owner.businessId, inv.id, TODAY)).filename).toBe("Invoice INV-2026-0001.pdf");
    await InvoiceModel.updateOne({ _id: again.id }, { $set: { paidKobo: 100 } });
    expect(await refusal(voidInvoice(owner, again.id, "x", TODAY))).toMatchObject({ code: "has_payments" });
  });

  it("refuses what can't be billed: no orders, orders still to deliver, two customers, a big discount, no email", async () => {
    const { owner, batch, delivered } = await farm({ email: "" });
    const other = await createCustomer(owner, { name: "Suya Spot", type: "restaurant" });
    expect(await refusal(createInvoice(owner, { orderIds: [] }, TODAY))).toMatchObject({ field: "orderIds" });
    expect(await refusal(createInvoice(owner, { orderIds: [String(oid())] }, TODAY))).toMatchObject({ status: 404 });
    const pending = await createOrder(owner, {
      customerId: other.id,
      deliveryDate: TODAY,
      lines: [{ batchId: batch.id, birds: 1, weightGrams: 0, priceKobo: 1, pricing: "perBird" }],
    });
    expect(await refusal(createInvoice(owner, { orderIds: [pending.id] }, TODAY))).toMatchObject({
      code: "not_delivered",
    });
    const [a, b] = [await delivered(5), await delivered(5, other.id)];
    expect(await refusal(createInvoice(owner, { orderIds: [a.id, b.id] }, TODAY))).toMatchObject({ field: "orderIds" });
    expect(await refusal(createInvoice(owner, { orderIds: [a.id], discountKobo: 999_999_999 }, TODAY))).toMatchObject({
      field: "discountKobo",
    });
    expect(await refusal(createInvoice(owner, { orderIds: [a.id], issueDate: "2030-01-01" }, TODAY))).toMatchObject({
      field: "issueDate",
    });
    const inv = await createInvoice(owner, { orderIds: [a.id] }, TODAY);
    expect(await refusal(sendInvoice(owner, inv.id, "", TODAY))).toMatchObject({ code: "no_email" });
    expect(await getInvoice(owner.businessId, "nope")).toBeNull();
    expect(await listInvoices(owner.businessId, { customerId: "nope" })).toEqual([]);
    expect(await refusal(invoicePdf(owner.businessId, String(oid())))).toMatchObject({ status: 404 });
  });
});

describe("invoice PDFs and edge cases", () => {
  it("draws VAT, payments, the bank to pay and a second page for a long invoice", async () => {
    const { owner, batch, grill } = await farm();
    await (
      await getSettings(owner.businessId)
    )
      .set({
        vatEnabled: true,
        vatRateBps: 750,
        bankName: "GTBank",
        accountNumber: "0123456789",
        accountName: "Fowlex Farms",
      })
      .save();
    const ids: string[] = [];
    for (const n of [1, 2]) {
      const order = await createOrder(owner, {
        customerId: grill.id,
        deliveryDate: TODAY,
        lines: Array.from({ length: 20 }, () => ({
          batchId: batch.id,
          birds: 5 * n,
          weightGrams: 11_000,
          priceKobo: 320_000,
          pricing: "perKg",
        })),
        deliveryKobo: 500_000,
        confirm: true,
      });
      ids.push((await deliverOrder(owner, order.id, { confirm: true }, order.version, TODAY)).id);
    }
    const inv = await createInvoice(owner, { orderIds: ids, notes: "  Thank you  " }, TODAY);
    expect(inv.notes).toBe("Thank you");
    expect(inv.lines[0].description).toMatch(/, 11 kg at ₦3,200\.00 a kg/);
    await InvoiceModel.updateOne({ _id: inv.id }, { $set: { paidKobo: 1_000_000 } });
    const { bytes } = await invoicePdf(owner.businessId, inv.id, TODAY);
    const { PDFDocument } = await import("pdf-lib");
    // Rows wrap rather than cut a long line short: 42 lines take three pages.
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3);
    await sendInvoice(owner, inv.id, "https://app.fowlex.com", TODAY);
    const again = await sendInvoice(owner, inv.id, "https://app.fowlex.com", TODAY);
    expect(again.state).toBe("sent");
    expect(outbox().at(-1)?.text).toContain(
      "Or pay by bank transfer\nFowlex Farms, GTBank 0123456789, with INV-2026-0001 as the reference.",
    );
  });

  it("refuses bad input and unknown invoices", async () => {
    const { owner, delivered } = await farm();
    const order = await delivered(5);
    expect(await refusal(createInvoice(owner, { orderIds: [order.id], discountKobo: "5" }, TODAY))).toMatchObject({
      field: "discountKobo",
    });
    expect(await refusal(createInvoice(owner, { orderIds: "x" }, TODAY))).toMatchObject({ field: "orderIds" });
    const inv = await createInvoice(owner, { orderIds: [order.id] }, TODAY);
    expect(await refusal(voidInvoice(owner, inv.id, 7, TODAY))).toMatchObject({ field: "voidReason" });
    expect(await refusal(voidInvoice(owner, "nope", "x", TODAY))).toMatchObject({ status: 404 });
    expect(await refusal(updateInvoice(owner, String(oid()), {}, 0, TODAY))).toMatchObject({ status: 404 });
  });
});

describe("invoice rules", () => {
  it("works out status from payments and the due date", () => {
    const i = { state: "sent" as const, totalKobo: 100, paidKobo: 0, dueDate: TODAY };
    expect(invoiceStatus(i, TODAY)).toBe("sent");
    expect(invoiceStatus({ ...i, paidKobo: 40 }, TODAY)).toBe("part-paid");
    expect(invoiceStatus({ ...i, paidKobo: 100 }, "2030-01-01")).toBe("paid");
    expect(invoiceStatus(i, "2026-11-28")).toBe("overdue");
    expect(invoiceStatus({ ...i, state: "draft" }, "2030-01-01")).toBe("draft");
    expect(invoiceStatus({ ...i, state: "draft", paidKobo: 10 }, TODAY)).toBe("part-paid");
    expect(invoiceStatus({ ...i, state: "void" }, TODAY)).toBe("void");
    expect(invoiceTotals([{ amountKobo: 1000 }], 100, 750)).toEqual({
      subtotalKobo: 1000,
      discountKobo: 100,
      vatKobo: 68,
      totalKobo: 968,
    });
    expect(invoiceTotals([{ amountKobo: 50 }], 100, null).totalKobo).toBe(0);
  });
});

describe("invoice pages", () => {
  /** Five invoices: overdue, paid, a draft, void (The Grill's), and part paid (Mama Put's), two issued long ago. */
  async function five() {
    const f = await farm();
    const { owner, grill, delivered } = f;
    const put = await createCustomer(owner, { name: "Mama Put", type: "lounge", email: "put@f.ng", termsDays: 7 });
    const bill = async (customerId = grill.id) =>
      createInvoice(owner, { orderIds: [(await delivered(10, customerId)).id] }, TODAY);
    const overdue = await bill();
    const paid = await bill();
    const draft = await bill();
    const voided = await bill();
    const part = await bill(put.id);
    for (const i of [overdue, paid, part]) await sendInvoice(owner, i.id, "https://app.fowlex.com", TODAY);
    await voidInvoice(owner, voided.id, "Mistake", TODAY);
    await InvoiceModel.updateOne({ _id: overdue.id }, { dueDate: "2026-11-01", issueDate: "2026-01-05" });
    await InvoiceModel.updateOne({ _id: paid.id }, { paidKobo: paid.totalKobo });
    await InvoiceModel.updateOne({ _id: part.id }, { paidKobo: 10_000 });
    await InvoiceModel.updateOne({ _id: voided.id }, { issueDate: "2026-01-06" });
    return { ...f, put, overdue, paid, draft, voided, part };
  }
  const ALL = { page: 1, size: 50 };
  const numbers = (p: { rows: { number: string }[] }) => p.rows.map((r) => r.number);

  it("pages newest first with the total, and each filter matches what the invoice's status says", async () => {
    const { owner, overdue, paid, draft, voided, part } = await five();
    const all = await pageInvoices(owner.businessId, {}, ALL, TODAY);
    expect(all.total).toBe(5);
    expect(numbers(all)).toEqual([part, draft, paid, voided, overdue].map((i) => i.number));
    const second = await pageInvoices(owner.businessId, {}, { page: 2, size: 2 }, TODAY);
    expect(second).toMatchObject({ total: 5, page: 2, size: 2 });
    expect(numbers(second)).toEqual([paid.number, voided.number]);

    const every = await listInvoices(owner.businessId, { today: TODAY });
    const shows = {
      unpaid: (s: string) => s !== "paid" && s !== "void",
      overdue: (s: string) => s === "overdue",
      paid: (s: string) => s === "paid",
      draft: (s: string) => s === "draft",
      void: (s: string) => s === "void",
    };
    for (const [show, matches] of Object.entries(shows)) {
      const page = await pageInvoices(owner.businessId, { show: show as keyof typeof shows }, ALL, TODAY);
      const expected = every.filter((i) => matches(i.status)).map((i) => i.number);
      expect(numbers(page).sort(), show).toEqual(expected.sort());
      expect(expected.length, show).toBeGreaterThan(0);
    }
  });

  it("sorts every invoice by a column either way, ties by id, so pages never repeat or skip one", async () => {
    const { owner } = await five();
    const every = await InvoiceModel.find({ businessId: owner.businessId }).lean();
    const field = { number: "number", issued: "issueDate", due: "dueDate", total: "totalKobo", paid: "paidKobo" };
    for (const sort of INVOICE_SORTS)
      for (const dir of [1, -1] as const) {
        const key = field[sort] as keyof (typeof every)[number];
        const expected = [...every]
          .sort((a, b) => {
            const x = a[key] as string | number;
            const y = b[key] as string | number;
            const order = x < y ? -1 : x > y ? 1 : String(a._id).localeCompare(String(b._id));
            return order * dir;
          })
          .map((i) => i.number);
        const whole = await pageInvoices(owner.businessId, { sort: { sort, dir } }, ALL, TODAY);
        expect(numbers(whole), `${sort} ${dir}`).toEqual(expected);
        const paged: string[] = [];
        for (const page of [1, 2, 3])
          paged.push(
            ...numbers(await pageInvoices(owner.businessId, { sort: { sort, dir } }, { page, size: 2 }, TODAY)),
          );
        expect(paged, `${sort} ${dir} in pages`).toEqual(expected);
      }
  });

  it("reads every invoice that matches a batch at a time, for the CSV", async () => {
    const { owner, overdue, draft, part } = await five();
    const read = await invoiceBatches(owner.businessId, { show: "unpaid", sort: { sort: "due", dir: 1 } }, TODAY);
    const first = await read({ page: 1, size: 2 });
    const second = await read({ page: 2, size: 2 });
    const unpaid = await InvoiceModel.find({ _id: { $in: [overdue.id, draft.id, part.id] } })
      .sort({ dueDate: 1, _id: 1 })
      .lean();
    expect(first).toHaveLength(2);
    expect([...first, ...second].map((i) => i.number)).toEqual(unpaid.map((i) => i.number));
    expect(unpaid[0].number).toBe(overdue.number);
    expect(await (await invoiceBatches(owner.businessId, { customerId: "nope" }, TODAY))({ page: 1, size: 2 })).toEqual(
      [],
    );
  });

  it("sums every invoice that matches, not just the page's", async () => {
    const { owner, overdue, paid, draft, part } = await five();
    const page = await pageInvoices(owner.businessId, {}, { page: 1, size: 1 }, TODAY);
    expect(page.rows).toHaveLength(1);
    expect(page.sums).toEqual({
      totalKobo: overdue.totalKobo + paid.totalKobo + draft.totalKobo + part.totalKobo,
      paidKobo: paid.totalKobo + 10_000,
      balanceKobo: overdue.totalKobo + draft.totalKobo + part.totalKobo - 10_000,
    });
    expect(await invoiceSums(owner.businessId, { show: "unpaid", customerId: part.customerId }, TODAY)).toEqual({
      totalKobo: part.totalKobo,
      paidKobo: 10_000,
      balanceKobo: part.totalKobo - 10_000,
    });
  });

  it("keeps the period's invoices and every one still to be paid, whatever its day", async () => {
    const { owner, overdue, voided } = await five();
    const period = await pageInvoices(owner.businessId, { from: "2026-11-01", to: "2026-11-30" }, ALL, TODAY);
    // The overdue one was issued in January but is still owed; the void one from January isn't listed.
    expect(numbers(period)).toContain(overdue.number);
    expect(numbers(period)).not.toContain(voided.number);
    expect(period.total).toBe(4);
    const january = await pageInvoices(owner.businessId, { from: "2026-01-01", to: "2026-01-31" }, ALL, TODAY);
    expect(numbers(january).sort()).toEqual([overdue.number, voided.number, "INV-2026-0003", "INV-2026-0005"].sort());
  });

  it("finds by customer, by the customer's name or number, and by farm", async () => {
    const { owner, put, part, overdue, batch } = await five();
    expect(numbers(await pageInvoices(owner.businessId, { customerId: put.id }, ALL, TODAY))).toEqual([part.number]);
    expect(numbers(await pageInvoices(owner.businessId, { q: "mama" }, ALL, TODAY))).toEqual([part.number]);
    expect(numbers(await pageInvoices(owner.businessId, { q: ` ${overdue.number} ` }, ALL, TODAY))).toEqual([
      overdue.number,
    ]);
    expect((await pageInvoices(owner.businessId, { q: "(.*" }, ALL, TODAY)).total).toBe(0);
    const farmId = String((await BatchModel.findById(batch.id).lean())!.farmId);
    expect((await pageInvoices(owner.businessId, { farmId }, ALL, TODAY)).total).toBe(5);
    expect((await pageInvoices(owner.businessId, { farmId: String(oid()) }, ALL, TODAY)).total).toBe(0);
  });

  it("finds nothing for an id that can't be, and says whether there are any at all", async () => {
    const { owner, put } = await five();
    const none = { rows: [], total: 0, page: 1, size: 50, sums: { totalKobo: 0, paidKobo: 0, balanceKobo: 0 } };
    expect(await pageInvoices(owner.businessId, { customerId: "nope" }, ALL, TODAY)).toEqual(none);
    expect(await pageInvoices(owner.businessId, { farmId: "nope" }, ALL, TODAY)).toEqual(none);
    expect(await invoiceSums(owner.businessId, { customerId: "nope" })).toEqual(none.sums);
    expect(await invoiceSums(owner.businessId, { customerId: String(oid()) })).toEqual(none.sums);
    expect(await hasInvoices(owner.businessId)).toBe(true);
    expect(await hasInvoices(owner.businessId, put.id)).toBe(true);
    expect(await hasInvoices(owner.businessId, String(oid()))).toBe(false);
    expect(await hasInvoices(owner.businessId, "nope")).toBe(false);
  });

  it("opens the first page of 10,000 invoices in under a second", async () => {
    const businessId = oid();
    const customerId = oid();
    await InvoiceModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => {
        const day = `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`;
        return {
          businessId,
          customerId,
          number: `INV-${String(i).padStart(5, "0")}`,
          orderIds: [],
          lines: [],
          issueDate: day,
          dueDate: day,
          subtotalKobo: 100_000,
          discountKobo: 0,
          vatRateBps: null,
          vatKobo: 0,
          totalKobo: 100_000,
          paidKobo: i % 3 ? 0 : 100_000,
          notes: "",
          state: i % 7 ? "sent" : "draft",
          sentAt: null,
          sentTo: "",
          voidReason: "",
          remindersSent: 0,
          payToken: null,
          deletedAt: null,
          __v: 0,
        };
      }),
    );
    await InvoiceModel.syncIndexes();
    const started = performance.now();
    const page = await pageInvoices(String(businessId), { from: "2026-12-01", to: "2026-12-31" }, ALL, TODAY);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page.rows).toHaveLength(50);
    expect(page.total).toBeGreaterThan(6000);
    expect(page.rows[0].issueDate).toBe("2026-12-28");
  }, 60_000);
});
