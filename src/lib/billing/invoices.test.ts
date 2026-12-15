import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startCheckout } from "./checkout";
import { catchUpInvoices, deliverInvoice, invoiceNumber, invoicePdfOf, invoicesOf, issueInvoice } from "./invoices";
import { type PaymentDoc, settleBillingPayment } from "./payments";
import { runBilling } from "./renewals";
import { GET as download } from "@/app/api/billing/invoices/[id]/pdf/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { withTransaction } from "@/lib/db";
import { outbox } from "@/lib/email";
import { asPlatform } from "@/lib/tenancy/context";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { naira } from "@/lib/pdf";
import { billingInvoicePdf } from "@/lib/pdf/billing-invoice";
import { currentPlan } from "@/lib/plans/service";
import { BillingInvoiceModel } from "@/models/billing-invoice";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const APP = "https://app.fowlex.com";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  session.user = null;
});
beforeEach(async () => {
  await plansMigration.up({ dryRun: false, log: () => {} });
  await PlatformSettingsModel.create({
    key: "platform",
    companyName: "Fowlex Technologies Ltd",
    address: "12 Admiralty Way, Lekki, Lagos",
    taxNumber: "TIN-1234567",
  });
  outbox().length = 0;
});

/** Ada's business on `plan`, monthly, its period ending 15 March 2027, with a card. */
async function paying(plan = "growth", farms = 2) {
  const ada = actor({ email: `ada+${new Types.ObjectId()}@f.com` });
  await seatMember(ada);
  const p = (await currentPlan(plan))!;
  const end = new Date("2027-03-15T05:00:00Z");
  await SubscriptionModel.create({
    businessId: ada.businessId,
    planId: p.id,
    interval: "monthly",
    farmsPaidFor: farms,
    status: "active",
    currentPeriodStart: new Date("2027-02-15T05:00:00Z"),
    currentPeriodEnd: end,
    nextChargeAt: end,
    authorizationCode: "AUTH_abc123",
    card: { last4: "4081", brand: "visa", email: ada.email },
  });
  await BusinessModel.updateOne({ _id: ada.businessId }, { planId: p.id, name: "Harbour Birds" });
  return ada;
}

