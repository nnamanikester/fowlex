import "server-only";

import { Types } from "mongoose";

import { available, businessWallet } from "./service";
import { HttpError } from "@/lib/auth/guard";
import { paletteFor } from "@/lib/brand/palette";
import { toCsv } from "@/lib/csv";
import { addDays, type DateRange, isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { COLORS, naira, newDoc, pdfDay } from "@/lib/pdf";
import { entitlementsOf } from "@/lib/plans/entitlements";
import type { WalletSort } from "./sorts";
import { mongoSort, type PageAsk, type Paged, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { readSettings } from "@/lib/settings/service";
import { type WalletDoc, type WalletMode } from "@/models/wallet";
import { type WalletTransactionDoc, WalletTransactionModel } from "@/models/wallet-transaction";

/**
 * The business's wallet page (5.9): its figures, every movement with its charges, and statements.
 *
 * A movement's money: `amount` and `charge` as booked; `net` is what it did to the balance (a
 * credit adds amount − charge, a debit takes amount + charge). Held money (a payout or withdrawal on
 * its way) shows as processing with no balance after it until Paystack settles it. Movements that
 * changed the balance are ordered by when they did (`settledAt`), so each `balanceAfter` follows the
 * one before, and the last is the wallet's balance.
 */

export type WalletLine = {
  id: string;
  /** When it moved the balance (or, still held, when it was asked for). */
  at: string;
  direction: "credit" | "debit";
  category: string;
  purpose: string;
  reference: string;
  status: string;
  amount: number;
  charge: number;
  /** What it did to the balance: + in, − out; 0 while it's only held. */
  net: number;
  balanceAfter: number | null;
  counterparty: string;
};

const MOVED: ("success" | "reversed")[] = ["success", "reversed"];

const line = (t: WalletTransactionDoc): WalletLine => {
  const moved = (MOVED as string[]).includes(t.status) && t.balanceAfter !== null;
  const signed = t.direction === "credit" ? t.amount - (t.charge ?? 0) : -(t.amount + (t.charge ?? 0));
  return {
    id: String(t._id),
    at: (t.settledAt ?? t.createdAt).toISOString(),
    direction: t.direction,
    category: t.category,
    purpose: t.purpose ?? "",
    reference: t.reference,
    status: t.status,
    amount: t.amount,
    charge: t.charge ?? 0,
    net: moved ? signed : 0,
    balanceAfter: moved ? (t.balanceAfter as number) : null,
    counterparty: t.counterparty?.name ?? "",
  };
};

/** A Lagos day's start, as a moment (Lagos is UTC+1 all year). */
const startOf = (day: string) => new Date(`${day}T00:00:00+01:00`);

/** A range of Lagos days, checked: from the 1st of this month to today when unsaid. */
export function walletRange(range: Partial<DateRange>, today = lagosToday()): DateRange {
  const from = range.from || `${today.slice(0, 7)}-01`;
  const to = range.to || today;
  if (!isISODate(from) || !isISODate(to))
    throw new HttpError(400, "invalid_range", "Choose the days as YYYY-MM-DD.", "from");
  if (from > to) throw new HttpError(400, "invalid_range", "The first day comes before the last.", "from");
  return { from, to };
}

async function walletOf(businessId: string): Promise<WalletDoc> {
  await connectDb();
  return businessWallet(businessId);
}

/** Lines that moved the balance, in the order they did, between two moments. */
const movedBetween = (walletId: Types.ObjectId, after: Date | null, before: Date) =>
  WalletTransactionModel.find({
    walletId,
    status: { $in: MOVED },
    balanceAfter: { $ne: null },
    settledAt: { ...(after && { $gte: after }), $lt: before },
  })
    .sort({ settledAt: 1, _id: 1 })
    .lean<WalletTransactionDoc[]>();

export type WalletLineFilters = Partial<DateRange> & {
  /** One kind of movement (its category: payment, payout, withdrawal…). */
  kind?: string;
  direction?: "credit" | "debit";
  /** Words in what it was for, its reference or who it was with. */
  q?: string;
};

export { WALLET_SORTS } from "./sorts";
const SORT_FIELDS: Record<WalletSort, string> = { what: "purpose", when: "at", amount: "amount", charges: "charge" };

/** The wallet list's filters as its address and API name them (`from`, `to`, `kind`, `direction`, `q`). */
export function walletFiltersOf(params: URLSearchParams): WalletLineFilters {
  const value = (name: string) => params.get(name)?.trim() || undefined;
  return {
    from: value("from"),
    to: value("to"),
    kind: value("kind"),
    direction: value("direction") as WalletLineFilters["direction"],
    q: value("q"),
  };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A page of the wallet's movements in a range of days, newest first (by when it moved the balance,
 * or was asked for while still held), filtered by kind, direction and words in the database, with
 * the total that match: the wallet page's table. `sort` orders the whole match by a column instead,
 * `_id` breaking ties so pages never repeat or skip a line.
 */
export async function walletPage(
  businessId: string,
  { kind, direction, q, ...range }: WalletLineFilters,
  ask: PageAsk,
  today = lagosToday(),
  sort?: SortAsk<WalletSort>,
): Promise<Paged<WalletLine>> {
  const { from, to } = walletRange(range, today);
  if (direction && direction !== "credit" && direction !== "debit")
    throw new HttpError(400, "invalid", "Choose money in or money out.", "direction");
  const wallet = await walletOf(businessId);
  const start = startOf(from);
  const end = startOf(addDays(to, 1));
  const words = q?.trim();
  const [found] = await WalletTransactionModel.aggregate<{ rows: WalletTransactionDoc[]; total: { n: number }[] }>([
    {
      $match: {
        walletId: wallet._id,
        $or: [
          { status: { $in: MOVED }, balanceAfter: { $ne: null }, settledAt: { $gte: start, $lt: end } },
          { status: { $nin: MOVED }, createdAt: { $gte: start, $lt: end } },
        ],
        ...(kind && { category: kind }),
        ...(direction && { direction }),
        ...(words && {
          $and: [
            {
              $or: ["purpose", "reference", "counterparty.name"].map((field) => ({
                [field]: { $regex: escape(words), $options: "i" },
              })),
            },
          ],
        }),
      },
    },
    { $addFields: { at: { $ifNull: ["$settledAt", "$createdAt"] } } },
    {
      $facet: {
        rows: [
          { $sort: mongoSort(sort, SORT_FIELDS, { at: -1, _id: -1 }) },
          { $skip: skipOf(ask) },
          { $limit: ask.size },
        ],
        total: [{ $count: "n" }],
      },
    },
  ]);
  return pagedOf(found.rows.map(line), found.total[0]?.n ?? 0, ask);
}

export type WalletOverview = {
  currency: string;
  mode: WalletMode;
  balance: number;
  held: number;
  available: number;
  /** This month (Lagos), what came in (net of charges) and went out (with them). */
  monthIn: number;
  monthOut: number;
  month: DateRange;
};

/** The wallet's figures for the top of its page. */
export async function walletOverview(businessId: string, today = lagosToday()): Promise<WalletOverview> {
  const wallet = await walletOf(businessId);
  const month = walletRange({}, today);
  const moved = await movedBetween(wallet._id, startOf(month.from), startOf(addDays(month.to, 1)));
  const sum = (dir: string) => moved.filter((t) => t.direction === dir).reduce((n, t) => n + Math.abs(line(t).net), 0);
  return {
    currency: wallet.currency,
    mode: wallet.mode,
    balance: wallet.balance,
    held: wallet.held,
    available: available(wallet),
    monthIn: sum("credit"),
    monthOut: sum("debit"),
    month,
  };
}

export type WalletStatement = {
  currency: string;
  range: DateRange;
  opening: number;
  moneyIn: number;
  moneyOut: number;
  closing: number;
  /** Oldest first, each with the balance after it. */
  lines: WalletLine[];
};

/**
 * The wallet's statement for a range of days: the balance at the start (after the last movement
 * before it), every movement that changed the balance in it, oldest first, and the balance at the
 * end. To today, the closing balance is the wallet's.
 */
export async function walletStatement(
  businessId: string,
  range: Partial<DateRange> = {},
  today = lagosToday(),
): Promise<WalletStatement> {
  const r = walletRange(range, today);
  const wallet = await walletOf(businessId);
  const [before] = await WalletTransactionModel.find({
    walletId: wallet._id,
    status: { $in: MOVED },
    balanceAfter: { $ne: null },
    settledAt: { $lt: startOf(r.from) },
  })
    .sort({ settledAt: -1, _id: -1 })
    .limit(1)
    .lean<WalletTransactionDoc[]>();
  const lines = (await movedBetween(wallet._id, startOf(r.from), startOf(addDays(r.to, 1)))).map(line);
  const opening = before?.balanceAfter ?? 0;
  return {
    currency: wallet.currency,
    range: r,
    opening,
    moneyIn: lines.filter((l) => l.net > 0).reduce((n, l) => n + l.net, 0),
    moneyOut: lines.filter((l) => l.net < 0).reduce((n, l) => n - l.net, 0),
    closing: lines.at(-1)?.balanceAfter ?? opening,
    lines,
  };
}

const CATEGORY: Record<string, string> = {
  deposit: "Top-up",
  payment: "Payment in",
  payout: "Payment out",
  withdrawal: "Withdrawal",
  fee: "Fee",
  charge: "Charge",
  funding: "Funding",
  reversal: "Reversal",
  adjustment: "Correction",
  subscription: "Fowlex subscription",
};
export const categoryLabel = (c: string) => CATEGORY[c] ?? c;

/** The statement as CSV: one row per movement, money in naira, with the balances either end. */
export function walletStatementCsv(s: WalletStatement) {
  const n = (kobo: number) => (kobo / 100).toFixed(2);
  return toCsv(
    ["Date", "Type", "Details", "Reference", "Amount", "Charges", "In", "Out", "Balance"],
    [
      [s.range.from, "", "Balance at the start", "", "", "", "", "", n(s.opening)],
      ...s.lines.map((l) => [
        lagosToday(new Date(l.at)),
        categoryLabel(l.category),
        l.purpose,
        l.reference,
        n(l.amount),
        n(l.charge),
        l.net > 0 ? n(l.net) : "",
        l.net < 0 ? n(-l.net) : "",
        n(l.balanceAfter as number),
      ]),
      [s.range.to, "", "Balance at the end", "", "", "", n(s.moneyIn), n(s.moneyOut), n(s.closing)],
    ],
  );
}

/** The statement as a PDF in the business's own brand. */
export async function walletStatementPdf(businessId: string, range: Partial<DateRange> = {}, today = lagosToday()) {
  const s = await walletStatement(businessId, range, today);
  const settings = await readSettings(businessId);
  const name = settings.businessName || "Farm";
  const doc = await newDoc({
    title: `Wallet statement ${name}`,
    kind: "Wallet statement",
    reference: `${pdfDay(s.range.from)} to ${pdfDay(s.range.to)}`,
    brand: {
      name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      colours: paletteFor(settings, await entitlementsOf(businessId)),
    },
  });
  doc.facts([
    { label: "At the start", value: naira(s.opening) },
    { label: "Money in", value: naira(s.moneyIn) },
    { label: "Money out", value: naira(s.moneyOut) },
    { label: "At the end", value: naira(s.closing), strong: true },
  ]);
  const muted = (text: string) => ({ text, color: COLORS.muted });
  doc.table({
    columns: [
      { header: "Date", width: 70 },
      { header: "Details" },
      { header: "In", width: 76, align: "right" },
      { header: "Out", width: 76, align: "right" },
      { header: "Balance", width: 84, align: "right" },
    ],
    rows: [
      [muted(pdfDay(s.range.from)), muted("Balance at the start"), "", "", naira(s.opening)],
      ...s.lines.map((l) => [
        pdfDay(lagosToday(new Date(l.at))),
        `${categoryLabel(l.category)}${l.purpose ? `: ${l.purpose}` : ""}${l.charge ? ` (charges ${naira(l.charge)})` : ""}`,
        l.net > 0 ? naira(l.net) : "",
        l.net < 0 ? naira(-l.net) : "",
        naira(l.balanceAfter as number),
      ]),
    ],
    size: 9,
    empty: "Nothing moved in these days.",
  });
  doc.due("In the wallet", naira(s.closing), { note: `on ${pdfDay(s.range.to)}` });
  const bytes = await doc.save(`${name} · Wallet statement`);
  return {
    statement: s,
    bytes,
    filename: `Wallet statement ${s.range.from} to ${s.range.to}.pdf`,
  };
}
