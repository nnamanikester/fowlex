import "server-only";

import { randomBytes } from "node:crypto";

import { Types } from "mongoose";

import { setActor } from "@/lib/audit/context";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import type { BrandSetting } from "@/lib/brand/palette";
import { entitlementsOf } from "@/lib/plans/entitlements";
import { planAllows } from "@/lib/plans/features";
import { requireFeature } from "@/lib/plans/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import { chargesForBusiness } from "@/lib/money/schedule";
import { startCheckout, startTransferCharge, verifyCharge } from "@/lib/paystack/collect";
import { recordPayment } from "@/lib/payments/service";
import { appNameOf } from "@/lib/settings/rules";
import { CollectionModel } from "@/models/collection";
import { CustomerModel } from "@/models/customer";
import { nextSequence } from "@/models/counter";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { ALL_BUSINESSES, inBusiness, setBusiness } from "@/lib/tenancy/context";

/** How long a transfer account works: long enough to open a bank app and send, short enough to be one sale. */
export const ACCOUNT_MINUTES = 60;

/**
 * The email Paystack needs for a payment. The customer's own, or, for someone who gave none, one
 * made from the invoice number (customer+inv-2026-0001@fowlex.com), so the payment is still tied
 * to its invoice at Paystack.
 */
export function payerEmail(customerEmail: string | null | undefined, invoiceNumber: string) {
  if (customerEmail) return customerEmail;
  const domain = process.env.PAYSTACK_PLACEHOLDER_DOMAIN || "fowlex.com";
  return `customer+${invoiceNumber.toLowerCase().replace(/[^a-z0-9-]/g, "")}@${domain}`;
}

/**
 * A reference for a payment at Paystack: the invoice number to find it by, and a random part.
 * Paystack's references are unique across the whole account, and every farm has an INV-2026-0001.
 */
const referenceFor = (kind: "pay" | "chk", number: string) =>
  `fwx-${kind}-${number.toLowerCase().replace(/[^a-z0-9-]/g, "")}-${randomBytes(4).toString("hex")}`;

export type CollectionView = {
  id: string;
  /** Paystack's reference for the payment, to find it there. */
  reference: string;
  invoiceId: string;
  invoiceNumber: string;
  /** What to pay: what it pays off on the invoice, and Paystack's charge on top for a transfer. */
  amountKobo: number;
  invoiceKobo: number;
  chargeKobo: number;
  accountNumber: string;
  accountName: string;
  bankName: string;
  /** When a transfer account stops working ("" for a checkout). */
  expiresAt: string;
  status: "waiting" | "paid" | "expired";
  paidAt: string | null;
  /**
   * The split of what the customer pays (src/lib/money/charges.ts): Paystack's fee and Fowlex's
   * charge, carried by the business, and what it gets. On a newly shown transfer account.
   */
  charges?: Charges;
};

type Doc = {
  _id: unknown;
  reference: string;
  invoiceId: unknown;
  amountKobo: number;
  invoiceKobo?: number | null;
  accountNumber: string;
  accountName: string;
  bankName: string;
  expiresAt: Date | null;
  status: CollectionView["status"];
  paidAt: Date | null;
};

const view = (c: Doc, invoiceNumber: string): CollectionView => ({
  id: String(c._id),
  reference: c.reference,
  invoiceId: String(c.invoiceId),
  invoiceNumber,
  amountKobo: c.amountKobo,
  invoiceKobo: c.invoiceKobo ?? c.amountKobo,
  chargeKobo: c.amountKobo - (c.invoiceKobo ?? c.amountKobo),
  accountNumber: c.accountNumber,
  accountName: c.accountName,
  bankName: c.bankName,
  expiresAt: c.expiresAt ? c.expiresAt.toISOString() : "",
  status: c.status,
  paidAt: c.paidAt ? c.paidAt.toISOString() : null,
});

/**
 * A bank account to pay what's left on an invoice by transfer. The customer pays what's owed and
 * the business carries the charges on it (Paystack's fee, Fowlex's charge), shown in `charges`
 * before anyone pays, the same split the receipt and the ledger use. One still waiting
 * for the same bill is shown again rather than made anew, so the customer never has two accounts
 * for one bill. `by` is who asked (someone at the farm, or the customer in the portal).
 */