describe("Fowlex's invoices and receipts", () => {
  it("each paid charge has exactly one invoice number, and its PDF total is what was charged", async () => {
    mockPaystack({ paidAt: "2027-03-15T06:00:00.000Z" });
    const one = await paying("growth", 2);
    const two = await paying("starter", 1);
    const free = await paying("starter", 1);
    await DealModel.create({
      businessId: free.businessId,
      kind: "percent",
      value: 100,
      startsAt: new Date("2027-01-01T00:00:00Z"),
      reason: "On Fowlex before billing started",
    });
    const now = new Date("2027-03-15T05:30:00Z");
    await runBilling(now, APP);
    await runBilling(now, APP);
    // A new business pays at checkout, settled twice (the webhook and the owner's return).
    const fresh = actor({ email: "new@f.com" });
    await seatMember(fresh);
    await BusinessModel.updateOne({ _id: fresh.businessId }, { name: "Harbour Birds" });
    const { reference } = await startCheckout(fresh, { plan: "growth", interval: "monthly", farms: 3 }, APP);
    await settleBillingPayment(reference!, now);
    await settleBillingPayment(reference!, now);

    const paid = await asPlatform(() => BillingPaymentModel.find({ status: "success" }).lean<PaymentDoc[]>());
    expect(paid).toHaveLength(4);
    const invoices = await asPlatform(() => BillingInvoiceModel.find({}).sort({ number: 1 }).lean());
    expect(invoices).toHaveLength(4);
    // One each, numbered in one sequence with no gaps.
    expect(new Set(invoices.map((i) => String(i.paymentId)))).toEqual(new Set(paid.map((p) => String(p._id))));
    expect(invoices.map((i) => i.number)).toEqual([1, 2, 3, 4].map((n) => invoiceNumber("2027", n)));
    expect(invoiceNumber("2027", 4)).toBe("FWX-2027-000004");

    for (const payment of paid) {
      const invoice = invoices.find((i) => String(i.paymentId) === String(payment._id))!;
      expect(invoice.totalKobo).toBe(payment.amountKobo);
      const pdf = await invoicePdfOf(String(payment.businessId), String(invoice._id));
      expect(pdf.text).toContain(`Total\n${naira(payment.amountKobo)}`);
      expect(pdf.text).toContain(naira(payment.vatKobo));
      expect(pdf.text).toContain("Fowlex Technologies Ltd");
      expect(pdf.text).toContain("Tax number TIN-1234567");
      expect(pdf.text).toContain("Harbour Birds");
      expect(pdf.filename).toBe(`Fowlex invoice ${invoice.number}.pdf`);
    }
    // Growth, 2 farms: ₦60,000 + VAT 7.5%.
    const growth = invoices.find((i) => String(i.businessId) === one.businessId && i.totalKobo === 6_450_000)!;
    const growthPdf = await invoicePdfOf(one.businessId, String(growth._id));
    expect(growthPdf.text).toContain("VAT 7.5%\n₦4,500.00");
    expect(growthPdf.text).toContain("Growth, monthly\n₦60,000.00");
    // A 100% deal: a ₦0 invoice, showing the deal.
    const zero = invoices.find((i) => String(i.businessId) === free.businessId)!;
    expect(zero.totalKobo).toBe(0);
    const zeroPdf = await invoicePdfOf(free.businessId, String(zero._id));
    expect(zeroPdf.text).toContain("Deal: 100% off");
    expect(zeroPdf.text).toContain("Nothing to pay: your deal covers it");

    // Emailed once each, from Fowlex, with the PDF.
    const receipts = outbox().filter((m) => m.subject.startsWith("Your Fowlex receipt"));
    expect(receipts).toHaveLength(4);
    const toTwo = receipts.find((m) => m.to === two.email)!;
    expect(toTwo.attachments?.[0].filename).toMatch(/^Fowlex invoice FWX-2027-00000\d\.pdf$/);
    expect(toTwo.text).toContain("₦26,875.00 for Fowlex Starter, for 15 March 2027 to 15 April 2027");
    expect(outbox().find((m) => m.to === free.email && m.subject.startsWith("Your Fowlex receipt"))!.text).toContain(
      "so there was nothing to pay",
    );
    expect(await catchUpInvoices(now, APP)).toBe(0);
    expect(await invoicesOf(one.businessId)).toHaveLength(1);
    expect(await invoicesOf(fresh.businessId)).toHaveLength(1);
  });

  it("a number taken in a transaction that fails is given back: no gaps", async () => {
    mockPaystack();
    const ada = await paying();
    const make = (reference: string) =>
      BillingPaymentModel.create({
        businessId: ada.businessId,
        reference,
        status: "success",
        amountKobo: 100,
        paidAt: new Date("2027-03-01T10:00:00Z"),
      }).then((p) => p.toObject() as PaymentDoc);
    const first = await make("bill_a");
    const now = new Date("2027-03-01T10:00:00Z");
    await expect(
      withTransaction(async (s) => {
        await issueInvoice(first, now, s);
        throw new Error("Applying it failed");
      }),
    ).rejects.toThrow("Applying it failed");
    expect(await BillingInvoiceModel.countDocuments({ businessId: ada.businessId })).toBe(0);
    const issued = await withTransaction((s) => issueInvoice(first, now, s));
    expect(issued!.number).toBe("FWX-2027-000001");
    // Again for the same payment: the same invoice, no new number.
    expect((await withTransaction((s) => issueInvoice(first, now, s)))!.number).toBe("FWX-2027-000001");
    // A card check gets none.
    expect(await withTransaction((s) => issueInvoice({ ...first, kind: "card_check" }, now, s))).toBeNull();
  });

  it("the daily job issues any missing one and sends any left behind", async () => {
    mockPaystack();
    const ada = await paying();
    const orphan = await BillingPaymentModel.create({
      businessId: ada.businessId,
      reference: "bill_orphan",
      status: "success",
      amountKobo: 2_687_500,
      vatKobo: 187_500,
      lines: [{ label: "Starter, monthly", amount: 2_500_000 }],
    });
    // The email service down: it stays to be sent.
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 500 })),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await catchUpInvoices(new Date("2027-03-02T05:30:00Z"), APP)).toBe(0);
    const invoice = (await BillingInvoiceModel.findOne({ paymentId: orphan._id }).lean())!;
    expect(invoice).toMatchObject({ emailedAt: null, totalKobo: 2_687_500, planName: "" });
    expect(log).toHaveBeenCalledWith("[billing] emailing invoice", invoice.number, expect.anything());
    vi.unstubAllEnvs();
    expect(await catchUpInvoices(new Date("2027-03-03T05:30:00Z"), APP)).toBe(1);
    expect(await deliverInvoice(orphan._id, APP)).toBe(false);
    // One that can't be issued is logged, and tried again the next day.
    await BillingPaymentModel.create({ businessId: ada.businessId, reference: "bill_lost", status: "success" });
    vi.spyOn(BillingInvoiceModel, "create").mockRejectedValueOnce(new Error("Database down"));
    await catchUpInvoices(new Date("2027-03-04T05:30:00Z"), APP);
    expect(log).toHaveBeenCalledWith("[billing] issuing invoice", "bill_lost", expect.anything());
  });

  it("the owner downloads their own, never another business's", async () => {
    mockPaystack();
    const ada = await paying();
    const other = await paying();
    await runBilling(new Date("2027-03-15T05:30:00Z"), APP);
    const mine = (await invoicesOf(ada.businessId))[0];
    const theirs = (await invoicesOf(other.businessId))[0];
    const get = (id: string) =>
      download(new Request(`${APP}/api/billing/invoices/${id}/pdf`), { params: Promise.resolve({ id }) });
    session.user = ada;
    const res = await get(mine.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain(`Fowlex invoice ${mine.number}.pdf`);
    expect((await get(theirs.id)).status).toBe(404);
    expect((await get("nonsense")).status).toBe(404);
  });

  it("the PDF reads without a tax number, period or channel it knows", async () => {
    const pdf = await billingInvoicePdf({
      number: "FWX-2027-000009",
      reference: "bill_x",
      issuedAt: new Date("2027-03-01T10:00:00Z"),
      paidAt: null,
      channel: "mobile_money",
      seller: { name: "Fowlex", address: "", taxNumber: "" },
      buyer: { name: "Harbour Birds", email: "" },
      planName: "Starter",
      interval: "monthly",
      farms: 1,
      periodStart: null,
      periodEnd: null,
      lines: [],
      baseKobo: 2_500_000,
      discountKobo: 0,
      vatKobo: 0,
      vatRate: 0,
      totalKobo: 2_500_000,
    });
    expect(pdf.text).not.toContain("Tax number");
    expect(pdf.text).toContain("Fowlex Starter, monthly");
    expect(pdf.text).toContain("by Paystack");
    expect(pdf.text).toContain("VAT\n₦0.00");
  });
});
