import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as paymentsCsv } from "./invoices/[id]/payments/csv/route";
import { GET as listPayments } from "./invoices/[id]/payments/route";
import { GET as invoicesCsv } from "./invoices/csv/route";
import { GET as listInvoices } from "./invoices/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
});
afterEach(() => vi.useRealTimers());

const BASE = "https://app.fowlex.com";
const get = (path: string) => new Request(`${BASE}${path}`);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
/** The file as sent, its byte-order mark dropped. */
const linesOf = async (response: Response) => (await response.text()).replace(/^﻿/, "").trimEnd().split("\r\n");

async function signIn(role: "owner" | "staff" = "owner") {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const user = await makeMember({ farmId: f._id, email: `${role}@fowlex.com`, name: "Ada", role });
  session.user = {
    id: user.id,
    accountId: String(user.accountId),
    access: { allFarms: true, farmIds: [] },
    businessId: String(f.businessId),
    farmId: String(f._id),
    name: user.name,
    email: user.email,
    role,
  };
  return session.user;
}

/** 130 sent invoices to Mama Put in November: the even ones paid, totals ₦1,000 up by ₦10. */
async function invoices(businessId: string) {
  const customer = await CustomerModel.create({ businessId, name: "Mama Put", type: "lounge", termsDays: 7 });
  const docs = Array.from({ length: 130 }, (_, i) => ({
    businessId: new Types.ObjectId(businessId),
    number: `INV-2026-${String(i + 1).padStart(4, "0")}`,
    customerId: customer._id,
    orderIds: [],
    lines: [],
    issueDate: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`,
    dueDate: `2026-12-${String((i % 28) + 1).padStart(2, "0")}`,
    subtotalKobo: 100_000 + i * 1_000,
    discountKobo: 0,
    vatRateBps: null,
    vatKobo: 0,
    totalKobo: 100_000 + i * 1_000,
    paidKobo: i % 2 ? 0 : 100_000 + i * 1_000,
    notes: "",
    state: "sent",
    sentAt: new Date("2026-11-01T00:00:00Z"),
    remindersSent: 0,
    payToken: null,
    sentTo: "",
    voidedAt: null,
    voidReason: "",
    deletedAt: null,
    version: 0,
  }));
  await InvoiceModel.collection.insertMany(docs);
  return docs;
}

describe("the invoice list's order", () => {
  it("sorts every invoice by a column on the server, and refuses one it can't sort by, on its field", async () => {
    const me = await signIn();
    await invoices(me.businessId);
    const page = async (query: string) => (await listInvoices(get(`/api/invoices${query}`))).json();
    const high = await page("?sort=total&dir=desc&size=3");
    expect(high.total).toBe(130);
    expect(high.rows.map((i: { totalKobo: number }) => i.totalKobo)).toEqual([229_000, 228_000, 227_000]);
    const low = await page("?sort=total&size=2&page=2");
    expect(low.rows.map((i: { totalKobo: number }) => i.totalKobo)).toEqual([102_000, 103_000]);
    const due = await page("?sort=due&dir=asc&size=1");
    expect(due.rows[0].dueDate).toBe("2026-12-01");
    for (const [query, field] of [
      ["?sort=balance", "sort"],
      ["?sort=customer", "sort"],
      ["?sort=total&dir=sideways", "dir"],
    ]) {
      const refused = await listInvoices(get(`/api/invoices${query}`));
      expect(refused.status, query).toBe(400);
      expect((await refused.json()).error.field, query).toBe(field);
    }
  });
});

describe("the invoice list as a CSV", () => {
  it("downloads every invoice the screen's filters, search and order match, not a page", async () => {
    const me = await signIn();
    await invoices(me.businessId);
    const all = await invoicesCsv(get("/api/invoices/csv"));
    expect(all.status).toBe(200);
    expect(all.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(all.headers.get("Content-Disposition")).toBe('attachment; filename="fowlex-invoices.csv"');
    const lines = await linesOf(all);
    expect(lines[0]).toBe('"Customer","Number","Issued","Due","Total","Paid","To pay","Status"');
    expect(lines).toHaveLength(1 + 130);

    // The screen's address: paid ones, highest first, the view and page it's on ignored.
    const paid = await linesOf(
      await invoicesCsv(get("/api/invoices/csv?view=list&show=paid&sort=total&dir=desc&page=3")),
    );
    expect(paid).toHaveLength(1 + 65);
    expect(paid[1]).toBe('"Mama Put","INV-2026-0129","2026-11-17","2026-12-17",2280,2280,0,"Paid"');
    expect(paid.at(-1)).toContain('"INV-2026-0001"');

    const searched = await linesOf(await invoicesCsv(get("/api/invoices/csv?q=INV-2026-012")));
    expect(
      searched
        .slice(1)
        .map((l) => l.split(",")[1])
        .sort(),
    ).toEqual(Array.from({ length: 10 }, (_, i) => `"INV-2026-${String(120 + i).padStart(4, "0")}"`));

    const refused = await invoicesCsv(get("/api/invoices/csv?sort=balance"));
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.field).toBe("sort");
  });

  it("is for those who read invoices, signed in", async () => {
    expect((await invoicesCsv(get("/api/invoices/csv"))).status).toBe(401);
    await signIn("staff");
    expect((await invoicesCsv(get("/api/invoices/csv"))).status).toBe(403);
  });
});

describe("an invoice's payments", () => {
  async function paid(businessId: string) {
    const [invoice] = await invoices(businessId);
    const stored = await InvoiceModel.findOne({ businessId, number: invoice.number }).lean();
    await PaymentModel.collection.insertMany(
      Array.from({ length: 120 }, (_, i) => ({
        businessId: new Types.ObjectId(businessId),
        invoiceId: stored!._id,
        customerId: stored!.customerId,
        amountKobo: 100 + i,
        method: i % 2 ? "cash" : "pos",
        reference: `ref-${i}`,
        date: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`,
        notes: "",
        deletedAt: null,
        __v: 0,
      })),
    );
    return String(stored!._id);
  }

  it("sort on the server, refusing one they can't sort by", async () => {
    const me = await signIn();
    const id = await paid(me.businessId);
    const page = await (
      await listPayments(get(`/api/invoices/${id}/payments?sort=amount&dir=desc&size=2`), ctx(id))
    ).json();
    expect(page.total).toBe(120);
    expect(page.rows.map((p: { amountKobo: number }) => p.amountKobo)).toEqual([219, 218]);
    const refused = await listPayments(get(`/api/invoices/${id}/payments?sort=reference`), ctx(id));
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.field).toBe("sort");
  });

  it("download as a CSV, every one in the order asked for", async () => {
    const me = await signIn();
    const id = await paid(me.businessId);
    const response = await paymentsCsv(get(`/api/invoices/${id}/payments/csv?sort=amount`), ctx(id));
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="fowlex-payments-INV-2026-0001.csv"',
    );
    const lines = await linesOf(response);
    expect(lines[0]).toBe('"Date","Amount","Method","Reference","Notes"');
    expect(lines).toHaveLength(1 + 120);
    expect(lines[1]).toBe('"2026-11-01",1,"POS","ref-0",""');
    expect(lines.at(-1)).toBe('"2026-11-08",2.19,"Cash","ref-119",""');
    const missing = String(new Types.ObjectId());
    expect((await paymentsCsv(get(`/api/invoices/${missing}/payments/csv`), ctx(missing))).status).toBe(404);
    expect((await paymentsCsv(get(`/api/invoices/${id}/payments/csv?dir=up`), ctx(id))).status).toBe(400);
  });

  it("download only for those who read invoices, signed in", async () => {
    const id = String(new Types.ObjectId());
    expect((await paymentsCsv(get(`/api/invoices/${id}/payments/csv`), ctx(id))).status).toBe(401);
    await signIn("staff");
    expect((await paymentsCsv(get(`/api/invoices/${id}/payments/csv`), ctx(id))).status).toBe(403);
  });
});
