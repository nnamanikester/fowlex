import "server-only";

import { Types } from "mongoose";

import { listSubscriptions, monthlyKobo } from "@/lib/billing/admin";
import { priceOf, type PriceDeal } from "@/lib/billing/price";
import type { Interval, SubscriptionStatus } from "@/lib/billing/status";
import { type PeriodRange, monthIn, shiftDay } from "@/lib/analytics/period";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { type PlanView, toPlanView } from "@/lib/plans/service";
import { type AdminRole, canAdmin } from "@/lib/admin/permissions";
import { STEADY_LOG_DAYS, STEADY_OPEN_DAYS } from "@/lib/admin/dashboard-keys";
import { asPlatform } from "@/lib/tenancy/context";
import { walletMode } from "@/lib/wallets/mode";
import { position } from "@/lib/wallets/platform";
import { PAYSTACK_REGION } from "@/lib/wallets/treasury";
import { ActivityDayModel } from "@/models/activity-day";
import { BatchModel } from "@/models/batch";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { DailyLogModel } from "@/models/daily-log";
import { DealModel } from "@/models/deal";
import { FarmModel } from "@/models/farm";
import { type MetricSnapshot, MetricSnapshotModel } from "@/models/metric-snapshot";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";
import { UserModel } from "@/models/user";
import { WalletTransactionModel } from "@/models/wallet-transaction";

/**
 * The company's numbers for the console's dashboard (plan step 7.1), each worked out from the real
 * records for a period, with the period before for its change and a series for its trend. Days and
 * months are Lagos's.
 *
 * Two kinds of number:
 * - **At a moment** (how things stand): monthly recurring revenue, the yearly run rate, paying
 *   businesses, trials, money held for businesses, Fowlex's own money. The period's figure is at
 *   its end; the change is against the end of the period before; each point of the trend is at the
 *   end of its day or month. Now (a period that ends today) is read live.
 * - **Over a period** (what happened): trial-to-paid, churn, failed payments, new sign-ups, VAT
 *   collected, Fowlex's charges earned. The figure is the period's total; the change is against
 *   the period before's; each point is its day's or month's.
 *
 * Definitions (written on the dashboard too), after Stripe Billing's:
 * - **Monthly recurring revenue (MRR):** what every subscription that's paying, or being chased to
 *   pay (active, past due, in grace), and isn't paused, brings in a month: its price after its
 *   deal, before VAT (priceOf), a yearly price spread over twelve. Now, it's exactly the
 *   Subscriptions list's monthly revenue (listSubscriptions). Before now, a subscription counts
 *   from what it paid for then: the plan, interval and farms of the period paid for that covers the
 *   moment (or, for one being chased now, since it fell due), priced with its deal at that moment.
 * - **Yearly run rate:** MRR × 12.
 * - **Paying businesses:** subscriptions counted in MRR with more than ₦0 a month (a 100% deal
 *   isn't paying).
 * - **Trials:** trialing now; before now, those whose trial had begun and not yet ended.
 * - **Trial to paid:** of the trials that ended in the period, the share that paid Fowlex (a
 *   successful subscription payment of more than ₦0, by now).
 * - **Churn:** businesses that had paid and stopped in the period: cancelled, or read-only after
 *   their payments failed. A trial that ends or is cancelled without ever paying isn't churn (trial
 *   to paid counts it). Its rate is against the paying businesses at the period's start.
 * - **Failed payments:** subscription charges that didn't go through in the period.
 * - **New sign-ups:** businesses made in the period.
 * - **VAT collected:** the VAT on successful subscription payments in the period (refunded ones
 *   left out).
 * - **Money held for businesses:** every business wallet together (in this server's mode): money
 *   Fowlex owes businesses.
 * - **Fowlex's own money (profit or loss):** the platform wallet (Fowlex's Paystack balance) less
 *   what's held for businesses (src/lib/wallets/platform.ts). Negative is a loss, shown as it is.
 * - **History:** a day the daily billing job snapshotted (MetricSnapshot) reads from its snapshot;
 *   any other day before now is rebuilt from the records, as above.
 * - **Fowlex's charges earned:** on money that moved through wallets (payments in, deposits, payouts,
 *   withdrawals), what the platform wallet kept beyond what businesses got: Fowlex's charge, net of
 *   any difference in Paystack's fee.
 */

