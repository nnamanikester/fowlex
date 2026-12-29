import "server-only";

import { Types } from "mongoose";

import { listSubscriptions, monthlyKobo } from "@/lib/billing/admin";
import { priceOf, type PriceDeal } from "@/lib/billing/price";
import type { Interval, SubscriptionStatus } from "@/lib/billing/status";
import { type PlanView, toPlanView } from "@/lib/plans/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { DealModel } from "@/models/deal";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";

import { type PlanShare } from "./keys";

// ---------------------------------------------------------------------------------------------
// What the records say

type SubRow = {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  planId: Types.ObjectId;
  interval: Interval;
  farmsPaidFor?: number;
  status: SubscriptionStatus;
  statusChangedAt?: Date | null;
  pausedAt?: Date | null;
  cancelledAt?: Date | null;
  trialEndsAt?: Date | null;
  pastDueSince?: Date | null;
  createdAt: Date;
};
type PayRow = {
  businessId: Types.ObjectId;
  status: string;
  planId: Types.ObjectId | null;
  interval: Interval;
  farms: number;
  periodStart: Date | null;
  periodEnd: Date | null;
  amountKobo: number;
  vatKobo: number;
  paidAt: Date | null;
  createdAt: Date;
};
type DealRow = PriceDeal & { businessId: Types.ObjectId; startsAt: Date; endsAt: Date | null; endedAt: Date | null };

type Book = {
  subs: SubRow[];
  /** Successful subscription payments, by business, oldest period first. */
  paid: Map<string, PayRow[]>;
  failed: PayRow[];
  plans: Map<string, PlanView>;
  deals: Map<string, DealRow[]>;
};

export async function readBook(): Promise<Book> {
  const [subs, payments, plans, deals] = await Promise.all([
    SubscriptionModel.find(
      {},
      {
        businessId: 1,
        planId: 1,
        interval: 1,
        farmsPaidFor: 1,
        status: 1,
        statusChangedAt: 1,
        pausedAt: 1,
        cancelledAt: 1,
        trialEndsAt: 1,
        pastDueSince: 1,
        createdAt: 1,
      },
    ).lean<SubRow[]>(),
    BillingPaymentModel.find(
      { kind: "subscription", status: { $in: ["success", "failed"] } },
      {
        businessId: 1,
        status: 1,
        planId: 1,
        interval: 1,
        farms: 1,
        periodStart: 1,
        periodEnd: 1,
        amountKobo: 1,
        vatKobo: 1,
        paidAt: 1,
        createdAt: 1,
      },
    ).lean<PayRow[]>(),
    PlanModel.find({}).lean(),
    DealModel.find({}, { businessId: 1, kind: 1, value: 1, applies: 1, startsAt: 1, endsAt: 1, endedAt: 1 }).lean<
      DealRow[]
    >(),
  ]);
  const paid = new Map<string, PayRow[]>();
  for (const p of payments.filter((x) => x.status === "success").sort((a, b) => +startOf(a) - +startOf(b))) {
    const key = String(p.businessId);
    paid.set(key, [...(paid.get(key) ?? []), p]);
  }
  const byBusiness = new Map<string, DealRow[]>();
  for (const d of deals) byBusiness.set(String(d.businessId), [...(byBusiness.get(String(d.businessId)) ?? []), d]);
  return {
    subs,
    paid,
    failed: payments.filter((p) => p.status === "failed"),
    plans: new Map(plans.map((p) => [String(p._id), toPlanView(p as Parameters<typeof toPlanView>[0])])),
    deals: byBusiness,
  };
}

/** When a payment's period begins (a checkout's is when it was paid). */
const startOf = (p: PayRow) => p.periodStart ?? p.paidAt ?? p.createdAt;

/** The deal in force for a business at `at` (as dealAt, from what's loaded). */
export function dealIn(deals: DealRow[] | undefined, at: Date): PriceDeal | null {
  const deal = (deals ?? [])
    .filter((d) => d.startsAt <= at && (!d.endsAt || d.endsAt > at) && (!d.endedAt || d.endedAt > at))
    .sort((a, b) => +b.startsAt - +a.startsAt)[0];
  return deal ? { kind: deal.kind, value: deal.value, applies: deal.applies } : null;
}

/**
 * What one subscription brought in a month at `at` (before now), and its plan: from the period it
 * had paid for then, or, for one being chased to pay now, its terms since it fell due. Null when it
 * wasn't earning (not yet paid for, cancelled, paused, or between periods unpaid).
 */
