import "server-only";

import { randomBytes } from "node:crypto";

import { Types } from "mongoose";

import { postPaymentLanded } from "./postings";
import { businessWallet } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { type Charges, type FeePayer, withPaystackFee } from "@/lib/money/charges";
import { chargesForBusiness } from "@/lib/money/schedule";
import { announcePayment, type PaymentView, recordPayment } from "@/lib/payments/service";
import { startCheckout, startTransferCharge, verifyCharge } from "@/lib/paystack/collect";
import { requireFeature } from "@/lib/plans/guard";
import { ALL_BUSINESSES, asPlatform, inBusiness } from "@/lib/tenancy/context";
import { CollectionModel } from "@/models/collection";
import { nextSequence } from "@/models/counter";
import { CustomerModel } from "@/models/customer";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";

/**
 * Money in: everything paid into Fowlex's Paystack for a business (an invoice's pay link, the
 * order link's invoice, Sell now's transfer account, the business topping up its wallet) is a
 * `Collection`, saved (waiting) before the payer is sent to Paystack, with the business and its
 * wallet in Paystack's metadata.
 *
 * When Paystack says it's paid (the charge.success webhook, a check from the page, or the
 * settle pass for a webhook that never came), it's verified with Paystack (never taken from
 * a webhook's body) and settled once, in one transaction: the collection claimed, the invoice's
 * payment recorded, and the money booked on both wallets (`postPaymentLanded`: the platform wallet
 * gains what Paystack kept, the business's wallet that less Fowlex's charge).
 *
 * Who pays Paystack's fee is the one the collection was asked with (`feePaidBy`, from the fee
 * schedule then). The customer (Fowlex's setting, as its Paystack is set): they paid the bill plus
 * the fee (Paystack's checkout adds it itself; a transfer account asks it), the invoice is paid by
 * the bill, and the business's wallet gets the bill less Fowlex's charge; the platform wallet gains
 * what Paystack really kept, so a real fee unlike the estimate lands on Fowlex's side. The
 * business: it carries Paystack's real fee (the verify answer's `fees`), not the schedule's
 * estimate. Fowlex's charge is the one worked out from the schedule.
 */

/** Waiting this long for the webhook before the job asks Paystack itself. */
export const WEBHOOK_GRACE_MS = 2 * 60_000;
/** A checkout nobody paid is let go after a day (it's still settled if the money comes later). */
export const CHECKOUT_LIFE_MS = 24 * 60 * 60_000;
/** Top-ups: from ₦100 to ₦10,000,000 at a time. */
export const TOP_UP_MIN = 100_00;
export const TOP_UP_MAX = 10_000_000_00;
/** How long a top-up's transfer account works. */
const TOP_UP_MINUTES = 60;

type CollectionDoc = {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdBy?: Types.ObjectId | null;
  kind?: string | null;
  purpose?: string | null;
  invoiceId?: Types.ObjectId | null;
  reference: string;
  amountKobo: number;
  invoiceKobo?: number | null;
  feePaidBy?: FeePayer | null;
  paidKobo?: number | null;
  feeKobo?: number | null;
  status: "waiting" | "paid" | "expired";
  expiresAt?: Date | null;
  createdAt?: Date;
};

/** Whose money it is, for Paystack's metadata: the business and the wallet it goes to. */
export async function depositMetadata(businessId: unknown) {
  const wallet = await businessWallet(businessId);
  return { walletId: wallet._id, metadata: { businessId: String(businessId), wallet: String(wallet._id) } };
}

/**
 * Settles a collection from Paystack's word on it, once: for the webhook (charge.success), the
 * page's check and the settle pass. An expired one is settled too: money that came late is
 * still the business's. False when there was nothing (more) to settle.
 */
