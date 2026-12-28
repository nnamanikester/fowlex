import "server-only";

import { type ClientSession, Types } from "mongoose";

import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { appOrigin, farmBrand, sendTemplate } from "@/lib/emails/send";
import { paymentReceipt, paymentReceivedTeam } from "@/lib/emails/templates";
import { formatNaira } from "@/lib/money";
import { chargesForBusiness } from "@/lib/money/schedule";
import { mongoSort, type PageAsk, type Paged, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { UserModel } from "@/models/user";
import { requestIdOf, sentBefore } from "@/lib/offline/once";

export type PaymentView = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  amountKobo: number;
  method: PaymentMethod;
  reference: string;
  date: string;
  notes: string;
};

type Doc = {
  _id: unknown;
  invoiceId: unknown;
  customerId: unknown;
  amountKobo: number;
  method: PaymentMethod;
  reference: string;
  date: string;
  notes: string;
};

async function views(businessId: string, docs: Doc[]): Promise<PaymentView[]> {
  const invoices = await InvoiceModel.find({ businessId, _id: { $in: docs.map((d) => d.invoiceId) } }, { number: 1 })
    .setOptions({ withDeleted: true })
    .lean();
  const numbers = new Map(invoices.map((i) => [String(i._id), i.number]));
  return docs.map((p) => ({
    id: String(p._id),
    invoiceId: String(p.invoiceId),
    invoiceNumber: numbers.get(String(p.invoiceId)) ?? "",
    customerId: String(p.customerId),
    amountKobo: p.amountKobo,
    method: p.method,
    reference: p.reference,
    date: p.date,
    notes: p.notes,
  }));
}

/** Payments, newest first: on one invoice, or from one customer. */
export async function listPayments(
  businessId: string,
  { invoiceId, customerId }: { invoiceId?: string; customerId?: string },
) {
  await connectDb();
  if ((invoiceId && !Types.ObjectId.isValid(invoiceId)) || (customerId && !Types.ObjectId.isValid(customerId)))
    return [];
  const docs = (await PaymentModel.find({
    businessId,
    ...(invoiceId && { invoiceId }),
    ...(customerId && { customerId }),
  })
    .sort({ date: -1, _id: -1 })
    .lean()) as unknown as Doc[];
  return views(businessId, docs);
}

/** A page of an invoice's payments, newest first, counted in the database. */
export async function pagePayments(
  businessId: string,
  invoiceId: string,
  ask: PageAsk,
  sort?: SortAsk<PaymentSort>,
): Promise<Paged<PaymentView>> {
  await connectDb();
  if (!Types.ObjectId.isValid(invoiceId)) return pagedOf([], 0, ask);
  const filter = { businessId, invoiceId };
  const [rows, total] = await Promise.all([
    paymentRows(businessId, invoiceId, ask, sort),
    PaymentModel.countDocuments(filter),
  ]);
  return pagedOf(rows, total, ask);
}

/** The payment columns the database can order by. */
export const PAYMENT_SORTS = ["date", "amount", "method"] as const;
export type PaymentSort = (typeof PAYMENT_SORTS)[number];
const PAYMENT_SORT_FIELDS: Record<PaymentSort, string> = { date: "date", amount: "amountKobo", method: "method" };

/** A batch of an invoice's payments in an order (newest first when unsaid): a page, or the CSV's. */
export async function paymentRows(
  businessId: string,
  invoiceId: string,
  ask: PageAsk,
  sort?: SortAsk<PaymentSort>,
): Promise<PaymentView[]> {
  await connectDb();
  if (!Types.ObjectId.isValid(invoiceId)) return [];
  const docs = (await PaymentModel.find({ businessId, invoiceId })
    .sort(mongoSort(sort, PAYMENT_SORT_FIELDS, { date: -1, _id: -1 }))
    .skip(skipOf(ask))
    .limit(ask.size)
    .lean()) as unknown as Doc[];
  return views(businessId, docs);
}

/**
 * Records money a customer paid on an invoice, in part or in full. In one transaction: the
 * payment is written and the invoice's paid amount goes up, guarded so two payments recorded at
 * once can't together pay more than it's for. Paying what's left makes it paid.
 *
 * With `session`, it joins the caller's transaction instead (money landing in a wallet is booked
 * with it, src/lib/wallets/deposits.ts), and the receipt waits for the caller: it calls
 * `announcePayment` once its transaction has committed.
 */