export const AT_MOMENT = ["mrr", "arr", "paying", "trials", "held", "ours"] as const;
export const OVER_PERIOD = ["trialToPaid", "churn", "failedPayments", "signUps", "vat", "charges"] as const;
export type MetricKey = (typeof AT_MOMENT)[number] | (typeof OVER_PERIOD)[number];

/** Whether an address names one of the dashboard's numbers (`?metric=`). */
export const isMetricKey = (raw: unknown): raw is MetricKey =>
  (AT_MOMENT as readonly unknown[]).includes(raw) || (OVER_PERIOD as readonly unknown[]).includes(raw);

/** The numbers about Fowlex's revenue and money: only for roles that read billing or treasury. */
export const MONEY_METRICS: MetricKey[] = ["mrr", "arr", "paying", "vat", "failedPayments", "held", "ours", "charges"];

/**
 * Whether a staff role may see Fowlex's revenue and money on the dashboard: those that read
 * payments or change subscriptions (billing), or mind wallets and treasury.
 */
export const seesMoney = (role: AdminRole) =>
  (["payments.read", "subscription.change", "wallet.correct", "treasury.withdraw"] as const).some((a) =>
    canAdmin(role, a),
  );

/**
 * The dashboard's numbers as `role` may see them: without revenue and money (the figures, and
 * revenue by plan) for a role that doesn't read billing or treasury. Done on the server, so those
 * figures never reach that browser.
 */
export function metricsFor(role: AdminRole, data: CompanyMetrics): VisibleMetrics {
  if (seesMoney(role)) return { ...data, money: true };
  const metrics: Partial<Record<MetricKey, Metric>> = {};
  for (const [key, m] of Object.entries(data.metrics) as [MetricKey, Metric][])
    if (!MONEY_METRICS.includes(key)) metrics[key] = m;
  return { ...data, metrics, byPlan: [], money: false };
}

export type VisibleMetrics = Omit<CompanyMetrics, "metrics"> & {
  metrics: Partial<Record<MetricKey, Metric>>;
  /** Whether revenue and money are in it. */
  money: boolean;
};

/** A point on a trend: its days, a label, and the figure. */
export type Point = { from: string; to: string; value: number };

export type Metric = {
  key: MetricKey;
  value: number;
  previous: number;
  series: Point[];
  /** More to say about it: a rate, an amount, a count. */
  detail?: Record<string, number>;
};

export type PlanShare = { plan: string; mrrKobo: number; businesses: number };

export type CompanyMetrics = {
  from: string;
  to: string;
  previous: { from: string; to: string };
  /** Points by day for a period of two months or less; by month beyond. */
  step: "day" | "month";
  metrics: Record<MetricKey, Metric>;
  /** MRR by plan, at the period's end (now, when it ends today), biggest first. */
  byPlan: PlanShare[];
  /** What waits on someone now. */
  /** Past due (isPastDue: in retries or grace), and trials ending this week. */
  attention: { pastDue: number; trialsEnding: number };
  mode: "test" | "live";
  asOf: string;
};

/** A period this long or shorter is drawn day by day. */
export const DAILY_MAX_DAYS = 62;
/** Trials ending within this many days are flagged. */
export const TRIAL_SOON_DAYS = 7;

const DAY_MS = 86_400_000;
/** The last moment of a Lagos day (Lagos keeps UTC+1 all year). */
export const endOfDay = (day: string) => new Date(Date.parse(`${day}T23:59:59.999+01:00`));
/** The first moment of a Lagos day. */
export const startOfDay = (day: string) => new Date(Date.parse(`${day}T00:00:00+01:00`));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;