export async function settleDeposit(reference: string, now = new Date()) {
  await connectDb();
  // Paystack's reference names the collection, and so the business.
  const doc = await CollectionModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean<CollectionDoc>();
  if (!doc || doc.status === "paid") return false;
  // Everything after is that business's.
  return inBusiness(doc.businessId, async () => {
    const found = await verifyCharge(reference);
    if (found?.status !== "success") {
      if (doc.status === "waiting" && stale(doc, now))
        await CollectionModel.updateOne({ _id: doc._id, status: "waiting" }, { $set: { status: "expired" } });
      return false;
    }
    const paidAt = found.paidAt ?? now;
    const day = lagosToday(paidAt);
    const paidIn = found.amountKobo || doc.amountKobo;
    const topUp = doc.purpose === "top_up";
    const bill = doc.invoiceKobo ?? doc.amountKobo;
    const charges = await landedCharges(doc, paidIn, Math.max(0, Math.round(found.feeKobo)));
    // The business paying the fee: what a customer paid on top of the bill (accounts made before
    // businesses carried the charges passed Paystack's on) went to the fee. Either way the fee
    // never pays off the invoice: the bill does.
    const covered = charges.feePaidBy === "customer" ? 0 : Math.max(0, paidIn - bill);
    const pays = charges.feePaidBy === "customer" ? bill : paidIn - covered;
    const about = await describe(doc, topUp);

    const payment = await withTransaction(async (session) => {
      // Claimed first, so the webhook, a check and the job arriving together settle it once.
      const claimed = await CollectionModel.findOneAndUpdate(
        { _id: doc._id, status: { $in: ["waiting", "expired"] } },
        { $set: { status: "paid", paidAt, feeKobo: charges.paystackFee, paidKobo: paidIn } },
        { session, returnDocument: "after" },
      );
      if (!claimed) return false as const;
      let made: PaymentView | null = null;
      const invoice = doc.invoiceId ? await InvoiceModel.findById(doc.invoiceId).session(session).lean() : null;
      // Voided meanwhile, or paid some other way: the money is in the wallet, nothing more is owed.
      const left = invoice && invoice.state !== "void" ? invoice.totalKobo - invoice.paidKobo : 0;
      const amount = Math.min(pays, left);
      if (invoice && amount > 0) {
        made = await recordPayment(
          paystackActor(doc, invoice.createdBy),
          String(invoice._id),
          {
            amountKobo: amount,
            method: "paystack",
            reference,
            notes: doc.kind === "checkout" ? "Paid online with Paystack" : "Paid by transfer to its own account",
          },
          day,
          { session },
        );
        await CollectionModel.updateOne({ _id: doc._id }, { $set: { paymentId: made.id } }, { session });
      }
      await postPaymentLanded({
        businessId: doc.businessId,
        charges,
        reference,
        category: topUp ? "deposit" : "payment",
        purpose: about.purpose,
        counterparty: about.counterparty,
        paystack: { reference },
        details: {
          collectionId: String(doc._id),
          invoiceId: doc.invoiceId ? String(doc.invoiceId) : null,
          paymentId: made?.id ?? null,
          feeFrom: "paystack",
        },
        session,
      });
      return made;
    });
    if (payment === false) return false;
    // What Paystack and Fowlex kept is the business's bank charge, so each payment shows what it
    // really brought in. Booked once, after the money is safely in.
    await bookCharges(doc, charges, covered, day, about.what);
    if (payment) await announcePayment(paystackActor(doc, null), payment);
    return true;
  });
}

/**
 * The split of a collection as it landed: by who was asked to pay Paystack's fee (null, before the
 * setting: the business), with Paystack's real fee and what was really paid. No charge of Fowlex's
 * on a top-up.
 */
async function landedCharges(
  doc: Pick<CollectionDoc, "businessId" | "purpose" | "amountKobo" | "invoiceKobo" | "feePaidBy">,
  paidIn: number,
  fee: number,
) {
  const fowlex = doc.purpose !== "top_up";
  if (doc.feePaidBy === "customer") {
    const bill = doc.invoiceKobo ?? doc.amountKobo;
    const asked = await chargesForBusiness(doc.businessId, "payment", bill, undefined, "customer");
    return withPaystackFee(asked, fee, { fowlex, paid: paidIn });
  }
  const charges = await chargesForBusiness(doc.businessId, "payment", paidIn, undefined, "business");
  return withPaystackFee(charges, fee, { fowlex });
}

/**
 * The split of a paid collection as it landed, for its receipt: by its Paystack reference. Null
 * when no paid collection has that reference.
 */
export async function landedChargesOf(reference: string) {
  const doc = await CollectionModel.findOne({ reference, status: "paid" }).lean<CollectionDoc>();
  if (!doc) return null;
  return landedCharges(doc, doc.paidKobo ?? doc.amountKobo, doc.feeKobo ?? 0);
}

/** Past its time with nothing in: a transfer account's own expiry, a checkout's day. */
function stale(doc: CollectionDoc, now: Date) {
  if (doc.expiresAt) return doc.expiresAt < now;
  return !!doc.createdAt && now.getTime() - doc.createdAt.getTime() > CHECKOUT_LIFE_MS;
}

/** Paystack, recording a payment for the business (a payment is the whole business's: no farm). */
function paystackActor(doc: CollectionDoc, invoiceCreatedBy: unknown): CurrentUser {
  return {
    id: String(doc.createdBy ?? invoiceCreatedBy ?? new Types.ObjectId()),
    businessId: String(doc.businessId),
    farmId: "",
    accountId: "",
    access: { allFarms: false, farmIds: [] },
    name: "Paystack",
    email: "",
    role: "owner",
  };
}

