import "server-only";

import { Types } from "mongoose";

import { credit, debit, replay, reverse } from "./ledger";
import { platformWallet, walletMode } from "./service";
import { isFunding, PAYSTACK_REGION, type Reconciled } from "./treasury";
import { adminAction } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { paystackMode } from "@/lib/paystack/client";
import { getBalance, type LedgerRow, readLedger, referenceOfRow } from "@/lib/paystack/transfers";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { PaystackLedgerRowModel } from "@/models/paystack-ledger-row";
import { type TreasuryDoc, TreasuryModel } from "@/models/treasury";
import type { WalletMode } from "@/models/wallet";
import { type WalletTransactionDoc, WalletTransactionModel } from "@/models/wallet-transaction";

/**
 * Reconciling (5.10): Fowlex's Paystack ledger against the platform wallet, row by row.
 *
 * Each Paystack ledger row since the wallets opened is read once (kept as a `PaystackLedgerRow`)
 * and given a key: the reference of the transaction, transfer or refund behind it (asked of
 * Paystack's transactions, transfers and refunds), `ledger:<id>` for funding, else `row:<id>`. Each
 * platform wallet line that moved its balance has a key too: the Paystack reference it was booked
 * with (a reversal with what it reverses, a staff correction with the key it corrects). Key by key,
 * what Paystack moved must equal what the platform wallet moved; any key that doesn't (a Paystack row
 * Fowlex never booked, a line Paystack never moved, or different amounts) is a difference, kept on
 * the Treasury as an alert with the rows on both sides until it's put right: a correction (an
 * adjustment, wallet.correct), a link of Paystack's rows to a line booked under another key, or a
 * reversal of a line booked by mistake. Transfers made from the Paystack Dashboard and Paystack's
 * service charges show here, never booked silently.
 *
 * Runs daily (/api/cron/reconcile; on Vercel Pro it can run several times a day), and from the
 * Treasury page's Reconcile now.
 */

export type { Reconciled };
/** One key's mismatch; `differenceKobo` is Paystack less the platform wallet: what a correction books. */
export type Difference = Reconciled["differences"][number];
type DiffRow = Difference["paystackRows"][number];
type DiffLine = Difference["platformLines"][number];

/** At most this many differences are kept on the alert, largest first. */
const KEEP = 100;

const netOf = (t: { direction: string; amount: number; charge?: number | null }) =>
  t.direction === "credit" ? t.amount - (t.charge ?? 0) : -(t.amount + (t.charge ?? 0));

/** The key a platform wallet line is matched by. */
export function lineKey(t: Pick<WalletTransactionDoc, "reference" | "paystack" | "details">) {
  const corrects = (t.details as { reconciles?: string } | null)?.reconciles;
  if (corrects) return corrects;
  if (t.reference.startsWith("ledger:")) return t.reference;
  return `ref:${t.paystack?.reference || t.reference.replace(/:reversal$/, "")}`;
}

/** The key a Paystack ledger row is matched by (asking Paystack for its record's reference). */
export async function rowKey(row: Pick<LedgerRow, "id" | "differenceKobo" | "model" | "reason" | "modelRow">) {
  if (isFunding(row)) return `ledger:${row.id}`;
  const reference = await referenceOfRow(row.model, row.modelRow);
  return reference ? `ref:${reference}` : `row:${row.id}`;
}

const stateOf = (mode: WalletMode) => TreasuryModel.findOne({ mode }).lean<TreasuryDoc>();

/** Reads Paystack's new ledger rows since the last run, each kept once with its key. */
async function readNewRows(mode: WalletMode, state: TreasuryDoc) {
  const opened = state.opening!.at;
  const rows = (await readLedger(state.reconciledUpTo ?? opened)).filter((r) => r.at > opened);
  for (const row of rows) {
    if (await PaystackLedgerRowModel.exists({ mode, rowId: row.id })) continue;
    await PaystackLedgerRowModel.updateOne(
      { mode, rowId: row.id },
      {
        $setOnInsert: {
          at: row.at,
          differenceKobo: row.differenceKobo,
          balanceKobo: Number.isFinite(row.balanceKobo) ? row.balanceKobo : null,
          reason: row.reason,
          model: row.model,
          modelRow: row.modelRow,
          key: await rowKey(row),
        },
      },
      { upsert: true },
    );
  }
  const newest = rows.at(-1)?.at;
  if (newest) await TreasuryModel.updateOne({ mode }, { $set: { reconciledUpTo: newest } });
}