/** The buckets a range is drawn in: each day, or each month (its days in the range). */
export function bucketsOf(range: { from: string; to: string; months: string[] }): {
  step: "day" | "month";
  buckets: { from: string; to: string }[];
} {
  if (daysBetween(range.from, range.to) <= DAILY_MAX_DAYS) {
    const buckets: { from: string; to: string }[] = [];
    for (let d = range.from; d <= range.to; d = shiftDay(d, 1)) buckets.push({ from: d, to: d });
    return { step: "day", buckets };
  }
  return { step: "month", buckets: range.months.map((m) => monthIn(range, m)) };
}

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

async function readBook(): Promise<Book> {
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

type Standing = { mrr: number; paying: number; trials: number; byPlan: PlanShare[] | null };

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
function standingAt(book: Book, at: Date): Standing {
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
function trialsEnded(book: Book, from: Date, to: Date, now: Date) {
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
function churnedIn(book: Book, from: Date, to: Date) {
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

function failedIn(book: Book, from: Date, to: Date) {
  const rows = book.failed.filter((p) => within(p.createdAt, from, to));
  return { count: rows.length, amountKobo: rows.reduce((s, p) => s + p.amountKobo, 0) };
}

function vatIn(book: Book, from: Date, to: Date) {
  let vat = 0;
  for (const list of book.paid.values()) for (const p of list) if (within(p.paidAt, from, to)) vat += p.vatKobo;
  return vat;
}

// ---------------------------------------------------------------------------------------------
// Wallets

type WalletDay = { day: string; platform: number; business: number; platformFlow: number; businessFlow: number };

/** Categories where Fowlex's charge is earned: money moving through wallets. */
const FLOWS = ["payment", "deposit", "payout", "withdrawal"];

/** Each Lagos day's movement on the platform wallet and on business wallets, in this mode. */
async function walletDays(mode: "test" | "live"): Promise<WalletDay[]> {
  const net = {
    $cond: [
      { $eq: ["$direction", "credit"] },
      { $subtract: ["$amount", "$charge"] },
      { $multiply: [{ $add: ["$amount", "$charge"] }, -1] },
    ],
  };
  const rows = await WalletTransactionModel.aggregate<{
    _id: { day: string; owner: string };
    net: number;
    flow: number;
  }>([
    {
      $match: {
        mode,
        countryCode: PAYSTACK_REGION.countryCode,
        currency: PAYSTACK_REGION.currency,
        status: { $in: ["success", "reversed"] },
      },
    },
    {
      $group: {
        _id: {
          day: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: { $ifNull: ["$settledAt", "$createdAt"] },
              timezone: "Africa/Lagos",
            },
          },
          owner: "$ownerType",
        },
        net: { $sum: net },
        flow: { $sum: { $cond: [{ $in: ["$category", FLOWS] }, net, 0] } },
      },
    },
  ]);
  const byDay = new Map<string, WalletDay>();
  for (const r of rows) {
    const day = byDay.get(r._id.day) ?? { day: r._id.day, platform: 0, business: 0, platformFlow: 0, businessFlow: 0 };
    if (r._id.owner === "platform") {
      day.platform += r.net;
      day.platformFlow += r.flow;
    } else {
      day.business += r.net;
      day.businessFlow += r.flow;
    }
    byDay.set(r._id.day, day);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** What the wallets held at the end of a Lagos day: platform, businesses, and ours. */
function walletsAt(days: WalletDay[], day: string) {
  let platform = 0;
  let held = 0;
  for (const d of days) {
    if (d.day > day) break;
    platform += d.platform;
    held += d.business;
  }
  return { platform, held, ours: platform - held };
}

/** Fowlex's charges earned over days: what the platform kept beyond what businesses got. */
const chargesIn = (days: WalletDay[], from: string, to: string) =>
  days.filter((d) => d.day >= from && d.day <= to).reduce((s, d) => s + d.platformFlow - d.businessFlow, 0);

// ---------------------------------------------------------------------------------------------

/**
 * The dashboard's numbers for `period` (src/lib/analytics/period.ts), as of `now`. See the top of
 * this file for what each one is.
 */
export async function companyMetrics(period: PeriodRange, now: Date = new Date()): Promise<CompanyMetrics> {
  await connectDb();
  return asPlatform(async () => {
    const mode = walletMode();
    const today = lagosToday(now);
    const [book, live, days, wallets, snapshots] = await Promise.all([
      readBook(),
      standingNow(),
      walletDays(mode),
      position(PAYSTACK_REGION, mode),
      MetricSnapshotModel.find({ mode, day: { $gte: shiftDay(period.previous.from, -1), $lte: period.to } }).lean<
        MetricSnapshot[]
      >(),
    ]);
    const { step, buckets } = bucketsOf(period);
    const snap = new Map(snapshots.map((s) => [s.day, s]));

    // A moment's standing: live for today (or later), the day's snapshot, or rebuilt from the records.
    const standing = (day: string): Standing => {
      if (day >= today) return live;
      const s = snap.get(day);
      return s ? { mrr: s.mrrKobo, paying: s.paying, trials: s.trials, byPlan: null } : standingAt(book, endOfDay(day));
    };
    const money = (day: string) => {
      if (day >= today) return { platform: wallets.platform, held: wallets.held, ours: wallets.ours };
      const s = snap.get(day);
      return s ? { platform: s.platformKobo, held: s.heldKobo, ours: s.oursKobo } : walletsAt(days, day);
    };

    const atEnd = standing(period.to);
    const atPrevEnd = standing(period.previous.to);
    const moneyEnd = money(period.to);
    const moneyPrev = money(period.previous.to);
    const pointStanding = buckets.map((b) => ({ ...b, s: standing(b.to), m: money(b.to) }));

    const atMoment = (key: MetricKey, pick: (s: Standing) => number): Metric => ({
      key,
      value: pick(atEnd),
      previous: pick(atPrevEnd),
      series: pointStanding.map(({ from, to, s }) => ({ from, to, value: pick(s) })),
    });
    const inMoney = (
      key: MetricKey,
      pick: (m: { held: number; ours: number; platform: number }) => number,
    ): Metric => ({
      key,
      value: pick(moneyEnd),
      previous: pick(moneyPrev),
      series: pointStanding.map(({ from, to, m }) => ({ from, to, value: pick(m) })),
    });
    const span = (b: { from: string; to: string }) => [startOfDay(b.from), endOfDay(b.to)] as const;
    const overPeriod = (
      key: MetricKey,
      of: (from: Date, to: Date, r: { from: string; to: string }) => number,
    ): Metric => ({
      key,
      value: of(...span(period), period),
      previous: of(...span(period.previous), period.previous),
      series: buckets.map((b) => ({ ...b, value: of(...span(b), b) })),
    });

    const trialsNow = trialsEnded(book, ...span(period), now);
    const trialsBefore = trialsEnded(book, ...span(period.previous), now);
    const churn = overPeriod("churn", (f, t) => churnedIn(book, f, t));
    const payingAtStart = standing(shiftDay(period.from, -1)).paying;
    const failed = overPeriod("failedPayments", (f, t) => failedIn(book, f, t).count);
    const signUps = await signUpsSince(period.previous.from);

    const soon = new Date(now.getTime() + TRIAL_SOON_DAYS * DAY_MS);
    const metrics: Record<MetricKey, Metric> = {
      mrr: atMoment("mrr", (s) => s.mrr),
      arr: atMoment("arr", (s) => s.mrr * 12),
      paying: atMoment("paying", (s) => s.paying),
      trials: atMoment("trials", (s) => s.trials),
      held: inMoney("held", (m) => m.held),
      ours: { ...inMoney("ours", (m) => m.ours), detail: { platform: moneyEnd.platform } },
      trialToPaid: {
        ...overPeriod("trialToPaid", (f, t) => trialsEnded(book, f, t, now).rate),
        detail: { ended: trialsNow.ended, converted: trialsNow.converted, previousEnded: trialsBefore.ended },
      },
      churn: {
        ...churn,
        detail: { rate: payingAtStart ? Math.round((churn.value / payingAtStart) * 1000) / 10 : 0, payingAtStart },
      },
      failedPayments: { ...failed, detail: { amountKobo: failedIn(book, ...span(period)).amountKobo } },
      signUps: overPeriod("signUps", (_f, _t, r) => signUps(r)),
      vat: overPeriod("vat", (f, t) => vatIn(book, f, t)),
      charges: overPeriod("charges", (_f, _t, r) => chargesIn(days, r.from, r.to)),
    };

    return {
      from: period.from,
      to: period.to,
      previous: { from: period.previous.from, to: period.previous.to },
      step,
      metrics,
      // A snapshot keeps the totals only: the plans are worked out from the records.
      byPlan: atEnd.byPlan ?? standingAt(book, endOfDay(period.to)).byPlan!,
      attention: {
        pastDue: live.pastDue,
        trialsEnding: book.subs.filter(
          (s) => s.status === "trialing" && !!s.trialEndsAt && s.trialEndsAt > now && s.trialEndsAt <= soon,
        ).length,
      },
      mode,
      asOf: now.toISOString(),
    };
  });
}

/** New businesses by Lagos day since `earliest`, read once; counts any range of days from them. */
async function signUpsSince(earliest: string) {
  const rows = await BusinessModel.aggregate<{ _id: string; n: number }>([
    { $match: { createdAt: { $gte: startOfDay(earliest) } } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Africa/Lagos" } },
        n: { $sum: 1 },
      },
    },
  ]);
  return (r: { from: string; to: string }) =>
    rows.filter((d) => d._id >= r.from && d._id <= r.to).reduce((s, d) => s + d.n, 0);
}

// ---------------------------------------------------------------------------------------------
// How often farms use Fowlex (plan step 12.5)

/**
 * To see the daily reminders work: how many days each farm was logged, and how many days its owners
 * opened Fowlex, in the last 7 and 28 Lagos days (today and the days before it).
 *
 * - **Days logged:** a day counts when any log on the farm covers it (a day's log, or a week's or a
 *   month's from its first day to its last). Worked out from the logs themselves.
 * - **Days opened:** the days an owner opened Fowlex in the business (ActivityDay, written once a day
 *   per person, never on Fowlex's support visits).
 * - **Logging steadily:** a farm with birds logged on 6 or more of the last 7 days.
 * - **Opening steadily:** an owner who opened Fowlex on 3 or more of the last 7 days.
 * - **Going quiet:** a farm with birds not logged lately, the longest without a log first; 3 days
 *   or more is worth a call.
 */
export const WEEK_DAYS = 7;
export const MONTH_DAYS = 28;
/** How many quiet farms the dashboard lists. */
export const QUIET_LISTED = 20;
/** A month's log covers at most this many days before its first: how far back to look for one. */
const LONGEST_LOG_DAYS = 31;

export type FarmHabit = {
  farmId: string;
  farmName: string;
  businessId: string;
  businessName: string;
  /** A batch with birds on it now. */
  birds: boolean;
  /** Days logged in the last 7 and the last 28. */
  week: number;
  month: number;
  /** The last day a log covers, or null if it was never logged. */
  lastLogged: string | null;
  /** Days since its last log (since its birds came, never logged); null with no birds and no log. */
  quietDays: number | null;
};

export type OwnerHabit = { accountId: string; name: string; week: number; month: number; lastOpened: string | null };

export type BusinessHabits = { today: string; farms: FarmHabit[]; owners: OwnerHabit[] };

export type FowlexHabits = {
  today: string;
  /** Farms with birds, and how many of them logged on 6 or more of the last 7 days. */
  farms: { steady: number; of: number };
  /** Owners of active businesses, and how many opened Fowlex on 3 or more of the last 7 days. */
  owners: { steady: number; of: number };
  /** Farms going quiet, the longest without a log first. */
  quiet: FarmHabit[];
  /** Quiet farms beyond those listed. */
  moreQuiet: number;
};

const daysFrom = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

type FarmRow = { _id: Types.ObjectId; name: string; businessId: Types.ObjectId };

/** Each farm's days logged and last log, as of the Lagos day `day`. */
async function habitsOfFarms(farms: FarmRow[], names: Map<string, string>, day: string): Promise<FarmHabit[]> {
  if (!farms.length) return [];
  const farmIds = farms.map((f) => f._id);
  const monthFrom = addDays(day, -(MONTH_DAYS - 1));
  const weekFrom = addDays(day, -(WEEK_DAYS - 1));
  const [batches, logs] = await Promise.all([
    BatchModel.find(
      { farmId: { $in: farmIds }, status: { $ne: "closed" }, placedOn: { $lte: day } },
      { farmId: 1, placedOn: 1 },
    ).lean(),
    DailyLogModel.find(
      { farmId: { $in: farmIds }, date: { $gte: addDays(monthFrom, -LONGEST_LOG_DAYS), $lte: day } },
      { farmId: 1, date: 1, endDate: 1 },
    ).lean(),
  ]);
  const covered = new Map<string, Set<string>>();
  const last = new Map<string, string>();
  for (const log of logs) {
    const key = String(log.farmId);
    const end = log.endDate ? (log.endDate < day ? log.endDate : day) : log.date;
    if (end > (last.get(key) ?? "")) last.set(key, end);
    const days = covered.get(key) ?? new Set<string>();
    for (let d = log.date < monthFrom ? monthFrom : log.date; d <= end; d = addDays(d, 1)) days.add(d);
    covered.set(key, days);
  }
  // Farms with nothing lately: their last log, from further back.
  const silent = farmIds.filter((id) => !last.has(String(id)));
  if (silent.length) {
    const older = await DailyLogModel.aggregate<{ _id: Types.ObjectId; last: string }>([
      { $match: { farmId: { $in: silent }, date: { $lte: day } } },
      { $group: { _id: "$farmId", last: { $max: { $ifNull: ["$endDate", "$date"] } } } },
    ]);
    for (const o of older) last.set(String(o._id), o.last > day ? day : o.last);
  }
  const placed = new Map<string, string>();
  for (const b of batches) {
    const key = String(b.farmId);
    if (!placed.has(key) || b.placedOn < placed.get(key)!) placed.set(key, b.placedOn);
  }
  return farms.map((f) => {
    const key = String(f._id);
    const days = [...(covered.get(key) ?? [])];
    const lastLogged = last.get(key) ?? null;
    const birds = placed.has(key);
    return {
      farmId: key,
      farmName: f.name,
      businessId: String(f.businessId),
      businessName: names.get(String(f.businessId)) ?? "",
      birds,
      week: days.filter((d) => d >= weekFrom).length,
      month: days.length,
      lastLogged,
      quietDays: lastLogged ? daysFrom(lastLogged, day) : birds ? daysFrom(placed.get(key)!, day) : null,
    };
  });
}

/** Quietest first: the longest without a log, then the fewest days logged this week, then by name. */
const quietestFirst = (a: FarmHabit, b: FarmHabit) =>
  (b.quietDays ?? -1) - (a.quietDays ?? -1) ||
  a.week - b.week ||
  a.businessName.localeCompare(b.businessName) ||
  a.farmName.localeCompare(b.farmName);

/** One business's farms (quietest first) and owners: for its page in the console. */
export async function businessHabits(businessId: string, now: Date = new Date()): Promise<BusinessHabits> {
  await connectDb();
  return asPlatform(async () => {
    const day = lagosToday(now);
    const id = new Types.ObjectId(businessId);
    const [business, farms, owners] = await Promise.all([
      BusinessModel.findOne({ _id: id }, { name: 1 }).lean(),
      FarmModel.find({ businessId: id, status: "active" }, { name: 1, businessId: 1 }).lean<FarmRow[]>(),
      UserModel.find({ businessId: id, role: "owner", status: "active" }, { accountId: 1, name: 1 })
        .sort({ createdAt: 1 })
        .lean(),
    ]);
    const names = new Map([[businessId, business?.name ?? ""]]);
    const [habits, opened] = await Promise.all([
      habitsOfFarms(farms, names, day),
      ActivityDayModel.find(
        {
          businessId: id,
          accountId: { $in: owners.map((o) => o.accountId) },
          day: { $gte: addDays(day, -(MONTH_DAYS - 1)), $lte: day },
        },
        { accountId: 1, day: 1 },
      ).lean(),
    ]);
    const weekFrom = addDays(day, -(WEEK_DAYS - 1));
    return {
      today: day,
      farms: habits.sort(quietestFirst),
      owners: owners.map((o) => {
        const days = opened.filter((a) => String(a.accountId) === String(o.accountId)).map((a) => a.day);
        return {
          accountId: String(o.accountId),
          name: o.name,
          week: days.filter((d) => d >= weekFrom).length,
          month: days.length,
          lastOpened: days.length ? days.reduce((a, b) => (a > b ? a : b)) : null,
        };
      }),
    };
  });
}

/** Across Fowlex: farms logging steadily, owners coming back steadily, and the farms going quiet. */
export async function fowlexHabits(now: Date = new Date()): Promise<FowlexHabits> {
  await connectDb();
  return asPlatform(async () => {
    const day = lagosToday(now);
    const businesses = await BusinessModel.find({ status: "active" }, { name: 1 }).lean();
    const ids = businesses.map((b) => b._id);
    const names = new Map(businesses.map((b) => [String(b._id), b.name as string]));
    const [farms, owners, opened] = await Promise.all([
      FarmModel.find({ businessId: { $in: ids }, status: "active" }, { name: 1, businessId: 1 }).lean<FarmRow[]>(),
      UserModel.find(
        { businessId: { $in: ids }, role: "owner", status: "active" },
        { accountId: 1, businessId: 1 },
      ).lean(),
      ActivityDayModel.aggregate<{ _id: { businessId: Types.ObjectId; accountId: Types.ObjectId }; days: number }>([
        { $match: { businessId: { $in: ids }, day: { $gte: addDays(day, -(WEEK_DAYS - 1)), $lte: day } } },
        { $group: { _id: { businessId: "$businessId", accountId: "$accountId" }, days: { $sum: 1 } } },
      ]),
    ]);
    const withBirds = (await habitsOfFarms(farms, names, day)).filter((f) => f.birds);
    const daysOpened = new Map(opened.map((o) => [`${o._id.businessId}:${o._id.accountId}`, o.days]));
    // Not logged yesterday or before, or not most days this week.
    const quiet = withBirds.filter((f) => (f.quietDays ?? 0) >= 2 || f.week < STEADY_LOG_DAYS).sort(quietestFirst);
    return {
      today: day,
      farms: { steady: withBirds.filter((f) => f.week >= STEADY_LOG_DAYS).length, of: withBirds.length },
      owners: {
        steady: owners.filter((o) => (daysOpened.get(`${o.businessId}:${o.accountId}`) ?? 0) >= STEADY_OPEN_DAYS)
          .length,
        of: owners.length,
      },
      quiet: quiet.slice(0, QUIET_LISTED),
      moreQuiet: Math.max(0, quiet.length - QUIET_LISTED),
    };
  });
}
