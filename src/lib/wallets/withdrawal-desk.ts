import "server-only";

import { Types } from "mongoose";

import { available, businessWallet } from "./service";
import {
  accountProblem,
  reviewWithdrawal,
  syncWithdrawal,
  withdrawalRules,
  withdrawalView,
  type WithdrawalView,
} from "./withdrawals";
import { REASON_MIN } from "@/lib/admin/audit";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { regionOfBusiness } from "@/lib/money/region";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { WalletSecurityModel } from "@/models/wallet-security";
import { type WithdrawalDoc, WithdrawalModel, type WithdrawalStatus } from "@/models/withdrawal";

/**
 * The console's Withdrawals desk (the withdrawals redo): the queue in plain views with counts and
 * pages from the server; what needs a decision now and how much money waits; each withdrawal's risk
 * in words (a new bank account, a first withdrawal, an amount far above the business's usual, many
 * at once, a new device), scored so the plainly safe ones can be approved together; and one
 * withdrawal's story with Paystack's word on it.
 */

const DAY = 86_400_000;
type Lean = WithdrawalDoc & { _id: Types.ObjectId; createdAt: Date };

export const WITHDRAWAL_VIEWS = {
  review: ["review"],
  approval: ["approval"],
  processing: ["pending", "otp"],
  paid: ["success"],
  failed: ["failed"],
  reversed: ["reversed"],
  closed: ["rejected", "expired", "cancelled"],
  all: [],
} satisfies Record<string, WithdrawalStatus[]>;
export type WithdrawalDeskView = keyof typeof WITHDRAWAL_VIEWS;
const isView = (v: unknown): v is WithdrawalDeskView => typeof v === "string" && v in WITHDRAWAL_VIEWS;

export type RiskSignal = { kind: string; label: string; weight: number };
export type Risk = { level: "low" | "medium" | "high"; signals: RiskSignal[] };

export type DeskWithdrawal = WithdrawalView & {
  businessId: string;
  businessName: string;
  frozen: boolean;
  risk: Risk;
  retryOf: string | null;
  retriedAs: string | null;
};

/** What's known about each business, to read its withdrawals against. */
type Context = {
  /** Its successful withdrawals' average, over the last 180 days; null with none. */
  usualKobo: number | null;
  /** The accounts its withdrawals were paid into (ever). */
  paidInto: string[];
  bankChangedAt: Date | null;
  frozen: boolean;
};

