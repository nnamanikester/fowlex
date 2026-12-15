import "server-only";

import { type ClientSession, Types } from "mongoose";

import { HttpError } from "@/lib/auth/guard";
import { connectDb, withTransaction } from "@/lib/db";
import { ALL_BUSINESSES, asPlatform, currentBusiness, TenantError } from "@/lib/tenancy/context";
import { type WalletDoc, WalletModel } from "@/models/wallet";
import {
  type TxCategory,
  type TxDirection,
  type WalletTransactionDoc,
  WalletTransactionModel,
} from "@/models/wallet-transaction";

/**
 * The wallet ledger: the only way a wallet's balance or what it holds ever changes.
 *
 * Every change is one guarded `$inc` on the wallet and the WalletTransaction line that explains it,
 * in one Mongo transaction: both or neither. The guard is in the update's filter, so two changes at
 * once can never both pass it: a debit or hold needs `balance − held ≥ amount + charge` and an
 * active wallet (the platform wallet too: it mirrors Fowlex's Paystack balance, which can't go
 * below zero); a credit always lands (it's money that has already arrived), whatever the wallet's
 * status.
 *
 * - credit / debit: money in or out now.
 * - hold → settle | release: money on its way out (a withdrawal or payout Paystack is sending): held
 *   first (still in the balance, not available), then taken when Paystack confirms, or let go when
 *   it fails.
 * - reverse: undoes a successful line with an opposite one (`reversalOf`), marking it reversed.
 * - post: several legs on different wallets at once, all or nothing (money landing in Paystack is a
 *   platform credit and a business credit).
 * - replay: works every wallet's balance out again from its lines alone.
 *
 * Each takes `session` to join a transaction the caller already has (applying what the money is
 * for in the same commit); without one it opens its own. `currency` is checked against the
 * wallet's on every leg, so money is never moved in the wrong currency.
 *
 * Wallets are reached by their exact ids past the wall between businesses (the platform wallet has
 * no business), so the wall is checked here instead: inside a business, a leg on another business's
 * wallet is refused.
 */

export type LedgerActor = { type: "user" | "platform_user" | "system"; id?: string | null; name?: string };

export type Leg = {
  /** The wallet, as businessWallet()/platformWallet() returned it, or its id. */
  wallet: WalletDoc | Types.ObjectId | string;
  currency: string;
  direction: TxDirection;
  /** Minor units, at least 1. */
  amount: number;
  /** Charges on it (minor units): taken off a credit, added to a debit. */
  charge?: number;
  category: TxCategory;
  purpose?: string;
  counterparty?: { name?: string; bankName?: string; accountNumber?: string; businessId?: unknown } | null;
  paystack?: {
    reference?: string | null;
    transferCode?: string | null;
    transferId?: string | null;
    transactionId?: string | null;
  };
  details?: Record<string, unknown> | null;
};

export type Booking = {
  /** Unique per wallet: the same reference is never booked twice on one wallet. */
  reference: string;
  actor?: LedgerActor;
  session?: ClientSession;
};

type LegInput = Omit<Leg, "direction" | "wallet">;

const SYSTEM: LedgerActor = { type: "system", id: null, name: "Fowlex" };

/** What a line does to the balance: a credit adds amount − charge, a debit takes amount + charge. */
export const netOf = (tx: { direction: string; amount: number; charge?: number | null }) =>
  tx.direction === "credit" ? tx.amount - (tx.charge ?? 0) : -(tx.amount + (tx.charge ?? 0));

const isDuplicate = (error: unknown) => (error as { code?: number })?.code === 11000;
const idOf = (w: Leg["wallet"]) => new Types.ObjectId(String(typeof w === "object" && w && "_id" in w ? w._id : w));

/** Runs `fn` in the caller's transaction, or in a new one. */
const inTransaction = async <T>(session: ClientSession | undefined, fn: (s: ClientSession) => Promise<T>) => {
  await connectDb();
  return session ? fn(session) : withTransaction(fn);
};

function check(leg: Omit<Leg, "wallet">) {
  const charge = leg.charge ?? 0;
  if (!Number.isSafeInteger(leg.amount) || leg.amount < 1)
    throw new HttpError(400, "invalid_amount", "An amount is whole minor units, at least 1.", "amount");
  if (!Number.isSafeInteger(charge) || charge < 0)
    throw new HttpError(400, "invalid_amount", "A charge is whole minor units, never below 0.", "charge");
  if (leg.direction === "credit" && charge > leg.amount)
    throw new HttpError(400, "invalid_amount", "The charges on money in can't be more than the money.", "charge");
}