/**
 * Reconciles this mode's platform wallet with Paystack (see the top of this file) and keeps the
 * result on the Treasury. Null before the wallets are open, or without Paystack.
 */
export async function reconcileTreasury(now = new Date()): Promise<Reconciled | null> {
  await connectDb();
  if (paystackMode() === "off") return null;
  const mode = walletMode();
  const state = await stateOf(mode);
  if (!state?.opening) return null;
  await readNewRows(mode, state);
  const links = new Map((state.links ?? []).map((l) => [l.paystackKey, l.toKey]));
  const platform = await platformWallet(PAYSTACK_REGION, { mode });
  const [rows, lines, paystackKobo, [replayed]] = await Promise.all([
    PaystackLedgerRowModel.find({ mode, at: { $gt: state.opening.at } })
      .sort({ at: 1 })
      .lean(),
    WalletTransactionModel.find({
      walletId: platform._id,
      status: { $in: ["success", "reversed"] },
      settledAt: { $gt: state.opening.at },
      reference: { $not: /^opening:/ },
    })
      .setOptions(ALL_BUSINESSES)
      .sort({ settledAt: 1 })
      .lean<WalletTransactionDoc[]>(),
    getBalance(),
    replay({ walletIds: [platform._id] }),
  ]);
  type Side = { paystack: number; platform: number; rows: DiffRow[]; lines: DiffLine[] };
  const byKey = new Map<string, Side>();
  const side = (key: string) => {
    let s = byKey.get(key);
    if (!s) byKey.set(key, (s = { paystack: 0, platform: 0, rows: [], lines: [] }));
    return s;
  };
  for (const r of rows) {
    const s = side(links.get(r.key) ?? r.key);
    s.paystack += r.differenceKobo;
    s.rows.push({ id: r.rowId, at: r.at.toISOString(), differenceKobo: r.differenceKobo, reason: r.reason ?? "" });
  }
  for (const t of lines) {
    const s = side(lineKey(t));
    const net = netOf(t);
    s.platform += net;
    s.lines.push({
      id: String(t._id),
      at: (t.settledAt ?? t.createdAt).toISOString(),
      netKobo: net,
      purpose: t.purpose ?? "",
      reference: t.reference,
    });
  }
  const differences: Difference[] = [];
  let matched = 0;
  for (const [key, s] of byKey) {
    if (s.paystack === s.platform) {
      matched++;
      continue;
    }
    differences.push({
      key,
      label: s.lines[0]?.purpose || s.rows[0]?.reason || key,
      paystackKobo: s.paystack,
      platformKobo: s.platform,
      differenceKobo: s.paystack - s.platform,
      paystackRows: s.rows,
      platformLines: s.lines,
    });
  }
  differences.sort((a, b) => Math.abs(b.differenceKobo) - Math.abs(a.differenceKobo));
  const result: Reconciled = {
    at: now.toISOString(),
    mode,
    paystackKobo,
    platformKobo: platform.balance,
    differenceKobo: paystackKobo - platform.balance,
    matched,
    ledgerMatches: replayed.matches,
    differences: differences.slice(0, KEEP),
  };
  await TreasuryModel.updateOne({ mode }, { $set: { reconcile: result, paystackKobo, syncedAt: now } });
  return result;
}

/** The last reconcile, as the Treasury page shows it. */
export async function lastReconcile(mode: WalletMode = walletMode()): Promise<Reconciled | null> {
  await connectDb();
  return ((await stateOf(mode))?.reconcile as Reconciled | null) ?? null;
}

const reasonOf = (input: Record<string, unknown>) => (typeof input.reason === "string" ? input.reason : "");

async function differenceOf(key: unknown) {
  const last = await lastReconcile();
  const found = last?.differences.find((d) => d.key === key);
  if (!found) throw new HttpError(404, "not_found", "That difference isn't open any more. Reconcile again.");
  return found;
}

