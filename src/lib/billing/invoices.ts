import "server-only";

import type { ClientSession, Types } from "mongoose";

import { ownersOf } from "./dunning";
import type { PaymentDoc } from "./payments";
import { platformSettings } from "./platform";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { appOrigin, sendFowlexTemplate } from "@/lib/emails/send";
import { subscriptionReceipt } from "@/lib/emails/templates";
import { type BillingInvoiceForPdf, billingInvoicePdf } from "@/lib/pdf/billing-invoice";
import { planById } from "@/lib/plans/service";
import { ALL_BUSINESSES, asPlatform, inBusiness } from "@/lib/tenancy/context";
import { type BillingInvoice, BillingInvoiceModel } from "@/models/billing-invoice";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { nextPlatformSequence } from "@/models/counter";
import { UserModel } from "@/models/user";

type InvoiceDoc = BillingInvoice & { _id: Types.ObjectId };

/**
 * Fowlex's invoices and receipts for what businesses pay it (plan step 4.9). Every successful
 * subscription payment gets one, issued in the same transaction that applies the payment
 * (applyPaid): its number is the next in one sequence across Fowlex for the year,
 * `FWX-<year>-<000001>`, taken in that transaction, so a payment that fails to apply gives its
 * number back, and none is skipped or used twice. A period a 100% deal made free gets a ₦0 one, so
 * the deal is on record. A card check (refunded) gets none.
 *
 * After the payment it's emailed to the owners (deliverInvoice), with the PDF in Fowlex's brand;
 * the daily job sends any left behind, and issues one for any successful payment without one.
 */
export const invoiceNumber = (year: string, seq: number) => `FWX-${year}-${String(seq).padStart(6, "0")}`;

/** Issues the invoice for a paid subscription payment, in its transaction; nothing if it has one. */
export async function issueInvoice(payment: PaymentDoc, now: Date, session: ClientSession) {
  if (payment.kind !== "subscription") return null;
  const businessId = payment.businessId;
  const existing = await BillingInvoiceModel.findOne({ paymentId: payment._id, businessId }).session(session).lean();
  if (existing) return existing as InvoiceDoc;
  const [settings, business, owner, plan] = await Promise.all([
    platformSettings(),
    BusinessModel.findOne({ _id: businessId }, { name: 1 }).setOptions(ALL_BUSINESSES).session(session).lean(),
    UserModel.findOne({ businessId, role: "owner", status: "active" }, { email: 1 })
      .sort({ createdAt: 1 })
      .session(session)
      .lean(),
    payment.planId ? planById(payment.planId, session) : null,
  ]);
  const year = lagosToday(now).slice(0, 4);
  const number = invoiceNumber(year, await nextPlatformSequence(`billing-invoice:${year}`, session));
  const [made] = await BillingInvoiceModel.create(
    [
      {
        businessId,
        number,
        paymentId: payment._id,
        reference: payment.reference,
        issuedAt: now,
        paidAt: payment.paidAt ?? now,
        channel: payment.channel,
        seller: { name: settings.companyName, address: settings.address, taxNumber: settings.taxNumber },
        buyer: { name: business?.name ?? "", email: owner?.email ?? "" },
        planName: plan?.name ?? "",
        interval: payment.interval,
        farms: payment.farms,
        periodStart: payment.periodStart,
        periodEnd: payment.periodEnd,
        lines: payment.lines,
        baseKobo: payment.baseKobo,
        discountKobo: payment.discountKobo,
        vatKobo: payment.vatKobo,
        vatRate: payment.vatRate,
        totalKobo: payment.amountKobo,
      },
    ],
    { session },
  );
  return made.toObject() as InvoiceDoc;
}

/** The PDF of one of a business's invoices; a 404 for another business's, or none. */
export async function invoicePdfOf(businessId: string, id: string) {
  await connectDb();
  const invoice = /^[0-9a-f]{24}$/.test(id)
    ? await BillingInvoiceModel.findOne({ _id: id, businessId }).lean<InvoiceDoc>()
    : null;
  if (!invoice) throw new HttpError(404, "not_found", "That invoice isn't one of yours.");
  return billingInvoicePdf(pdfInput(invoice));
}