export async function collectByTransfer(businessId: string, invoiceId: string, by: string, now = new Date()) {
  await connectDb();
  await requireFeature("online_payments", businessId);
  const invoice = Types.ObjectId.isValid(invoiceId)
    ? await InvoiceModel.findOne({ _id: invoiceId, businessId }).lean()
    : null;
  if (!invoice) throw new HttpError(404, "not_found", "That invoice isn't here any more.");
  if (invoice.state === "void")
    throw new HttpError(409, "void", `${invoice.number} is void, so nothing is owed on it.`);
  const owed = invoice.totalKobo - invoice.paidKobo;
  if (owed <= 0) throw new HttpError(409, "paid", `${invoice.number} is paid in full.`);
  const amount = owed;
  const charges = await chargesForBusiness(businessId, "payment", amount);

  const open = await CollectionModel.findOne({
    businessId,
    invoiceId: invoice._id,
    kind: { $ne: "checkout" },
    status: "waiting",
    amountKobo: amount,
    invoiceKobo: owed,
    expiresAt: { $gt: new Date(now.getTime() + 5 * 60_000) },
  }).lean();
  if (open) return { ...view(open as unknown as Doc, invoice.number), charges };

  const customer = await CustomerModel.findById(invoice.customerId, { email: 1 }).lean();
  const reference = referenceFor("pay", invoice.number);
  const email = payerEmail(customer?.email, invoice.number);
  const account = await startTransferCharge({
    email,
    amountKobo: amount,
    reference,
    expiresAt: new Date(now.getTime() + ACCOUNT_MINUTES * 60_000),
    metadata: { invoiceId: String(invoice._id), invoiceNumber: invoice.number, businessId },
  });
  const doc = await CollectionModel.create({
    businessId,
    createdBy: Types.ObjectId.isValid(by) ? by : null,
    invoiceId: invoice._id,
    reference: account.reference,
    amountKobo: amount,
    invoiceKobo: owed,
    email,
    accountNumber: account.accountNumber,
    accountName: account.accountName,
    bankName: account.bankName,
    expiresAt: account.expiresAt,
  });
  return { ...view(doc.toObject() as unknown as Doc, invoice.number), charges };
}

/**
 * Has the money come in? Asks Paystack (never trusting what a webhook body says), and when it has,
 * records the payment on the invoice once. An account past its time with nothing in is marked expired.
 */
export async function checkCollection(businessId: string, id: string, now = new Date()) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await CollectionModel.findOne({ _id: id, businessId }).lean() : null;
  if (!doc) throw new HttpError(404, "not_found", "That payment account isn't here any more.");
  if (doc.status === "waiting") await settleByReference(doc.reference, now);
  const fresh = (await CollectionModel.findById(doc._id).lean())!;
  const invoice = await InvoiceModel.findById(fresh.invoiceId, { number: 1 }).setOptions({ withDeleted: true }).lean();
  return view(fresh as unknown as Doc, invoice?.number ?? "");
}

/** Settles a transfer account from Paystack's word on it: for the webhook (charge.success) and checks. */
export async function settleByReference(reference: string, now = new Date()) {
  await connectDb();
  // Paystack's reference names the collection, and so the business.
  const doc = await CollectionModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean();
  if (!doc || doc.status !== "waiting") return false;
  // Everything after is that business's.
  return inBusiness(doc.businessId, async () => {
    const found = await verifyCharge(reference);
    if (found?.status !== "success") {
      if (doc.expiresAt && doc.expiresAt < now)
        await CollectionModel.updateOne({ _id: doc._id, status: "waiting" }, { $set: { status: "expired" } });
      return false;
    }
    // Claimed first, so the webhook and a check arriving together record it once.
    const claimed = await CollectionModel.findOneAndUpdate(
      { _id: doc._id, status: "waiting" },
      { $set: { status: "paid", paidAt: found.paidAt ?? now, feeKobo: found.feeKobo } },
      { returnDocument: "after" },
    );
    if (!claimed) return false;
    // What the customer paid on top of the bill (accounts made before businesses carried the
    // charges passed Paystack's on) covers the fee; the rest of it is the business's bank charge.
    const bill = doc.invoiceKobo ?? doc.amountKobo;
    const paidIn = found.amountKobo || doc.amountKobo;
    const covered = Math.max(0, paidIn - bill);
    await bookFee(doc, Math.max(0, found.feeKobo - covered), lagosToday(found.paidAt ?? now));
    const invoice = await InvoiceModel.findById(doc.invoiceId).lean();
    // Voided meanwhile: the money is in (to refund from Paystack), but nothing is owed on it.
    if (!invoice || invoice.state === "void") return true;
    const left = invoice.totalKobo - invoice.paidKobo;
    const amount = Math.min(paidIn - covered, left);
    // Paid some other way meanwhile: the money is in, but the invoice owes nothing more.
    if (amount <= 0) return true;
    const actor: CurrentUser = {
      id: String(doc.createdBy ?? invoice.createdBy ?? new Types.ObjectId()),
      businessId: String(doc.businessId),
      // A payment is the whole business's: no farm of its own.
      farmId: "",
      accountId: "",
      access: { allFarms: false, farmIds: [] },
      name: "Paystack",
      email: "",
      role: "owner",
    };
    const payment = await recordPayment(
      actor,
      String(invoice._id),
      {
        amountKobo: amount,
        method: "paystack",
        reference,
        notes: doc.kind === "checkout" ? "Paid online with Paystack" : "Paid by transfer to its own account",
      },
      lagosToday(found.paidAt ?? now),
    );
    await CollectionModel.updateOne({ _id: doc._id }, { $set: { paymentId: payment.id } });
    return true;
  });
}