async function loadWallet(id: Types.ObjectId, session: ClientSession) {
  const wallet = await WalletModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).session(session).lean<WalletDoc>();
  if (!wallet) throw new HttpError(404, "wallet_not_found", "That wallet isn't here.");
  const working = currentBusiness();
  if (working && wallet.ownerType === "business" && String(wallet.businessId) !== working)
    throw new TenantError("A wallet of another business can't be moved from here.");
  return wallet;
}

/** Why a guarded change found nothing to change, as the refusal to give. */
function refusal(wallet: WalletDoc, needed: number) {
  if (wallet.status !== "active")
    return new HttpError(409, "wallet_inactive", `This wallet is ${wallet.status}: nothing can leave it now.`);
  return new HttpError(
    409,
    "insufficient_funds",
    `There isn't enough in the wallet: ${needed} needed, ${wallet.balance - wallet.held} available.`,
  );
}

/** Moves one wallet's balance (and/or what it holds) by a guarded $inc; the wallet after it. */
async function move(
  wallet: WalletDoc,
  { balance = 0, held = 0, needs = 0 }: { balance?: number; held?: number; needs?: number },
  session: ClientSession,
) {
  const filter: Record<string, unknown> = { _id: wallet._id };
  if (needs > 0) {
    filter.status = "active";
    filter.$expr = { $gte: [{ $subtract: ["$balance", "$held"] }, needs] };
  }
  // Settling or letting go of a hold: it must still be held.
  if (held < 0) filter.held = { $gte: -held };
  const after = await WalletModel.findOneAndUpdate(
    filter,
    { $inc: { balance, held, version: 1 } },
    { session, returnDocument: "after", ...ALL_BUSINESSES },
  ).lean<WalletDoc>();
  if (!after) {
    const now = await loadWallet(wallet._id, session);
    if (held < 0) throw new HttpError(409, "not_held", "That money isn't held in the wallet any more.");
    throw refusal(now, needs);
  }
  return after;
}

async function insert(row: Record<string, unknown>, session: ClientSession) {
  try {
    const [made] = await WalletTransactionModel.create([row], { session });
    return made.toObject() as WalletTransactionDoc;
  } catch (error) {
    if (isDuplicate(error))
      throw new HttpError(409, "duplicate_reference", `${String(row.reference)} is already in this wallet's ledger.`);
    throw error;
  }
}

function rowFor(wallet: WalletDoc, leg: Omit<Leg, "wallet">, booking: Booking, extra: Record<string, unknown>) {
  if (leg.currency !== wallet.currency)
    throw new HttpError(400, "wrong_currency", `This wallet is in ${wallet.currency}, not ${leg.currency}.`);
  if (!booking.reference?.trim()) throw new HttpError(400, "invalid", "Every movement has a reference.", "reference");
  const actor = booking.actor ?? SYSTEM;
  return {
    walletId: wallet._id,
    ownerType: wallet.ownerType,
    businessId: wallet.businessId ?? null,
    countryCode: wallet.countryCode,
    currency: wallet.currency,
    mode: wallet.mode,
    direction: leg.direction,
    amount: leg.amount,
    charge: leg.charge ?? 0,
    category: leg.category,
    purpose: leg.purpose ?? "",
    reference: booking.reference,
    counterparty: leg.counterparty ?? null,
    actor: { type: actor.type, id: actor.id ? new Types.ObjectId(actor.id) : null, name: actor.name ?? "" },
    paystack: leg.paystack ?? {},
    details: leg.details ?? null,
    ...extra,
  };
}

/** Books one leg in `session`: the guarded move, then its line. */
async function book(leg: Leg, booking: Booking, session: ClientSession) {
  check(leg);
  const wallet = await loadWallet(idOf(leg.wallet), session);
  const net = netOf(leg);
  const row = rowFor(wallet, leg, booking, {});
  const after = await move(wallet, { balance: net, needs: net < 0 ? -net : 0 }, session);
  return insert(
    {
      ...row,
      status: "success",
      balanceBefore: after.balance - net,
      balanceAfter: after.balance,
      settledAt: new Date(),
    },
    session,
  );
}

