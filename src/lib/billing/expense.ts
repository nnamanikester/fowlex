import "server-only";

import type { Types } from "mongoose";

import { deliverInvoice, pdfOfPayment } from "./invoices";
import type { PaymentDoc } from "./payments";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin } from "@/lib/emails/send";
import { formatNaira } from "@/lib/money";
import { asPlatform, inBusiness } from "@/lib/tenancy/context";
import { storeUpload } from "@/lib/uploads";
import { BillingPaymentModel } from "@/models/billing-payment";
import { nextSequence } from "@/models/counter";
import { ExpenseModel } from "@/models/expense";
import { ExpenseCategoryModel } from "@/models/expense-category";

/**
 * What a business pays Fowlex is one of its own costs (plan step 4.10): each successful
 * subscription payment with something to pay is booked as an expense of the whole business (no
 * farm: shared across its farms), paid, in "Software subscription" (made the first time), for the
 * amount charged with VAT, with Fowlex's receipt attached. It's linked to its payment
 * (`source: { kind: "subscription", id }`, unique), so it's booked once however often this runs.
 * A period a deal made free books nothing.
 *
 * The owner can change it like other expenses (its category, the farm it's charged to, notes);
 * the link stays.
 */
export const SUBSCRIPTION_CATEGORY = { key: "software-subscription", name: "Software subscription" };

/** The business's "Software subscription" category (any it named so), made if it has none. */
export async function subscriptionCategory(businessId: unknown) {
  const id = String(businessId);
  const named = await ExpenseCategoryModel.findOne(
    { businessId: id, nameKey: "software subscription" },
    { key: 1 },
  ).lean();
  if (named) return named.key;
  try {
    await ExpenseCategoryModel.create({
      businessId: id,
      createdBy: null,
      key: SUBSCRIPTION_CATEGORY.key,
      name: SUBSCRIPTION_CATEGORY.name,
      nameKey: SUBSCRIPTION_CATEGORY.name.toLowerCase(),
    });
  } catch (error) {
    // Made a moment ago (two payments at once), or a category already has its key.
    if ((error as { code?: number }).code !== 11000) throw error;
  }
  return SUBSCRIPTION_CATEGORY.key;
}

/**
 * Books one subscription payment as the business's expense, once. Returns the expense's id, or
 * null when there's nothing to book (not paid, nothing paid, or not a subscription payment).
 */
export async function bookSubscriptionExpense(paymentId: unknown) {
  await connectDb();
  const payment = await asPlatform(() => BillingPaymentModel.findOne({ _id: String(paymentId) }).lean<PaymentDoc>());
  if (!payment || payment.kind !== "subscription" || payment.status !== "success" || !(payment.amountKobo > 0))
    return null;
  const businessId = String(payment.businessId);
  return inBusiness(businessId, async () => {
    const booked = await ExpenseModel.findOne(
      { businessId, "source.kind": "subscription", "source.id": payment._id },
      { _id: 1 },
    ).lean();
    if (booked) return String(booked._id);
    const day = lagosToday(payment.paidAt ?? new Date());
    const passedOn = Math.max(0, (payment.paidKobo ?? 0) - payment.amountKobo);
    const year = day.slice(0, 4);
    const [category, receipt] = await Promise.all([subscriptionCategory(businessId), receiptOf(businessId, payment)]);
    try {
      const [made] = await ExpenseModel.create([
        {
          farmId: null,
          businessId,
          createdBy: null,
          number: `EXP-${year}-${String(await nextSequence(businessId, `expense:${year}`)).padStart(4, "0")}`,
          date: day,
          category,
          description: `Fowlex subscription${receipt.number ? `, ${receipt.number}` : ""}${
            passedOn > 0 ? `, with Paystack's fee of ${formatNaira(passedOn)}` : ""
          }`,
          payeeName: "Fowlex",
          // What left the business: the price, and Paystack's fee when it was passed on to the owner.
          amountKobo: payment.amountKobo + passedOn,
          // Paid by card (a card machine's kind of payment), or by bank transfer.
          method: payment.channel === "card" ? "pos" : "transfer",
          paymentStatus: "paid",
          paidOn: day,
          receipt: receipt.file,
          source: { kind: "subscription", id: payment._id },
        },
      ]);
      return String(made._id);
    } catch (error) {
      // Booked a moment ago by another run.
      if ((error as { code?: number }).code !== 11000) throw error;
      return null;
    }
  });
}

/** Fowlex's receipt for the payment, kept with the business's uploads; the download link if it can't be. */
async function receiptOf(businessId: string, payment: { _id: Types.ObjectId }) {
  const pdf = await pdfOfPayment(businessId, payment._id);
  if (!pdf) return { number: "", file: null };
  try {
    const file = new File([Buffer.from(pdf.bytes)], pdf.filename, { type: "application/pdf" });
    return { number: pdf.number, file: await storeUpload(businessId, file) };
  } catch (error) {
    console.error("[billing] keeping the receipt", pdf.number, error);
    return { number: pdf.number, file: { url: `/api/billing/invoices/${pdf.id}/pdf`, name: pdf.filename } };
  }
}

/**
 * What follows a paid subscription payment, outside its transaction: booked as the business's
 * expense, then its invoice emailed to the owners. Trouble is logged; the daily job catches up.
 */
export async function afterPaid(paymentId: unknown, origin = appOrigin()) {
  await bookSubscriptionExpense(paymentId).catch((error) =>
    console.error("[billing] booking the expense", String(paymentId), error),
  );
  await deliverInvoice(paymentId, origin);
}

/** Daily (runBilling): any paid subscription payment not yet booked as an expense is booked. */
export async function catchUpExpenses() {
  const missing = await asPlatform(async () => {
    await connectDb();
    const booked = await ExpenseModel.distinct("source.id", { "source.kind": "subscription" });
    return BillingPaymentModel.find(
      { kind: "subscription", status: "success", amountKobo: { $gt: 0 }, _id: { $nin: booked } },
      { _id: 1 },
    ).lean();
  });
  let made = 0;
  for (const p of missing)
    if (await bookSubscriptionExpense(p._id).catch((error) => console.error("[billing] booking", String(p._id), error)))
      made++;
  return made;
}
