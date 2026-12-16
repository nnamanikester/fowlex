import { businessIsOpen, requireOpen } from "@/lib/businesses/standing";
import "server-only";

import { randomBytes } from "node:crypto";

import { Types } from "mongoose";

import { setActor } from "@/lib/audit/context";
import { HttpError } from "@/lib/auth/guard";
import type { BrandSetting } from "@/lib/brand/palette";
import { entitlementsOf } from "@/lib/plans/entitlements";
import { planAllows } from "@/lib/plans/features";
import { requireFeature } from "@/lib/plans/guard";
import { connectDb } from "@/lib/db";
import type { Charges } from "@/lib/money/charges";
import { chargesForBusiness } from "@/lib/money/schedule";
import { startCheckout, startTransferCharge } from "@/lib/paystack/collect";
import { appNameOf, type FarmBank, farmBankOf } from "@/lib/settings/rules";
import { paymentChoiceOf } from "@/lib/payments/online";
import { depositMetadata, letGo, settleDeposit } from "@/lib/wallets/deposits";
import { CollectionModel } from "@/models/collection";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { ALL_BUSINESSES, setBusiness } from "@/lib/tenancy/context";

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
   * The split of what the customer pays (src/lib/money/charges.ts): Paystack's fee (on top, or
   * carried by the business), Fowlex's charge, and what the business gets. On a newly shown
   * transfer account.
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
 * A bank account to pay what's left on an invoice by transfer. When the customer pays Paystack's
 * fee (the fee schedule's `feePaidBy`, as Fowlex's Paystack is set), the account asks for what's
 * owed plus the fee: Paystack's "pass charges to customer" adds its fee at its checkout, not to an
 * account made for a transfer charge, and a transfer of any other amount is sent back. Otherwise it
 * asks what's owed and the business carries the fee. Fowlex's charge is the business's either way.
 * The split is shown in `charges` before anyone pays, the same split the receipt and the ledger use. One still waiting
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
  const charges = await chargesForBusiness(businessId, "payment", owed);
  const amount = charges.total;

  const open = await CollectionModel.findOne({
    businessId,
    invoiceId: invoice._id,
    kind: { $ne: "checkout" },
    status: "waiting",
    amountKobo: amount,
    invoiceKobo: owed,
    accountNumber: { $ne: "" },
    expiresAt: { $gt: new Date(now.getTime() + 5 * 60_000) },
  }).lean();
  if (open) return { ...view(open as unknown as Doc, invoice.number), charges };

  const customer = await CustomerModel.findById(invoice.customerId, { email: 1 }).lean();
  const reference = referenceFor("pay", invoice.number);
  const email = payerEmail(customer?.email, invoice.number);
  const expiresAt = new Date(now.getTime() + ACCOUNT_MINUTES * 60_000);
  const { walletId, metadata } = await depositMetadata(businessId);
  // Saved before Paystack is asked: money paid into the account can always be traced to it.
  const doc = await CollectionModel.create({
    businessId,
    createdBy: Types.ObjectId.isValid(by) ? by : null,
    invoiceId: invoice._id,
    reference,
    amountKobo: amount,
    invoiceKobo: owed,
    feePaidBy: charges.feePaidBy,
    email,
    walletId,
    expiresAt,
  });
  let account;
  try {
    account = await startTransferCharge({
      email,
      amountKobo: amount,
      reference,
      expiresAt,
      metadata: { invoiceId: String(invoice._id), invoiceNumber: invoice.number, ...metadata },
    });
  } catch (error) {
    await letGo(doc._id, error);
    throw error;
  }
  const saved = await CollectionModel.findOneAndUpdate(
    { _id: doc._id },
    {
      $set: {
        accountNumber: account.accountNumber,
        accountName: account.accountName,
        bankName: account.bankName,
        expiresAt: account.expiresAt,
      },
    },
    { returnDocument: "after" },
  ).lean();
  return { ...view(saved as unknown as Doc, invoice.number), charges };
}

/**
 * Has the money come in? Asks Paystack (never trusting what a webhook body says), and when it has,
 * records the payment on the invoice once. An account past its time with nothing in is marked expired.
 */