function earningAt(book: Book, sub: SubRow, at: Date): { monthly: number; plan: string } | null {
  if (sub.cancelledAt && sub.cancelledAt <= at) return null;
  if (sub.pausedAt && sub.pausedAt <= at) return null;
  const covering = [...(book.paid.get(String(sub.businessId)) ?? [])]
    .reverse()
    .find((p) => startOf(p) <= at && (!p.periodEnd || at < p.periodEnd));
  const chased =
    !covering && ["past_due", "grace"].includes(sub.status) && !!sub.pastDueSince && sub.pastDueSince <= at;
  if (!covering && !chased) return null;
  const terms = covering
    ? { planId: covering.planId ?? sub.planId, interval: covering.interval, farms: covering.farms }
    : { planId: sub.planId, interval: sub.interval, farms: sub.farmsPaidFor ?? 1 };
  const plan = book.plans.get(String(terms.planId));
  if (!plan) return null;
  const price = priceOf({
    plan,
    interval: terms.interval,
    farms: terms.farms,
    deal: dealIn(book.deals.get(String(sub.businessId)), at),
    settings: { vatOn: false, vatRate: 0 },
  });
  return { monthly: monthlyKobo(price.afterDeal, terms.interval), plan: plan.name };
}

export type Standing = { mrr: number; paying: number; trials: number; byPlan: PlanShare[] | null };

const sharesOf = (rows: { plan: string; monthly: number }[]): PlanShare[] => {
  const by = new Map<string, PlanShare>();
  for (const r of rows) {
    if (r.monthly <= 0) continue;
    const share = by.get(r.plan) ?? { plan: r.plan, mrrKobo: 0, businesses: 0 };
    share.mrrKobo += r.monthly;
    share.businesses += 1;
    by.set(r.plan, share);
  }
  return [...by.values()].sort((a, b) => b.mrrKobo - a.mrrKobo || a.plan.localeCompare(b.plan));
};

/** How subscriptions stood at a moment before now. */
export function standingAt(book: Book, at: Date): Standing {
  const rows: { plan: string; monthly: number }[] = [];
  let trials = 0;
  for (const sub of book.subs) {
    if (sub.createdAt > at) continue;
    const earning = earningAt(book, sub, at);
    if (earning) rows.push(earning);
    else if (sub.trialEndsAt && at < sub.trialEndsAt && !(sub.cancelledAt && sub.cancelledAt <= at)) trials++;
  }
  return {
    mrr: rows.reduce((sum, r) => sum + r.monthly, 0),
    paying: rows.filter((r) => r.monthly > 0).length,
    trials,
    byPlan: sharesOf(rows),
  };
}

/** How subscriptions stand now: the Subscriptions list's own figures. */
export async function standingNow(): Promise<Standing & { pastDue: number }> {
  const { rows, mrrKobo, counts } = await listSubscriptions();
  return {
    mrr: mrrKobo,
    paying: rows.filter((r) => r.mrrKobo > 0).length,
    trials: counts.trialing,
    byPlan: sharesOf(rows.map((r) => ({ plan: r.plan, monthly: r.mrrKobo }))),
    // The Subscriptions list counts grace in past due already.
    pastDue: counts.past_due,
  };
}

const within = (d: Date | null | undefined, from: Date, to: Date) => !!d && d >= from && d <= to;

/** Trials that ended between two moments, and how many of them paid. */
export function trialsEnded(book: Book, from: Date, to: Date, now: Date) {
  const end = to < now ? to : now;
  let ended = 0;
  let converted = 0;
  for (const sub of book.subs) {
    if (!within(sub.trialEndsAt, from, end)) continue;
    ended++;
    const paid = (book.paid.get(String(sub.businessId)) ?? []).some(
      (p) => p.amountKobo > 0 && !!p.paidAt && p.paidAt >= sub.createdAt && p.paidAt <= now,
    );
    if (paid) converted++;
  }
  return { ended, converted, rate: ended ? Math.round((converted / ended) * 1000) / 10 : 0 };
}

/** Businesses that had paid and stopped between two moments: cancelled, or read-only after failing to pay. */
export function churnedIn(book: Book, from: Date, to: Date) {
  let churned = 0;
  for (const sub of book.subs) {
    const stoppedAt = sub.cancelledAt ?? (sub.status === "read_only" ? sub.statusChangedAt : null);
    if (!within(stoppedAt, from, to)) continue;
    const hadPaid = (book.paid.get(String(sub.businessId)) ?? []).some(
      (p) => p.amountKobo > 0 && !!p.paidAt && p.paidAt < stoppedAt!,
    );
    if (hadPaid) churned++;
  }
  return churned;
}

export function failedIn(book: Book, from: Date, to: Date) {
  const rows = book.failed.filter((p) => within(p.createdAt, from, to));
  return { count: rows.length, amountKobo: rows.reduce((s, p) => s + p.amountKobo, 0) };
}

export function vatIn(book: Book, from: Date, to: Date) {
  let vat = 0;
  for (const list of book.paid.values()) for (const p of list) if (within(p.paidAt, from, to)) vat += p.vatKobo;
  return vat;
}