/** What the PDF reads: the invoice as stored (every field has its schema default). */
const pdfInput = (i: InvoiceDoc) => i as unknown as BillingInvoiceForPdf;

/** The PDF of a payment's invoice, with its number and id; null when it has none. */
export async function pdfOfPayment(businessId: string, paymentId: unknown) {
  await connectDb();
  const invoice = await BillingInvoiceModel.findOne({ paymentId: String(paymentId), businessId }).lean<InvoiceDoc>();
  if (!invoice) return null;
  const { bytes, filename } = await billingInvoicePdf(pdfInput(invoice));
  return { bytes, filename, number: invoice.number, id: String(invoice._id) };
}

/** A business's invoices from Fowlex, newest first, for its billing page. */
export async function invoicesOf(businessId: unknown, limit = 24) {
  await connectDb();
  const rows = await BillingInvoiceModel.find({ businessId: String(businessId) })
    .sort({ issuedAt: -1, _id: -1 })
    .limit(limit)
    .lean<InvoiceDoc[]>();
  return rows.map((i) => ({
    id: String(i._id),
    number: i.number,
    paymentId: String(i.paymentId),
    issuedAt: i.issuedAt.toISOString(),
    totalKobo: i.totalKobo,
  }));
}

/**
 * Emails a payment's invoice to the business's owners, once (claimed first, so two at once send it
 * once); trouble sending leaves it for the daily job. Returns whether it was sent.
 */
export async function deliverInvoice(paymentId: unknown, origin = appOrigin()) {
  await connectDb();
  const claimed = await BillingInvoiceModel.findOneAndUpdate(
    { paymentId: String(paymentId), emailedAt: null },
    { $set: { emailedAt: new Date() } },
    { returnDocument: "after" },
  )
    .setOptions(ALL_BUSINESSES)
    .lean<InvoiceDoc>();
  if (!claimed) return false;
  try {
    const { bytes, filename } = await billingInvoicePdf(pdfInput(claimed));
    const attachments = [{ filename, content: Buffer.from(bytes).toString("base64") }];
    const period =
      claimed.periodStart && claimed.periodEnd
        ? { from: lagosToday(claimed.periodStart), to: lagosToday(claimed.periodEnd) }
        : null;
    for (const owner of await ownersOf(claimed.businessId))
      await sendFowlexTemplate(
        owner.email,
        subscriptionReceipt({
          name: owner.name,
          number: claimed.number,
          amountKobo: claimed.totalKobo,
          plan: claimed.planName,
          period,
          link: `${origin}/settings/billing`,
        }),
        { origin, attachments },
      );
    return true;
  } catch (error) {
    console.error("[billing] emailing invoice", claimed.number, error);
    await BillingInvoiceModel.updateOne(
      { _id: claimed._id, businessId: claimed.businessId },
      { $set: { emailedAt: null } },
    );
    return false;
  }
}

/**
 * Daily (runBilling): an invoice for any successful subscription payment without one (none should
 * be: a safety net), and any invoice not yet emailed sent. Returns how many were sent.
 */
export async function catchUpInvoices(now = new Date(), origin = appOrigin()) {
  const [paid, unsent] = await asPlatform(async () => {
    await connectDb();
    const invoiced = await BillingInvoiceModel.distinct("paymentId");
    return Promise.all([
      BillingPaymentModel.find({ kind: "subscription", status: "success", _id: { $nin: invoiced } }).lean<
        PaymentDoc[]
      >(),
      BillingInvoiceModel.find({ emailedAt: null }, { paymentId: 1, businessId: 1 }).lean(),
    ]);
  });
  for (const payment of paid)
    await inBusiness(payment.businessId, () => withTransaction((session) => issueInvoice(payment, now, session))).catch(
      (error) => console.error("[billing] issuing invoice", payment.reference, error),
    );
  let sent = 0;
  const toSend = [...unsent.map((i) => i.paymentId), ...paid.map((p) => p._id)];
  for (const paymentId of toSend) if (await deliverInvoice(paymentId, origin)) sent++;
  return sent;
}