export async function checkCollection(businessId: string, id: string, now = new Date()) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await CollectionModel.findOne({ _id: id, businessId }).lean() : null;
  if (!doc) throw new HttpError(404, "not_found", "That payment account isn't here any more.");
  if (doc.status !== "paid") await settleByReference(doc.reference, now);
  const fresh = (await CollectionModel.findById(doc._id).lean())!;
  const invoice = await InvoiceModel.findById(fresh.invoiceId, { number: 1 }).setOptions({ withDeleted: true }).lean();
  return view(fresh as unknown as Doc, invoice?.number ?? "");
}

/**
 * Settles a payment from Paystack's word on it, once: the invoice paid and the wallets credited
 * together (src/lib/wallets/deposits.ts). For the webhook (charge.success), checks and the job.
 */
export const settleByReference = settleDeposit;

/** The transfer accounts made for an invoice, newest first. */
export async function listCollections(businessId: string, invoiceId: string) {
  await connectDb();
  if (!Types.ObjectId.isValid(invoiceId)) return [];
  const invoice = await InvoiceModel.findOne({ _id: invoiceId, businessId }, { number: 1 }).lean();
  if (!invoice) return [];
  const docs = await CollectionModel.find({ businessId, invoiceId }).sort({ _id: -1 }).lean();
  return docs.map((d) => view(d as unknown as Doc, invoice.number));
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
  /**
   * Whether the business takes payments online (its plan includes it); if not, the page shows how
   * to pay the farm directly: its bank account, when Settings has one.
   */
  online: boolean;
  /** The farm's own bank account (Settings), to transfer to directly; null when none is set. */
  bank: FarmBank | null;
  /**
   * The split of paying what's left: the customer pays it (plus Paystack's fee on top, when they pay
   * that), and the farm carries the rest of the charges.
   */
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

/**
 * The name of a pay link's business while it's suspended (its page says it's unavailable); null
 * for a business that's open, or an unknown link.
 */
export async function payLinkUnavailable(token: string): Promise<string | null> {
  const invoice = await byToken(token);
  if (!invoice || (await businessIsOpen(invoice.businessId))) return null;
  const { readSettings } = await import("@/lib/settings/service");
  return appNameOf(await readSettings(String(invoice.businessId)));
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
      accountNumber: { $ne: "" },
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
    online: planAllows(entitlements, "online_payments") && (await paymentChoiceOf(invoice.businessId)) !== "manual",
    bank: farmBankOf(settings),
    charges,
  };
}

/** A pay link's invoice, for paying it: refused when there's nothing to pay. */
async function payable(token: string) {
  const invoice = await byToken(token);
  if (!invoice)
    throw new HttpError(404, "not_found", "This pay link doesn't work any more. Ask the farm for a new one.");
  await requireOpen(invoice.businessId);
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
  // Paystack's checkout adds its own fee on top when the customer pays it: it's asked the bill.
  const { feePaidBy } = await chargesForBusiness(invoice.businessId, "payment", amount);
  const customer = await CustomerModel.findById(invoice.customerId, { email: 1 }).lean();
  const reference = referenceFor("chk", invoice.number);
  const email = payerEmail(customer?.email, invoice.number);
  const { walletId, metadata } = await depositMetadata(invoice.businessId);
  // Saved (waiting) before the customer is sent to Paystack: a payment can't land untraced.
  const doc = await CollectionModel.create({
    businessId: invoice.businessId,
    createdBy: null,
    kind: "checkout",
    invoiceId: invoice._id,
    reference,
    amountKobo: amount,
    invoiceKobo: amount,
    feePaidBy,
    email,
    walletId,
  });
  let url;
  try {
    ({ url } = await startCheckout({
      email,
      amountKobo: amount,
      reference,
      callbackUrl: `${origin}/pay/${token}`,
      metadata: { invoiceId: String(invoice._id), invoiceNumber: invoice.number, ...metadata },
    }));
  } catch (error) {
    await letGo(doc._id, error);
    throw error;
  }
  await CollectionModel.updateOne({ _id: doc._id }, { $set: { authorizationUrl: url } });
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
  if (c.status !== "paid") await settleByReference(reference);
  return (await CollectionModel.findById(c._id).lean())!.status === "paid";
}
