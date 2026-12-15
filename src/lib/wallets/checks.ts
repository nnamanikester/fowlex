import "server-only";

import { Types } from "mongoose";

import { settleDeposit } from "./deposits";
import { syncWithdrawal } from "./withdrawals";
import { adminAction } from "@/lib/admin/audit";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { syncPayout } from "@/lib/payouts/service";
import { asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { CollectionModel } from "@/models/collection";
import { PayoutModel } from "@/models/payout";
import { WithdrawalModel } from "@/models/withdrawal";

/**
 * Money still waiting for Paystack's word, across every business, for the console's Treasury page:
 * customers' payments and top-ups not yet confirmed, and transfers out (payouts and withdrawals) not
 * yet settled. Each can be
 * checked with Paystack (Check, or Check all: the oldest `CHECK_AT_ONCE`), by the same
 * settle-by-reference path as the wallets' settle pass: a payment verified and settled once, a
 * transfer verified and settled, released or reversed once.
 */

/** At most this many in one Check all, oldest first. */
export const CHECK_AT_ONCE = 20;

export type WaitingKind = "payment" | "top_up" | "payout" | "withdrawal";

export type WaitingMoney = {
  kind: WaitingKind;
  id: string;
  reference: string;
  businessId: string;
  businessName: string;
  amountKobo: number;
  /** In plain words: whose payment or transfer it is. */
  about: string;
  status: string;
  createdAt: string;
};

type WaitingDoc = { reference: string; businessId: Types.ObjectId; createdAt: Date };
type Found = { kind: WaitingKind; id: string; reference: string; businessId: string; createdAt: Date };

async function waitingDocs(limit: number) {
  await connectDb();
  return asPlatform(async () => {
    const [collections, payouts, withdrawals] = await Promise.all([
      CollectionModel.find({ status: "waiting" }).sort({ createdAt: 1, _id: 1 }).limit(limit).lean<
        {
          _id: Types.ObjectId;
          businessId: Types.ObjectId;
          purpose?: string | null;
          kind?: string | null;
          reference: string;
          amountKobo: number;
          email: string;
          createdAt: Date;
        }[]
      >(),
      PayoutModel.find({ status: { $in: ["pending", "otp"] } })
        .sort({ createdAt: 1, _id: 1 })
        .limit(limit)
        .lean<
          {
            _id: Types.ObjectId;
            businessId: Types.ObjectId;
            reference: string;
            amountKobo: number;
            status: string;
            recipient: { accountName: string };
            createdAt: Date;
          }[]
        >(),
      // Withdrawals Paystack was asked to send (not those still waiting for an owner or review).
      WithdrawalModel.find({ status: { $in: ["pending", "otp"] }, sentAt: { $ne: null } })
        .sort({ createdAt: 1, _id: 1 })
        .limit(limit)
        .lean<
          {
            _id: Types.ObjectId;
            businessId: Types.ObjectId;
            reference: string;
            amountKobo: number;
            status: string;
            bank: { accountName: string };
            createdAt: Date;
          }[]
        >(),
    ]);
    return { collections, payouts, withdrawals };
  });
}

/** Everything still waiting, oldest first, each with its business named. */
export async function waitingMoney(limit = 100): Promise<WaitingMoney[]> {
  const { collections, payouts, withdrawals } = await waitingDocs(limit);
  const ids = [...new Set([...collections, ...payouts, ...withdrawals].map((d) => String(d.businessId)))];
  const businesses = await asPlatform(() =>
    BusinessModel.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }, { name: 1 }).lean(),
  );
  const name = new Map(businesses.map((b) => [String(b._id), b.name]));
  const rows: WaitingMoney[] = [
    ...collections.map((c) => ({
      kind: (c.purpose === "top_up" ? "top_up" : "payment") as WaitingKind,
      id: String(c._id),
      reference: c.reference,
      businessId: String(c.businessId),
      businessName: name.get(String(c.businessId)) ?? "",
      amountKobo: c.amountKobo,
      about:
        c.purpose === "top_up"
          ? `Top-up by ${c.kind === "checkout" ? "card" : "transfer"}`
          : `Customer paying by ${c.kind === "checkout" ? "card" : "transfer"} (${c.email})`,
      status: "waiting",
      createdAt: c.createdAt.toISOString(),
    })),
    ...payouts.map((p) => ({
      kind: "payout" as const,
      id: String(p._id),
      reference: p.reference,
      businessId: String(p.businessId),
      businessName: name.get(String(p.businessId)) ?? "",
      amountKobo: p.amountKobo,
      about: `Transfer to ${p.recipient.accountName}`,
      status: p.status,
      createdAt: p.createdAt.toISOString(),
    })),
    ...withdrawals.map((w) => ({
      kind: "withdrawal" as const,
      id: String(w._id),
      reference: w.reference,
      businessId: String(w.businessId),
      businessName: name.get(String(w.businessId)) ?? "",
      amountKobo: w.amountKobo,
      about: `Withdrawal to ${w.bank.accountName}`,
      status: w.status,
      createdAt: w.createdAt.toISOString(),
    })),
  ];
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(0, limit);
}