async function contextOf(businessIds: string[], now: Date) {
  const ids = [...new Set(businessIds)].map((id) => new Types.ObjectId(id));
  const [history, accounts, security] = await Promise.all([
    WithdrawalModel.aggregate<{ _id: Types.ObjectId; avg: number }>([
      {
        $match: {
          businessId: { $in: ids },
          status: "success",
          createdAt: { $gt: new Date(now.getTime() - 180 * DAY) },
        },
      },
      { $group: { _id: "$businessId", avg: { $avg: "$amountKobo" } } },
    ]).option(ALL_BUSINESSES),
    WithdrawalModel.aggregate<{ _id: Types.ObjectId; accounts: string[] }>([
      { $match: { businessId: { $in: ids }, status: "success" } },
      { $group: { _id: "$businessId", accounts: { $addToSet: "$bank.accountNumber" } } },
    ]).option(ALL_BUSINESSES),
    WalletSecurityModel.find({ businessId: { $in: ids } }, { businessId: 1, bankChangedAt: 1, frozen: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean(),
  ]);
  const usual = new Map(history.map((h) => [String(h._id), Math.round(h.avg)]));
  const paid = new Map(accounts.map((a) => [String(a._id), a.accounts]));
  const sec = new Map(security.map((s) => [String(s.businessId), s]));
  return (id: string): Context => ({
    usualKobo: usual.get(id) ?? null,
    paidInto: paid.get(id) ?? [],
    bankChangedAt: sec.get(id)?.bankChangedAt ?? null,
    frozen: !!sec.get(id)?.frozen,
  });
}

const naira = (kobo: number) => formatMoney(kobo, "NGN").replace(/\.00$/, "");
const days = (ms: number) => Math.max(0, Math.round(ms / DAY));

/**
 * Why a withdrawal deserves a look, in plain words, each weighed: low (a first small one, nothing
 * else) can be approved with others; medium needs a glance; high needs a careful look.
 */
export function riskOf(
  w: Pick<Lean, "amountKobo" | "reviewReasons" | "createdAt" | "device"> & { bank: { accountNumber: string } },
  c: Context,
): Risk {
  const signals: RiskSignal[] = [];
  const reasons = w.reviewReasons as string[];
  // A new account only counts where money went elsewhere before: the first account set isn't a change.
  if (c.paidInto.length && !c.paidInto.includes(w.bank.accountNumber)) {
    const ms =
      c.bankChangedAt && c.bankChangedAt <= w.createdAt ? w.createdAt.getTime() - c.bankChangedAt.getTime() : null;
    const d = ms === null ? 0 : days(ms);
    const when =
      ms === null || ms > 30 * DAY
        ? ""
        : d
          ? `, changed ${d} day${d === 1 ? "" : "s"} before`
          : ", changed hours before";
    signals.push({ kind: "new_bank", label: `To a bank account never paid before${when}`, weight: 3 });
  }
  // A first withdrawal is one with nothing paid out before: never with a new account beside it (that
  // needs a payment to another account first), and not once one has been paid since it was flagged.
  else if (reasons.includes("first") && !c.paidInto.length)
    signals.push({ kind: "first", label: "Their first withdrawal", weight: 1 });
  if (c.usualKobo) {
    const times = w.amountKobo / c.usualKobo;
    if (times >= 3)
      signals.push({
        kind: "amount",
        label: `${times >= 10 ? Math.round(times) : times.toFixed(1)}× their usual (${naira(c.usualKobo)})`,
        weight: times >= 5 ? 3 : 2,
      });
    else if (reasons.includes("large"))
      signals.push({ kind: "amount", label: "Above the amount Fowlex reviews", weight: 2 });
  } else if (reasons.includes("large"))
    signals.push({ kind: "amount", label: "Above the amount Fowlex reviews", weight: 2 });
  if (reasons.includes("many")) signals.push({ kind: "speed", label: "Several asked for within an hour", weight: 2 });
  if (reasons.includes("new_device")) {
    const ua = w.device?.userAgent ?? "";
    const what = /iPhone|iPad/.test(ua)
      ? "an iPhone"
      : /Android/.test(ua)
        ? "an Android phone"
        : /Mac|Windows|Linux/.test(ua)
          ? "a computer"
          : "a device";
    signals.push({ kind: "device", label: `From ${what} they haven't used before`, weight: 2 });
  }
  const score = signals.reduce((n, s) => n + s.weight, 0);
  return {
    level: score >= 4 ? "high" : score >= 2 ? "medium" : "low",
    signals: signals.sort((a, b) => b.weight - a.weight),
  };
}

async function rowsOf(docs: Lean[], now: Date): Promise<DeskWithdrawal[]> {
  const ids = docs.map((d) => String(d.businessId));
  const [names, context] = await Promise.all([
    BusinessModel.find({ _id: { $in: ids } }, { name: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean(),
    contextOf(ids, now),
  ]);
  const nameOf = new Map(names.map((b) => [String(b._id), b.name]));
  return docs.map((d) => {
    const c = context(String(d.businessId));
    return {
      ...withdrawalView(d),
      businessId: String(d.businessId),
      businessName: nameOf.get(String(d.businessId)) ?? "",
      frozen: c.frozen,
      risk: riskOf(d, c),
      retryOf: d.retryOf ? String(d.retryOf) : null,
      retriedAs: d.retriedAs ? String(d.retriedAs) : null,
    };
  });
}

/**
 * The desk: one page of a view (newest first; the review queue oldest first, as it's worked), the
 * total in it, counts by view, and the strip: what needs a decision and how much money waits, the
 * oldest waiting, what's with a second owner and on its way, and what failed this week.
 */
export async function withdrawalDesk(
  { view = "review", q = "", page = 1, size = 25 }: { view?: string; q?: string; page?: number; size?: number } = {},
  now = new Date(),
) {
  await connectDb();
  const chosen: WithdrawalDeskView = isView(view) ? view : "review";
  const pageSize = Math.min(100, Math.max(5, Math.floor(size) || 25));
  const at = Math.max(1, Math.floor(page) || 1);
  return asPlatform(async () => {
    const words = q.trim();
    const matching = words
      ? (
          await BusinessModel.find(
            { name: { $regex: words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
            { _id: 1 },
          )
            .setOptions(ALL_BUSINESSES)
            .lean()
        ).map((b) => b._id)
      : null;
    const base = matching ? { businessId: { $in: matching } } : {};
    const statuses = WITHDRAWAL_VIEWS[chosen] as WithdrawalStatus[];
    const filter = statuses.length ? { ...base, status: { $in: statuses } } : base;
    const [docs, total, byStatus, failedWeek, queue] = await Promise.all([
      WithdrawalModel.find(filter)
        .sort({ createdAt: chosen === "review" ? 1 : -1, _id: 1 })
        .skip((at - 1) * pageSize)
        .limit(pageSize)
        .lean<Lean[]>(),
      WithdrawalModel.countDocuments(filter),
      WithdrawalModel.aggregate<{ _id: WithdrawalStatus; n: number; kobo: number; oldest: Date }>([
        { $match: { ...base, deletedAt: null } },
        { $group: { _id: "$status", n: { $sum: 1 }, kobo: { $sum: "$amountKobo" }, oldest: { $min: "$createdAt" } } },
      ]),
      WithdrawalModel.countDocuments({
        status: { $in: ["failed", "reversed"] },
        retriedAs: null,
        createdAt: { $gt: new Date(now.getTime() - 7 * DAY) },
      }),
      // The whole queue (it's short), to say how much of it is plainly safe.
      WithdrawalModel.find({ status: "review" }).sort({ createdAt: 1 }).limit(500).lean<Lean[]>(),
    ]);
    const risk = { high: 0, medium: 0, low: 0 };
    for (const r of await rowsOf(queue, now)) risk[r.risk.level]++;
    const of = new Map(byStatus.map((s) => [s._id, s]));
    const sum = (list: WithdrawalStatus[], k: "n" | "kobo") => list.reduce((n, s) => n + (of.get(s)?.[k] ?? 0), 0);
    const counts = Object.fromEntries(
      (Object.keys(WITHDRAWAL_VIEWS) as WithdrawalDeskView[]).map((v) => [
        v,
        v === "all" ? byStatus.reduce((n, s) => n + s.n, 0) : sum(WITHDRAWAL_VIEWS[v] as WithdrawalStatus[], "n"),
      ]),
    ) as Record<WithdrawalDeskView, number>;
    const oldest = of.get("review")?.oldest ?? null;
    return {
      rows: await rowsOf(docs, now),
      page: at,
      size: pageSize,
      total,
      // The table's totals row: every withdrawal in the view and search, not just the page.
      sums: {
        amountKobo: byStatus
          .filter((s) => !statuses.length || statuses.includes(s._id))
          .reduce((n, s) => n + s.kobo, 0),
      },
      counts,
      strip: {
        decisions: counts.review,
        waitingKobo: sum(["review"], "kobo"),
        oldestHours: oldest ? Math.floor((now.getTime() - new Date(oldest).getTime()) / 3_600_000) : null,
        withOwner: counts.approval,
        withOwnerKobo: sum(["approval"], "kobo"),
        processingKobo: sum(["pending", "otp"], "kobo"),
        failedThisWeek: failedWeek,
        risk,
      },
    };
  });
}

/**
 * One withdrawal in full: its risk in words, the wallet it comes from, its story (asked for, a second
 * owner, Fowlex's decision, sent, how Paystack answered, sent again), every console action on it,
 * and the business's limits it was checked against.
 */
export async function withdrawalDetail(id: string, now = new Date()) {
  await connectDb();
  const w = Types.ObjectId.isValid(id)
    ? await WithdrawalModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean<Lean>()
    : null;
  if (!w) throw new HttpError(404, "not_found", "That withdrawal isn't here.");
  const [[row], audits, wallet, region] = await Promise.all([
    rowsOf([w], now),
    AdminAuditModel.find({ "target.type": "withdrawal", "target.id": String(w._id) })
      .sort({ at: 1 })
      .lean(),
    businessWallet(String(w.businessId)),
    regionOfBusiness(String(w.businessId)),
  ]);
  const rules = await withdrawalRules(region);
  const events: {
    at: string;
    title: string;
    detail: string;
    tone: "neutral" | "info" | "success" | "warning" | "danger";
  }[] = [
    {
      at: w.createdAt.toISOString(),
      title: `${w.requestedBy.name} asked for ${naira(w.amountKobo)}`,
      detail: [
        w.device?.userAgent && `From ${w.device.userAgent.split(")")[0].replace("Mozilla/5.0 (", "")}`,
        w.device?.ip && `at ${w.device.ip}`,
      ]
        .filter(Boolean)
        .join(" "),
      tone: "info",
    },
  ];
  if (w.approval?.at)
    events.push({
      at: w.approval.at.toISOString(),
      title: `Approved by ${w.approval.by?.name ?? "a second owner"}`,
      detail: "",
      tone: "success",
    });
  if (w.decision)
    events.push({
      at: w.decision.at.toISOString(),
      title: `${w.decision.approved ? "Approved" : "Rejected"} by ${w.decision.by}`,
      detail: w.decision.reason,
      tone: w.decision.approved ? "success" : "danger",
    });
  if (w.sentAt)
    events.push({
      at: w.sentAt.toISOString(),
      title: "Sent to Paystack",
      detail: w.transferCode ? `Transfer ${w.transferCode}` : "",
      tone: "neutral",
    });
  if (["rejected", "expired", "cancelled"].includes(w.status))
    events.push({
      at: (w.settledAt ?? w.decision?.at ?? w.createdAt).toISOString(),
      title: `Closed: ${w.status}; the money is back in the wallet`,
      // A rejection's reason is on the decision already.
      detail: w.status === "rejected" ? "" : w.failure,
      tone: "neutral",
    });
  else if (w.settledAt)
    events.push({
      at: w.settledAt.toISOString(),
      title:
        w.status === "success"
          ? "Paid into the bank account"
          : w.status === "reversed"
            ? "Returned by the bank"
            : "The transfer failed",
      detail: w.failure,
      tone: w.status === "success" ? "success" : "danger",
    });
  // Sent again after it failed: last, as it happened after everything above.
  for (const a of audits.filter((x) => x.kind === "retry"))
    events.push({
      at: new Date(a.at).toISOString(),
      title: `Sent again by ${a.adminName} (Fowlex)`,
      detail: a.reason,
      tone: "info",
    });
  return {
    withdrawal: row,
    wallet: { availableKobo: available(wallet), currency: wallet.currency },
    paystack: {
      transferCode: w.transferCode ?? null,
      sentAt: w.sentAt ? w.sentAt.toISOString() : null,
      status: w.status,
      /** Paystack can be asked about it: sent, and not finished. */
      checkable: !!w.sentAt && ["pending", "otp"].includes(w.status),
    },
    /**
     * For a failed one: "send_again" when it can be sent again (a passing failure, not yet retried),
     * "fix_bank" when it failed because of the account itself, so the owners must fix it first.
     */
    retry:
      w.status !== "failed" || w.retriedAs
        ? null
        : accountProblem(w.failure as string)
          ? ("fix_bank" as const)
          : ("send_again" as const),
    rules: { reviewAboveKobo: rules.reviewAboveMinor, maxPerDayKobo: rules.maxPerDayMinor },
    events,
  };
}

/** Asks Paystack about a sent withdrawal and settles it to match; the withdrawal after. */
export async function checkWithdrawal(id: string, now = new Date()) {
  await connectDb();
  const w = Types.ObjectId.isValid(id)
    ? await WithdrawalModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean<Lean>()
    : null;
  if (!w) throw new HttpError(404, "not_found", "That withdrawal isn't here.");
  await syncWithdrawal(w.reference, now);
  return withdrawalDetail(id, now);
}

/**
 * Approves many low-risk withdrawals at once (withdrawal.review), each on its own with the same
 * reason and audited; any that isn't low-risk or waiting is skipped, with why.
 */
export async function bulkApprove(input: Record<string, unknown>, now = new Date()) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const ids = Array.isArray(input.ids)
    ? [...new Set(input.ids.filter((x): x is string => typeof x === "string" && Types.ObjectId.isValid(x)))]
    : [];
  if (!ids.length || ids.length > 100) throw new HttpError(400, "invalid", "Choose from 1 to 100 withdrawals.", "ids");
  await connectDb();
  const docs = await WithdrawalModel.find({ _id: { $in: ids } })
    .setOptions(ALL_BUSINESSES)
    .lean<Lean[]>();
  const rows = new Map((await rowsOf(docs, now)).map((r) => [r.id, r]));
  let approved = 0;
  const skipped: { id: string; business: string; why: string }[] = [];
  for (const id of ids) {
    const r = rows.get(id);
    if (!r) skipped.push({ id, business: "", why: "Not found." });
    else if (r.status !== "review") skipped.push({ id, business: r.businessName, why: "It isn't waiting for review." });
    else if (r.risk.level !== "low") skipped.push({ id, business: r.businessName, why: "It needs a look of its own." });
    else
      try {
        await reviewWithdrawal(id, { approve: true, reason }, now);
        approved++;
      } catch (e) {
        skipped.push({ id, business: r.businessName, why: (e as Error).message });
      }
  }
  return { approved, skipped };
}
