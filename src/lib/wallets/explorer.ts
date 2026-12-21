import "server-only";

import { Types } from "mongoose";

import { netOf } from "./ledger";
import { walletMode } from "./mode";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import {
  TX_CATEGORIES,
  TX_STATUSES,
  type WalletTransactionDoc,
  WalletTransactionModel,
} from "@/models/wallet-transaction";

/**
 * The money ledger in the console (plan step 7.6), read only, in this server's mode (test money and
 * live money are never mixed):
 *
 * - searchLedger: every wallet's lines, the platform wallet's and each business's, newest first,
 *   found by reference, purpose, counterparty or business name, and narrowed by whose wallet, kind
 *   and status, a page at a time.
 * - feeRates: what Paystack really kept, by kind of movement, over a period: its fees on the
 *   platform wallet's lines against the money they moved, as a rate.
 * - failedTransfers: payouts and withdrawals Paystack didn't send, newest first, with why.
 *
 * Corrections stay where they are (src/lib/wallets/reconcile.ts): a reversing entry or an
 * adjustment, with a reason, never an edit.
 */

export const LEDGER_PAGE = 50;

export type LedgerRow = {
  id: string;
  at: string;
  owner: "platform" | "business";
  /** "Fowlex" for the platform wallet; the business's name otherwise. */
  ownerName: string;
  businessId: string | null;
  direction: "credit" | "debit";
  amountKobo: number;
  chargeKobo: number;
  /** What it did to the wallet's balance: amount less charge in, amount plus charge out. */
  netKobo: number;
  category: string;
  status: string;
  reference: string;
  purpose: string;
  counterparty: string;
  failure: string;
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type LedgerQuery = { q?: string; owner?: string; category?: string; status?: string; before?: string };

/** A page of ledger lines for `query`, newest first, and where the next page starts (`next`). */
export async function searchLedger(query: LedgerQuery = {}, limit = LEDGER_PAGE) {
  await connectDb();
  return asPlatform(async () => {
    const filter: Record<string, unknown> = { mode: walletMode() };
    if (query.owner === "platform" || query.owner === "business") filter.ownerType = query.owner;
    if ((TX_CATEGORIES as readonly string[]).includes(query.category ?? "")) filter.category = query.category;
    if ((TX_STATUSES as readonly string[]).includes(query.status ?? "")) filter.status = query.status;
    const before = query.before && !Number.isNaN(Date.parse(query.before)) ? new Date(query.before) : null;
    if (before) filter.createdAt = { $lt: before };
    const text = (query.q ?? "").trim().slice(0, 100);
    if (text) {
      const like = { $regex: escape(text), $options: "i" };
      const named = await BusinessModel.find({ name: like }, { _id: 1 }).limit(50).lean();
      filter.$or = [
        { reference: like },
        { purpose: like },
        { "counterparty.name": like },
        { "paystack.reference": like },
        ...(named.length ? [{ businessId: { $in: named.map((b) => b._id) } }] : []),
      ];
    }
    const lines = await WalletTransactionModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean();
    const rows = await rowsOf(lines.slice(0, limit));
    return { rows, next: lines.length > limit ? rows.at(-1)!.at : null };
  });
}

type Line = WalletTransactionDoc;

/** Ledger lines as the console shows them, each business by its name. */
async function rowsOf(page: Line[]): Promise<LedgerRow[]> {
  const ids = [...new Set(page.map((l) => String(l.businessId ?? "")).filter(Boolean))];
  const names = new Map(
    (await BusinessModel.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }, { name: 1 }).lean()).map(
      (b) => [String(b._id), b.name],
    ),
  );
  return page.map((l) => ({
    id: String(l._id),
    at: l.createdAt.toISOString(),
    owner: l.ownerType as LedgerRow["owner"],
    ownerName: l.ownerType === "platform" ? "Fowlex" : (names.get(String(l.businessId)) ?? "A business"),
    businessId: l.businessId ? String(l.businessId) : null,
    direction: l.direction as LedgerRow["direction"],
    amountKobo: l.amount,
    // What the line charged: the gap between the money and what it did to the balance.
    chargeKobo: Math.abs(netOf(l) - (l.direction === "credit" ? l.amount : -l.amount)),
    netKobo: netOf(l),
    category: l.category,
    status: l.status,
    reference: l.reference,
    purpose: l.purpose,
    counterparty: l.counterparty?.name ?? "",
    failure: l.failure,
  }));
}

export type FeeRate = { category: string; count: number; amountKobo: number; feeKobo: number; ratePercent: number };

/**
 * What Paystack kept, by kind, from `from` to `to`: on the platform wallet (Paystack's balance)
 * every settled line's charge is Paystack's fee on that movement, so the rate is fees over money.
 */
export async function feeRates(from: Date, to: Date): Promise<FeeRate[]> {
  await connectDb();
  return asPlatform(async () => {
    const rows = await WalletTransactionModel.aggregate<{ _id: string; count: number; amount: number; fee: number }>([
      {
        $match: {
          mode: walletMode(),
          ownerType: "platform",
          status: { $in: ["success", "reversed"] },
          createdAt: { $gte: from, $lte: to },
        },
      },
      { $group: { _id: "$category", count: { $sum: 1 }, amount: { $sum: "$amount" }, fee: { $sum: "$charge" } } },
      { $sort: { amount: -1 } },
    ]);
    return rows.map((r) => ({
      category: r._id,
      count: r.count,
      amountKobo: r.amount,
      feeKobo: r.fee,
      // Two decimals of a percent: 1.5% of ₦10,000 reads 1.5.
      // Every line moves at least 1 kobo, so a kind always has money.
      ratePercent: Math.round((r.fee / r.amount) * 10_000) / 100,
    }));
  });
}

/** A page of the payouts and withdrawals Paystack didn't send, newest first, with why, and the total. */
export async function failedTransfers(ask: Partial<PageAsk> = {}): Promise<Paged<LedgerRow>> {
  await connectDb();
  const want = { page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE };
  return asPlatform(async () => {
    const filter = {
      mode: walletMode(),
      status: "failed" as const,
      category: { $in: ["payout" as const, "withdrawal" as const] },
    };
    const [lines, total] = await Promise.all([
      WalletTransactionModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipOf(want)).limit(want.size).lean(),
      WalletTransactionModel.countDocuments(filter),
    ]);
    return pagedOf(await rowsOf(lines), total, want);
  });
}