/** Money into a wallet now (net of `charge`). */
export const credit = (wallet: Leg["wallet"], leg: LegInput, booking: Booking) =>
  inTransaction(booking.session, (s) => book({ ...leg, wallet, direction: "credit" }, booking, s));

/** Money out of a wallet now (with `charge` on top), refused when there isn't enough available. */
export const debit = (wallet: Leg["wallet"], leg: LegInput, booking: Booking) =>
  inTransaction(booking.session, (s) => book({ ...leg, wallet, direction: "debit" }, booking, s));

/**
 * Several legs on different wallets, all or nothing, under one reference: money landing in
 * Paystack for a business is a platform credit and a business credit; a business paying its
 * subscription from its wallet is a business debit only (the money is already in Paystack).
 */
export async function post({ legs, ...booking }: Booking & { legs: Leg[] }) {
  if (!legs.length) throw new HttpError(400, "invalid", "A posting has at least one leg.");
  const ids = legs.map((l) => String(idOf(l.wallet)));
  if (new Set(ids).size !== ids.length)
    throw new HttpError(400, "invalid", "Each leg of a posting is on its own wallet.");
  return inTransaction(booking.session, async (s) => {
    const rows: WalletTransactionDoc[] = [];
    for (const leg of legs) rows.push(await book(leg, booking, s));
    return rows;
  });
}

/**
 * Sets money aside for something on its way out: still in the balance, no longer available. Its
 * line is `processing` until settle() or release(). Refused when there isn't enough available.
 */
export const hold = (wallet: Leg["wallet"], leg: LegInput, booking: Booking) =>
  inTransaction(booking.session, async (s) => {
    const full = { ...leg, wallet, direction: "debit" as const };
    check(full);
    const w = await loadWallet(idOf(wallet), s);
    const row = rowFor(w, full, booking, {});
    const total = -netOf(full);
    await move(w, { held: total, needs: total }, s);
    return insert({ ...row, status: "processing" }, s);
  });

async function processing(txId: unknown, session: ClientSession) {
  const tx = await WalletTransactionModel.findOne({ _id: String(txId) })
    .setOptions(ALL_BUSINESSES)
    .session(session)
    .lean<WalletTransactionDoc>();
  if (!tx) throw new HttpError(404, "not_found", "That movement isn't in the ledger.");
  if (tx.status !== "processing") throw new HttpError(409, "not_processing", `That movement is ${tx.status} already.`);
  return tx;
}

/** Claims a processing line for its final status; refused when something else got there first. */
async function finish(tx: WalletTransactionDoc, set: Record<string, unknown>, session: ClientSession) {
  const done = await WalletTransactionModel.findOneAndUpdate(
    { _id: tx._id, status: "processing" },
    { $set: { ...set, settledAt: new Date() } },
    { session, returnDocument: "after", ...ALL_BUSINESSES },
  ).lean<WalletTransactionDoc>();
  if (!done) throw new HttpError(409, "not_processing", "That movement was finished already.");
  return done;
}

/** Held money has gone (Paystack confirmed): it leaves the balance and stops being held, together. */
export const settle = (
  txId: unknown,
  { paystack, session }: { paystack?: Leg["paystack"]; session?: ClientSession } = {},
) =>
  inTransaction(session, async (s) => {
    const tx = await processing(txId, s);
    const wallet = await loadWallet(tx.walletId, s);
    const total = -netOf(tx);
    const after = await move(wallet, { balance: -total, held: -total }, s);
    const ids = Object.fromEntries(Object.entries(paystack ?? {}).map(([k, v]) => [`paystack.${k}`, v]));
    return finish(
      tx,
      { status: "success", balanceBefore: after.balance + total, balanceAfter: after.balance, ...ids },
      s,
    );
  });

/** Held money didn't go (Paystack refused, or it was called off): it's available again. */
export const release = (
  txId: unknown,
  {
    status = "failed",
    failure = "",
    session,
  }: { status?: "failed" | "cancelled"; failure?: string; session?: ClientSession } = {},
) =>
  inTransaction(session, async (s) => {
    const tx = await processing(txId, s);
    const wallet = await loadWallet(tx.walletId, s);
    await move(wallet, { held: netOf(tx) }, s);
    return finish(tx, { status, failure }, s);
  });

/**
 * Undoes a successful line with its opposite (`reversalOf` it): the same change to the balance the
 * other way (its net, charges included, as the reversal's amount), marking it reversed. Reversing
 * money in takes it back out, so it's refused when it's been spent.
 */