/** The transfer accounts made for an invoice, newest first. */
export async function listCollections(businessId: string, invoiceId: string) {
  await connectDb();
  if (!Types.ObjectId.isValid(invoiceId)) return [];
  const invoice = await InvoiceModel.findOne({ _id: invoiceId, businessId }, { number: 1 }).lean();
  if (!invoice) return [];
  const docs = await CollectionModel.find({ businessId, invoiceId }).sort({ _id: -1 }).lean();
  return docs.map((d) => view(d as unknown as Doc, invoice.number));
}

/**
 * What Paystack kept for taking a payment, as a bank charge: the farm sees what each payment
 * really brought in. Once per payment (a repeat finds it there).
 */
async function bookFee(
  c: {
    _id: Types.ObjectId;
    businessId: Types.ObjectId | null;
    createdBy?: Types.ObjectId | null;
    invoiceId: Types.ObjectId;
    amountKobo: number;
  },
  feeKobo: number,
  day: string,
) {
  if (!(feeKobo > 0)) return;
  const invoice = await InvoiceModel.findById(c.invoiceId, { number: 1 }).setOptions({ withDeleted: true }).lean();
  const businessId = String(c.businessId);
  const year = day.slice(0, 4);
  try {
    // The business's bank charge, not one farm's.
    await ExpenseModel.create({
      businessId,
      farmId: null,
      createdBy: c.createdBy ?? null,
      number: `EXP-${year}-${String(await nextSequence(businessId, `expense:${year}`)).padStart(4, "0")}`,
      date: day,
      category: "bank-charges",
      description: `Paystack fee for taking ${invoice?.number ?? "a payment"} (${formatNaira(c.amountKobo)})`,
      payeeName: "Paystack",
      amountKobo: feeKobo,
      method: "paystack",
      paymentStatus: "paid",
      paidOn: day,
      source: { kind: "collection-fee", id: c._id },
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
}

/** The invoice's pay link key: made once, the same every time it's shared. */
export async function payLinkToken(businessId: string, invoiceId: string) {
  await connectDb();
  const invoice = Types.ObjectId.isValid(invoiceId)
    ? await InvoiceModel.findOne({ _id: invoiceId, businessId }, { payToken: 1, state: 1, number: 1 }).lean()
    : null;
  if (!invoice) throw new HttpError(404, "not_found", "That invoice isn't here any more.");
  if (invoice.state === "void")
    throw new HttpError(409, "void", `${invoice.number} is void, so nothing is owed on it.`);
  if (invoice.payToken) return invoice.payToken;
  const token = randomBytes(18).toString("base64url");
  // Set once: two at the same time end up with the same link.
  await InvoiceModel.updateOne({ _id: invoice._id, payToken: null }, { $set: { payToken: token } });
  return (await InvoiceModel.findById(invoice._id, { payToken: 1 }).lean())!.payToken!;
}

export type PayPage = {
  token: string;
  farm: { name: string; phone: string; email: string };
  /** The business's own colours for the page, or none for Fowlex's. */
  brand: BrandSetting;
  customerName: string;
  number: string;
  issueDate: string;
  dueDate: string;
  lines: { description: string; amountKobo: number }[];
  totalKobo: number;
  paidKobo: number;
  balanceKobo: number;
  state: string;
  /** A transfer account still waiting, to show again. */
  account: CollectionView | null;
  /** The last payment that came in, for the receipt. */
  lastPaid: { amountKobo: number; at: string } | null;
  /** Whether the business's plan takes payments online; if not, the page says to pay the farm directly. */
  online: boolean;
  /** The split of paying what's left: the customer pays it, the farm carries the charges. */
  charges: Charges;
};

async function byToken(token: string) {
  await connectDb();
  if (typeof token !== "string" || !/^[\w-]{16,40}$/.test(token)) return null;
  // The link names the invoice, and so the business.
  const invoice = await InvoiceModel.findOne({ payToken: token }).setOptions(ALL_BUSINESSES).lean();
  // The rest of the request is that business's alone.
  if (invoice) setBusiness(invoice.businessId);
  return invoice;
}

/** What the public pay page shows: the bill, what's left, and how it can be paid. Null for an unknown link. */
export async function payPage(token: string, now = new Date()): Promise<PayPage | null> {
  const invoice = await byToken(token);
  if (!invoice) return null;
  const { readSettings } = await import("@/lib/settings/service");
  const [settings, customer, open, paid] = await Promise.all([
    readSettings(String(invoice.businessId)),
    CustomerModel.findById(invoice.customerId, { name: 1 }).setOptions({ withDeleted: true }).lean(),
    CollectionModel.findOne({
      invoiceId: invoice._id,
      kind: { $ne: "checkout" },
      status: "waiting",
      expiresAt: { $gt: now },
    }).lean(),
    CollectionModel.findOne({ invoiceId: invoice._id, status: "paid" }).sort({ paidAt: -1 }).lean(),
  ]);
  const entitlements = await entitlementsOf(String(invoice.businessId));
  const balanceKobo = Math.max(0, invoice.totalKobo - invoice.paidKobo);
  const charges = await chargesForBusiness(invoice.businessId, "payment", balanceKobo);
  return {
    token,
    farm: { name: appNameOf(settings), phone: settings.phone, email: settings.email },
    brand: planAllows(entitlements, "branding") ? settings.brand : { primary: null, accent: null, theme: null },
    customerName: customer?.name ?? "",
    number: invoice.number,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    lines: invoice.lines.map((l) => ({ description: l.description, amountKobo: l.amountKobo })),
    totalKobo: invoice.totalKobo,
    paidKobo: invoice.paidKobo,
    balanceKobo,
    state: invoice.state,
    account: open ? view(open as unknown as Doc, invoice.number) : null,
    lastPaid: paid?.paidAt ? { amountKobo: paid.amountKobo, at: paid.paidAt.toISOString() } : null,
    online: planAllows(entitlements, "online_payments"),
    charges,
  };
}

/** A pay link's invoice, for paying it: refused when there's nothing to pay. */
async function payable(token: string) {
  const invoice = await byToken(token);
  if (!invoice)
    throw new HttpError(404, "not_found", "This pay link doesn't work any more. Ask the farm for a new one.");
  // Paying online is part of the business's plan; without it, the page says to pay the farm directly.
  await requireFeature("online_payments", invoice.businessId);
  // Whoever opened the farm's pay link is paying for the customer on it.
  const customer = await CustomerModel.findById(invoice.customerId, { name: 1 }).lean();
  setActor({ id: null, name: `${customer?.name ?? "A customer"} (pay link)`, origin: "customer" });
  return invoice;
}

/**
 * Paystack's checkout for what's left on the invoice (card, bank app, USSD): the page to send the
 * customer to. They come back to the pay page, which confirms the money with Paystack.
 */
export async function checkoutByLink(token: string, origin: string) {
  const invoice = await payable(token);
  if (invoice.state === "void")
    throw new HttpError(409, "void", `${invoice.number} is void, so nothing is owed on it.`);
  const amount = invoice.totalKobo - invoice.paidKobo;
  if (amount <= 0) throw new HttpError(409, "paid", `${invoice.number} is paid in full.`);
  const customer = await CustomerModel.findById(invoice.customerId, { email: 1 }).lean();
  const reference = referenceFor("chk", invoice.number);
  const email = payerEmail(customer?.email, invoice.number);
  const { url } = await startCheckout({
    email,
    amountKobo: amount,
    reference,
    callbackUrl: `${origin}/pay/${token}`,
    metadata: { invoiceId: String(invoice._id), invoiceNumber: invoice.number, businessId: String(invoice.businessId) },
  });
  await CollectionModel.create({
    businessId: invoice.businessId,
    createdBy: null,
    kind: "checkout",
    invoiceId: invoice._id,
    reference,
    amountKobo: amount,
    email,
    authorizationUrl: url,
  });
  return { url };
}

/** A transfer account for the invoice, from its pay link. */
export async function transferByLink(token: string) {
  const invoice = await payable(token);
  return collectByTransfer(String(invoice.businessId), String(invoice._id), "");
}

/** Has a pay link's payment come in? Only for that invoice's own payments. */
export async function checkByLink(token: string, collectionId: string) {
  const invoice = await payable(token);
  const c = await checkCollection(String(invoice.businessId), collectionId);
  if (c.invoiceId !== String(invoice._id)) throw new HttpError(404, "not_found", "That payment isn't here.");
  return c;
}

/**
 * The customer is back from Paystack's checkout with its reference: confirm it with Paystack and
 * record it. Only a reference for this invoice counts; anything else is ignored.
 */
export async function returnFromCheckout(token: string, reference: string) {
  const invoice = await byToken(token);
  if (!invoice || typeof reference !== "string") return false;
  const c = await CollectionModel.findOne({ reference, invoiceId: invoice._id }).lean();
  if (!c) return false;
  if (c.status === "waiting") await settleByReference(reference);
  return (await CollectionModel.findById(c._id).lean())!.status === "paid";
}