/**
 * Puts a difference right with an adjustment on the platform wallet (wallet.correct, a reason,
 * audited): a credit or debit of `amountKobo` (Paystack less the wallet, as the difference says,
 * unless staff give another), booked against the difference's key, then reconciles again.
 */
export async function correctDifference(input: Record<string, unknown>, now = new Date()) {
  const d = await differenceOf(input.key);
  const amount = typeof input.amountKobo === "number" ? input.amountKobo : d.differenceKobo;
  if (!Number.isSafeInteger(amount) || amount === 0)
    throw new HttpError(400, "invalid_amount", "A correction is a whole amount, not nothing.", "amountKobo");
  const mode = walletMode();
  const admin = currentAdmin();
  await adminAction(
    {
      action: "wallet.correct",
      kind: "reconcile",
      target: { type: "treasury", id: d.key },
      reason: reasonOf(input),
      before: { paystackKobo: d.paystackKobo, platformKobo: d.platformKobo },
      after: { amountKobo: amount },
    },
    async (session) => {
      const platform = await platformWallet(PAYSTACK_REGION, { mode, session });
      const leg = {
        currency: PAYSTACK_REGION.currency,
        amount: Math.abs(amount),
        category: "adjustment" as const,
        purpose: `Correction: ${d.label}`.slice(0, 300),
        details: { reconciles: d.key, reason: reasonOf(input) },
      };
      const booking = {
        reference: `correction:${d.key}:${now.getTime()}`,
        actor: { type: "platform_user" as const, id: admin!.id, name: admin!.name },
        session,
      };
      return amount > 0 ? credit(platform, leg, booking) : debit(platform, leg, booking);
    },
  );
  return reconcileTreasury(now);
}

/**
 * Links a difference made only of Paystack rows to the line Fowlex booked for them under another key
 * (wallet.correct, a reason, audited), then reconciles again: they match from then on.
 */
export async function linkDifference(input: Record<string, unknown>, now = new Date()) {
  const d = await differenceOf(input.key);
  const to = String(input.toKey ?? "");
  const last = (await lastReconcile())!;
  if (!d.paystackRows.length || d.platformLines.length)
    throw new HttpError(409, "not_linkable", "Only Paystack rows Fowlex has no line for can be linked.");
  if (!last.differences.some((x) => x.key === to && x.platformLines.length))
    throw new HttpError(400, "invalid", "Choose a difference with Fowlex's line to link it to.", "toKey");
  const mode = walletMode();
  const admin = currentAdmin();
  await adminAction(
    {
      action: "wallet.correct",
      kind: "reconcile_link",
      target: { type: "treasury", id: d.key },
      reason: reasonOf(input),
      after: { paystackKey: d.key, toKey: to },
    },
    (session) =>
      TreasuryModel.updateOne(
        { mode },
        { $push: { links: { paystackKey: d.key, toKey: to, byName: admin?.name, at: now } } },
        { session },
      ),
  );
  return reconcileTreasury(now);
}

/**
 * Reverses a platform wallet line booked by mistake (wallet.correct, a reason, audited), then
 * reconciles again.
 */
export async function reverseLine(input: Record<string, unknown>, now = new Date()) {
  const id = String(input.lineId ?? "");
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, "not_found", "That line isn't in the platform wallet.");
  const line = await WalletTransactionModel.findOne({ _id: id, ownerType: "platform" })
    .setOptions(ALL_BUSINESSES)
    .lean<WalletTransactionDoc>();
  if (!line) throw new HttpError(404, "not_found", "That line isn't in the platform wallet.");
  const admin = currentAdmin();
  await adminAction(
    {
      action: "wallet.correct",
      kind: "reverse",
      target: { type: "wallet_transaction", id },
      reason: reasonOf(input),
      before: { status: line.status, amount: line.amount, reference: line.reference },
    },
    (session) =>
      reverse(id, {
        purpose: `Reversed: ${line.purpose || line.reference}`.slice(0, 300),
        actor: { type: "platform_user", id: admin!.id, name: admin!.name },
        session,
      }),
  );
  return reconcileTreasury(now);
}