export async function recordPayment(
  actor: CurrentUser,
  invoiceId: string,
  input: Record<string, unknown>,
  today = lagosToday(),
  { session }: { session?: ClientSession } = {},
) {
  await connectDb();
  // Sent again from a phone (its answer lost): the payment it made the first time, never two.
  const rid = requestIdOf(input.requestId);
  const earlier = async () => {
    const found = await sentBefore(PaymentModel, { businessId: actor.businessId }, rid);
    return found ? (await views(actor.businessId, [found as unknown as Doc]))[0] : null;
  };
  const repeated = session ? null : await earlier();
  if (repeated) return repeated;
  const invoice = Types.ObjectId.isValid(invoiceId)
    ? await InvoiceModel.findOne({ $or: [{ _id: invoiceId }, { phoneId: invoiceId }], businessId: actor.businessId })
        .session(session ?? null)
        .lean()
    : null;
  if (!invoice) throw new HttpError(404, "not_found", "That invoice isn't here any more.");
  if (invoice.state === "void")
    throw new HttpError(409, "void", `${invoice.number} is void, so nothing is owed on it.`);
  const left = invoice.totalKobo - invoice.paidKobo;
  if (left <= 0) throw new HttpError(409, "paid", `${invoice.number} is paid in full.`);
  const amount = input.amountKobo;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1)
    throw new HttpError(400, "invalid_payment", "Enter how much they paid.", "amountKobo");
  if (amount > left)
    throw new HttpError(
      400,
      "invalid_payment",
      `Only ${formatNaira(left)} is left to pay on ${invoice.number}.`,
      "amountKobo",
    );
  if (!PAYMENT_METHODS.includes(input.method as PaymentMethod))
    throw new HttpError(400, "invalid_payment", "Choose how they paid.", "method");
  const date = input.date === undefined || input.date === "" ? today : input.date;
  if (typeof date !== "string" || !isISODate(date) || date > today)
    throw new HttpError(400, "invalid_payment", "Choose the day they paid: today or before.", "date");
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

  const write = async (session: ClientSession) => {
    const moved = await InvoiceModel.updateOne(
      {
        _id: invoice._id,
        state: { $ne: "void" },
        $expr: { $lte: [{ $add: ["$paidKobo", amount] }, "$totalKobo"] },
      },
      { $inc: { paidKobo: amount } },
      { session },
    );
    if (!moved.modifiedCount)
      throw new HttpError(409, "paid", `Someone recorded a payment on ${invoice.number} just now. Open it again.`);
    const [p] = await PaymentModel.create(
      [
        {
          businessId: actor.businessId,
          createdBy: actor.id,
          invoiceId: invoice._id,
          customerId: invoice.customerId,
          amountKobo: amount,
          method: input.method as PaymentMethod,
          reference: text(input.reference, 100),
          date,
          notes: text(input.notes, 300),
          clientRequestId: rid,
        },
      ],
      { session },
    );
    return p;
  };
  let payment;
  try {
    payment = session ? await write(session) : await withTransaction(write);
  } catch (error) {
    // The same payment, sent twice at once: the other copy saved it.
    const won = (error as { code?: number }).code === 11000 ? await earlier() : null;
    if (won) return won;
    throw error;
  }
  const made = (await views(actor.businessId, [payment.toObject() as unknown as Doc]))[0];
  if (!session) await announcePayment(actor, made);
  return made;
}

/** The receipt and the team's news for a payment just recorded; never throws. */
export async function announcePayment(actor: CurrentUser, p: PaymentView) {
  await tellAboutPayment(actor, p.invoiceId, p.amountKobo, p.method, p.date, p.reference).catch((error) =>
    console.error("[payments] email", error),
  );
}

/**
 * A payment is in: the customer gets a receipt, and a payment that came in online (no one at the
 * farm recorded it) is news for the owners and finance.
 */
/**
 * The split for a Paystack payment's receipt: as its collection landed (Paystack's real fee, and
 * who paid it), else worked out for the amount by the schedule.
 */
async function receiptCharges(businessId: string, reference: string, amountKobo: number) {
  const { landedChargesOf } = await import("@/lib/wallets/deposits");
  return (
    (reference ? await landedChargesOf(reference) : null) ??
    (await chargesForBusiness(businessId, "payment", amountKobo))
  );
}

async function tellAboutPayment(
  actor: CurrentUser,
  invoiceId: string,
  amountKobo: number,
  method: PaymentMethod,
  date: string,
  reference: string,
) {
  const invoice = await InvoiceModel.findById(invoiceId, {
    number: 1,
    totalKobo: 1,
    paidKobo: 1,
    customerId: 1,
  }).lean();
  if (!invoice) return;
  const customer = await CustomerModel.findById(invoice.customerId, {
    name: 1,
    email: 1,
    contactName: 1,
    userId: 1,
  }).lean();
  const balanceKobo = Math.max(0, invoice.totalKobo - invoice.paidKobo);
  const origin = appOrigin();
  if (customer?.email) {
    const brand = await farmBrand(actor.businessId);
    await sendTemplate(
      actor.businessId,
      customer.email,
      paymentReceipt({
        customer: customer.contactName || customer.name,
        farm: brand.name,
        number: invoice.number,
        amountKobo,
        method: PAYMENT_METHOD_LABELS[method],
        date,
        reference,
        balanceKobo,
        // Paid through Paystack: the split as it landed (who paid Paystack's fee, what the customer
        // paid in all, the charges the farm carries), as the pay page showed it.
        charges: method === "paystack" ? await receiptCharges(actor.businessId, reference, amountKobo) : null,
        // Only a customer with a portal login has a page to see it on.
        link: customer.userId ? `${origin}/portal/invoices/${invoiceId}` : "",
      }),
    );
  }
  if (method !== "paystack") return;
  const team = await UserModel.find(
    { businessId: actor.businessId, role: { $in: ["owner", "finance"] }, status: "active" },
    { email: 1, name: 1 },
  ).lean();
  for (const person of team)
    await sendTemplate(
      actor.businessId,
      person.email,
      paymentReceivedTeam({
        name: person.name,
        customer: customer?.name ?? "A customer",
        number: invoice.number,
        amountKobo,
        method: "Paystack",
        balanceKobo,
        link: `${origin}/invoices?view=list&open=${invoiceId}`,
      }),
    );
}

/** Takes back a payment recorded by mistake: the invoice owes it again. Kept, hidden and audited. */
export async function removePayment(actor: CurrentUser, id: string) {
  await connectDb();
  const payment = Types.ObjectId.isValid(id)
    ? await PaymentModel.findOne({ _id: id, businessId: actor.businessId })
    : null;
  if (!payment) throw new HttpError(404, "not_found", "That payment isn't here any more.");
  await withTransaction(async (session) => {
    payment.$session(session);
    await payment.softDelete();
    await InvoiceModel.updateOne({ _id: payment.invoiceId }, { $inc: { paidKobo: -payment.amountKobo } }, { session });
  });
}