/** The ledger's words for a collection: what it was for, and who paid. */
async function describe(doc: CollectionDoc, topUp: boolean) {
  if (topUp) return { purpose: "Top-up of the wallet", counterparty: null, what: "a wallet top-up" };
  const invoice = doc.invoiceId
    ? await InvoiceModel.findById(doc.invoiceId, { number: 1, customerId: 1 }).setOptions({ withDeleted: true }).lean()
    : null;
  const customer = invoice
    ? await CustomerModel.findById(invoice.customerId, { name: 1 }).setOptions({ withDeleted: true }).lean()
    : null;
  const number = invoice?.number ?? "an invoice";
  return {
    purpose: `Payment for ${number}${customer?.name ? ` from ${customer.name}` : ""}`.slice(0, 300),
    counterparty: customer?.name ? { name: customer.name } : null,
    what: number,
  };
}

/**
 * What the business carried for taking the money, as one paid bank-charges expense of the
 * business's on the day the money came: Fowlex's charge, and Paystack's fee when the business pays
 * it (less what the customer paid on top for it). Once per collection.
 */
async function bookCharges(doc: CollectionDoc, charges: Charges, covered: number, day: string, what: string) {
  const paystack = charges.feePaidBy === "customer" ? 0 : Math.max(0, charges.paystackFee - covered);
  const amountKobo = paystack + charges.fowlexCharge;
  if (!(amountKobo > 0)) return;
  const businessId = String(doc.businessId);
  const year = day.slice(0, 4);
  const which = [paystack > 0 && "Paystack fee", charges.fowlexCharge > 0 && "Fowlex's charge"].filter(Boolean);
  try {
    // The business's bank charge, not one farm's.
    await ExpenseModel.create({
      businessId,
      farmId: null,
      createdBy: doc.createdBy ?? null,
      number: `EXP-${year}-${String(await nextSequence(businessId, `expense:${year}`)).padStart(4, "0")}`,
      date: day,
      category: "bank-charges",
      description: `${which.join(" and ")} for taking ${what} (${formatNaira(doc.invoiceKobo ?? doc.amountKobo)})`,
      payeeName: "Paystack",
      amountKobo,
      method: "paystack",
      paymentStatus: "paid",
      paidOn: day,
      source: { kind: "collection-fee", id: doc._id },
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
}

/**
 * The settle pass (/api/cron/wallets, the daily billing job, and a business's Finance page): asks
 * Paystack about every collection still waiting (past the webhook's grace), settling what was paid
 * and letting go of what ran out. Safe on any schedule and from several places at once: each
 * collection settles once. `businessId` limits it to one business. One that fails is logged and
 * tried again next time. How many it settled.
 */
export async function settleWaitingDeposits(now = new Date(), { businessId }: { businessId?: string } = {}) {
  await connectDb();
  const waiting = await asPlatform(() =>
    CollectionModel.find(
      {
        status: "waiting",
        createdAt: { $lte: new Date(now.getTime() - WEBHOOK_GRACE_MS) },
        ...(businessId && { businessId: new Types.ObjectId(businessId) }),
      },
      { reference: 1 },
    )
      .sort({ createdAt: 1 })
      .limit(200)
      .lean(),
  );
  let settled = 0;
  for (const { reference } of waiting) {
    try {
      if (await settleDeposit(reference, now)) settled++;
    } catch (error) {
      console.error("[deposits] settling", reference, error);
    }
  }
  return settled;
}

export type TopUpView = {
  id: string;
  reference: string;
  amountKobo: number;
  method: "card" | "transfer";
  status: "waiting" | "paid" | "expired";
  /** Card: Paystack's checkout to send the owner to. */
  url: string;
  /** Transfer: the one-off account to send it to, until `expiresAt`. */
  accountNumber: string;
  accountName: string;
  bankName: string;
  expiresAt: string;
  /**
   * The split (no charge of Fowlex's on a top-up): the business pays Paystack's fee on top and the
   * wallet gets the whole top-up, or, when the business is set to carry it, the fee comes off it.
   */
  charges: Charges;
};

const topUpView = (c: Record<string, unknown> & CollectionDoc, charges: Charges): TopUpView => ({
  id: String(c._id),
  reference: c.reference,
  amountKobo: c.invoiceKobo ?? c.amountKobo,
  method: c.kind === "checkout" ? "card" : "transfer",
  status: c.status,
  url: String(c.authorizationUrl ?? ""),
  accountNumber: String(c.accountNumber ?? ""),
  accountName: String(c.accountName ?? ""),
  bankName: String(c.bankName ?? ""),
  expiresAt: c.expiresAt ? c.expiresAt.toISOString() : "",
  charges,
});

/** Owners and finance put money in the wallet. */
function mayTopUp(actor: CurrentUser) {
  if (actor.role !== "owner" && actor.role !== "finance")
    throw new HttpError(403, "forbidden", "Only owners and finance can top up the wallet.");
}

async function topUpCharges(businessId: unknown, amount: number, feePaidBy?: FeePayer | null) {
  const charges = await chargesForBusiness(businessId, "payment", amount, undefined, feePaidBy);
  return withPaystackFee(charges, charges.paystackFee, { fowlex: false });
}

/**
 * The business puts money in its own wallet, by card (Paystack's checkout, back to `returnTo`) or
 * by transfer (a one-off account). Saved before Paystack is asked, so nothing paid is ever lost;
 * if Paystack refuses, it's let go, and if it doesn't answer, the settle pass finds out.
 */
export async function startTopUp(
  actor: CurrentUser,
  input: Record<string, unknown>,
  origin: string,
  now = new Date(),
): Promise<TopUpView> {
  mayTopUp(actor);
  await connectDb();
  await requireFeature("online_payments", actor.businessId);
  const amount = input.amountKobo;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < TOP_UP_MIN || amount > TOP_UP_MAX)
    throw new HttpError(
      400,
      "invalid_amount",
      `Top up from ${formatNaira(TOP_UP_MIN)} to ${formatNaira(TOP_UP_MAX)}.`,
      "amountKobo",
    );
  const method = input.method === "card" ? "card" : input.method === "transfer" ? "transfer" : null;
  if (!method) throw new HttpError(400, "invalid", "Choose card or bank transfer.", "method");
  const charges = await topUpCharges(actor.businessId, amount);
  const { walletId, metadata } = await depositMetadata(actor.businessId);
  const reference = `fwx-top-${randomBytes(6).toString("hex")}`;
  const email = actor.email || `wallet+${actor.businessId}@${process.env.PAYSTACK_PLACEHOLDER_DOMAIN || "fowlex.com"}`;
  const expiresAt = method === "transfer" ? new Date(now.getTime() + TOP_UP_MINUTES * 60_000) : null;
  // Paystack's checkout adds its fee itself when the payer pays it; a transfer account asks for it.
  const asked = method === "transfer" ? charges.total : amount;
  const doc = await CollectionModel.create({
    businessId: actor.businessId,
    createdBy: Types.ObjectId.isValid(actor.id) ? actor.id : null,
    purpose: "top_up",
    kind: method === "card" ? "checkout" : "transfer",
    reference,
    amountKobo: asked,
    invoiceKobo: amount,
    feePaidBy: charges.feePaidBy,
    email,
    walletId,
    expiresAt,
  });
  const meta = { ...metadata, purpose: "top_up" };
  try {
    if (method === "card") {
      const { url } = await startCheckout({
        email,
        amountKobo: amount,
        reference,
        callbackUrl: `${origin}/wallet?topup=${doc._id}`,
        metadata: meta,
      });
      await CollectionModel.updateOne({ _id: doc._id }, { $set: { authorizationUrl: url } });
    } else {
      const account = await startTransferCharge({
        email,
        amountKobo: asked,
        reference,
        expiresAt: expiresAt!,
        metadata: meta,
      });
      await CollectionModel.updateOne(
        { _id: doc._id },
        {
          $set: {
            accountNumber: account.accountNumber,
            accountName: account.accountName,
            bankName: account.bankName,
            expiresAt: account.expiresAt,
          },
        },
      );
    }
  } catch (error) {
    await letGo(doc._id, error);
    throw error;
  }
  return topUpView((await CollectionModel.findById(doc._id).lean())! as never, charges);
}

/**
 * Paystack said no to starting it: nothing can be paid into it, so it's let go now. If Paystack
 * just didn't answer, it stays waiting for the job to ask (it may exist there after all).
 */
export async function letGo(id: unknown, error: unknown) {
  if ((error as { status?: number })?.status === 503) return;
  await CollectionModel.updateOne({ _id: id, status: "waiting" }, { $set: { status: "expired" } });
}

/** Has a top-up come in? Asked of Paystack, and booked when it has. */
export async function checkTopUp(actor: CurrentUser, id: string, now = new Date()): Promise<TopUpView> {
  mayTopUp(actor);
  await connectDb();
  const doc = Types.ObjectId.isValid(id)
    ? await CollectionModel.findOne({ _id: id, businessId: actor.businessId, purpose: "top_up" }).lean<CollectionDoc>()
    : null;
  if (!doc) throw new HttpError(404, "not_found", "That top-up isn't here.");
  if (doc.status !== "paid") await settleDeposit(doc.reference, now);
  const fresh = (await CollectionModel.findById(doc._id).lean<CollectionDoc>())!;
  const charges =
    fresh.status === "paid"
      ? await landedCharges(fresh, fresh.paidKobo ?? fresh.amountKobo, fresh.feeKobo ?? 0)
      : await topUpCharges(actor.businessId, fresh.invoiceKobo ?? fresh.amountKobo, fresh.feePaidBy ?? "business");
  return topUpView(fresh as never, charges);
}