export type Checked = { kind: WaitingKind; id: string; reference: string; status: string };

/** Asks Paystack about one and settles it to match; its status after. Throws when Paystack can't say. */
async function checkOne(f: Found, now: Date): Promise<string> {
  if (f.kind === "payout") return (await syncPayout(f.reference, now))?.status ?? "missing";
  if (f.kind === "withdrawal") return (await syncWithdrawal(f.reference, now))?.status ?? "missing";
  await settleDeposit(f.reference, now);
  const after = await asPlatform(() => CollectionModel.findOne({ _id: f.id }, { status: 1 }).lean());
  return after?.status ?? "missing";
}

/**
 * Check (one: `{ kind, id }`) or Check all (the oldest `CHECK_AT_ONCE` waiting) with Paystack,
 * settling each to match. Paystack failing for one leaves it waiting ("error") and the rest are
 * still checked. One admin audit entry per run (payments.check), with what each came to.
 */
export async function checkWaitingMoney(input: Record<string, unknown>, now = new Date()) {
  const kind = input.kind;
  const id = typeof input.id === "string" ? input.id : null;
  let found: Found[];
  if (id) {
    if (!["payment", "top_up", "payout", "withdrawal"].includes(String(kind)) || !Types.ObjectId.isValid(id))
      throw new HttpError(404, "not_found", "That payment isn't waiting any more.");
    await connectDb();
    const doc = await asPlatform(() =>
      kind === "payout"
        ? PayoutModel.findOne({ _id: id, status: { $in: ["pending", "otp"] } }).lean<WaitingDoc>()
        : kind === "withdrawal"
          ? WithdrawalModel.findOne({
              _id: id,
              status: { $in: ["pending", "otp"] },
              sentAt: { $ne: null },
            }).lean<WaitingDoc>()
          : CollectionModel.findOne({ _id: id, status: "waiting" }).lean<WaitingDoc>(),
    );
    if (!doc) throw new HttpError(404, "not_found", "That payment isn't waiting any more.");
    found = [
      {
        kind: kind as WaitingKind,
        id,
        reference: doc.reference,
        businessId: String(doc.businessId),
        createdAt: doc.createdAt,
      },
    ];
  } else {
    const rows = await waitingMoney(CHECK_AT_ONCE);
    found = rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt) }));
  }
  const checked: Checked[] = [];
  for (const f of found) {
    let status: string;
    try {
      status = await checkOne(f, now);
    } catch (error) {
      // Paystack didn't answer for this one: it stays waiting, and the rest are still checked.
      console.error("[treasury] checking", f.reference, error);
      status = "error";
    }
    checked.push({ kind: f.kind, id: f.id, reference: f.reference, status });
  }
  return adminAction(
    {
      action: "payments.check",
      target: { businessId: id ? found[0].businessId : null, type: id ? String(kind) : "wallet_money", id },
      after: { checked: checked.map(({ kind: k, reference, status }) => ({ kind: k, reference, status })) },
    },
    async () => ({ checked }),
  );
}