export const reverse = (
  txId: unknown,
  { purpose, actor, session }: { purpose?: string; actor?: LedgerActor; session?: ClientSession } = {},
) =>
  inTransaction(session, async (s) => {
    const tx = await WalletTransactionModel.findOne({ _id: String(txId) })
      .setOptions(ALL_BUSINESSES)
      .session(s)
      .lean<WalletTransactionDoc>();
    if (!tx) throw new HttpError(404, "not_found", "That movement isn't in the ledger.");
    if (tx.status !== "success")
      throw new HttpError(
        409,
        "not_reversible",
        `Only a successful movement can be reversed; this one is ${tx.status}.`,
      );
    // Exactly what it did to the balance, the other way: its charges included, none of their own.
    const net = netOf(tx);
    if (net === 0) throw new HttpError(409, "not_reversible", "That movement didn't change the balance.");
    const reversal = await book(
      {
        wallet: tx.walletId,
        currency: tx.currency,
        direction: net > 0 ? "debit" : "credit",
        amount: Math.abs(net),
        charge: 0,
        category: "reversal",
        purpose: purpose ?? `Reversal: ${tx.purpose || tx.reference}`,
        counterparty: tx.counterparty ?? null,
        details: { reversalOf: String(tx._id) },
      },
      { reference: `${tx.reference}:reversal`, actor },
      s,
    );
    const linked = await WalletTransactionModel.findOneAndUpdate(
      { _id: tx._id, status: "success" },
      { $set: { status: "reversed", reversedBy: reversal._id } },
      { session: s, ...ALL_BUSINESSES },
    );
    if (!linked) throw new HttpError(409, "not_reversible", "That movement was reversed already.");
    return reversal;
  });

/** A wallet's lines, newest first. */
export async function transactionsOf(walletId: unknown, limit = 50) {
  await connectDb();
  return WalletTransactionModel.find({ walletId: String(walletId) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean<WalletTransactionDoc[]>();
}

export type Replayed = {
  walletId: string;
  stored: { balance: number; held: number };
  rebuilt: { balance: number; held: number };
  matches: boolean;
};

/**
 * Works out every wallet's balance and what it holds again from its lines alone (success and
 * reversed lines move the balance; processing debits are held), and says whether each matches
 * what's stored. `fix` writes the rebuilt figures over any that don't: a repair, for after a
 * restore; normal running never needs it. `walletIds` limits it to those wallets.
 */
export async function replay({ walletIds, fix = false }: { walletIds?: unknown[]; fix?: boolean } = {}) {
  await connectDb();
  const only = walletIds ? { _id: { $in: walletIds.map((id) => new Types.ObjectId(String(id))) } } : {};
  return asPlatform(async () => {
    const wallets = await WalletModel.find(only, { balance: 1, held: 1 }).lean<WalletDoc[]>();
    const sums = await WalletTransactionModel.aggregate<{ _id: Types.ObjectId; balance: number; held: number }>([
      ...(walletIds ? [{ $match: { walletId: only._id } }] : []),
      {
        $project: {
          walletId: 1,
          net: {
            $cond: [
              { $eq: ["$direction", "credit"] },
              { $subtract: ["$amount", "$charge"] },
              { $multiply: [{ $add: ["$amount", "$charge"] }, -1] },
            ],
          },
          moves: { $in: ["$status", ["success", "reversed"]] },
          holds: { $eq: ["$status", "processing"] },
        },
      },
      {
        $group: {
          _id: "$walletId",
          balance: { $sum: { $cond: ["$moves", "$net", 0] } },
          held: { $sum: { $cond: ["$holds", { $multiply: ["$net", -1] }, 0] } },
        },
      },
    ]);
    const byWallet = new Map(sums.map((s) => [String(s._id), s]));
    const out: Replayed[] = [];
    for (const w of wallets) {
      const sum = byWallet.get(String(w._id));
      const rebuilt = { balance: sum?.balance ?? 0, held: sum?.held ?? 0 };
      const matches = rebuilt.balance === w.balance && rebuilt.held === w.held;
      out.push({ walletId: String(w._id), stored: { balance: w.balance, held: w.held }, rebuilt, matches });
      if (fix && !matches) await WalletModel.updateOne({ _id: w._id }, { $set: rebuilt, $inc: { version: 1 } });
    }
    return out;
  });
}
