import "server-only";

import { Types } from "mongoose";

import { platformSettings, type PlatformSettingsView } from "./platform";
import { type Price, type PriceDeal, priceOf } from "./price";
import type { Interval, SubscriptionStatus } from "./status";
import { connectDb } from "@/lib/db";
import { toPlanView, type PlanView } from "@/lib/plans/service";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";

/** Statuses whose price counts in the monthly revenue: paying, or being chased to pay. */
export const EARNING: SubscriptionStatus[] = ["active", "past_due", "grace"];

/** What a price brings in a month, before VAT: a year's spread over twelve. */
export const monthlyOf = (afterDeal: number, interval: Interval) =>
  interval === "yearly" ? Math.round(afterDeal / 12) : afterDeal;

/** Whether a subscription's price counts in the monthly revenue: earning, and not paused. */
const earns = (status: SubscriptionStatus, paused: boolean) => EARNING.includes(status) && !paused;

/** A deal in force, as the price reads it. */
export type DealInForce = PriceDeal & { endsAt: Date | null };
/** The deal in force for each business that has one, by its id. */
export type DealsInForce = Map<string, DealInForce>;

/**
 * The deals in force at `now`, by business (all, or `businessIds`'): the latest started for each
 * business wins, as dealAt picks it.
 */
export async function dealsInForce(now: Date, businessIds?: Types.ObjectId[]): Promise<DealsInForce> {
  const deals = await asPlatform(() =>
    DealModel.find({
      ...(businessIds && { businessId: { $in: businessIds } }),
      startsAt: { $lte: now },
      $and: [
        { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
        { $or: [{ endedAt: null }, { endedAt: { $gt: now } }] },
      ],
    })
      .sort({ startsAt: 1 })
      .lean(),
  );
  return new Map(
    deals.map((d) => [
      String(d.businessId),
      {
        kind: d.kind as PriceDeal["kind"],
        value: d.value,
        applies: d.applies as PriceDeal["applies"],
        endsAt: d.endsAt ?? null,
      },
    ]),
  );
}

/**
 * What a subscription brings in a month before VAT, priced as the book prices it: 0 unless it's
 * earning (paying, not paused). The one way the console's strips and filters work it out, so
 * they always agree with the book's `monthlyKobo`.
 */
export function monthlyFor({
  plan,
  interval,
  farms,
  status = "active",
  paused = false,
  deal,
  settings,
}: {
  plan: PlanView;
  interval: Interval;
  farms?: number | null;
  status?: SubscriptionStatus;
  paused?: boolean;
  deal: PriceDeal | null;
  settings: PlatformSettingsView;
}) {
  if (!earns(status, paused)) return 0;
  return monthlyOf(priceOf({ plan, interval, farms: farms ?? 1, deal, settings }).afterDeal, interval);
}

/** What the subscriptions a query matches bring in, in all: never only a page of them. */
export type Earning = { subscriptions: number; paying: number; mrrKobo: number; trialing: number };

/**
 * The totals of every subscription that matches `match` (a query on subscriptions), priced as the
 * book prices each one (monthlyFor), in one aggregate: grouped by plan version, interval, farms,
 * status, paused and deal, each group priced once. Subscriptions on a plan version Fowlex doesn't
 * have are left out, as the book leaves them out. For the console's strips and totals rows.
 */
export async function earningOf(
  match: Record<string, unknown>,
  now = new Date(),
  priced?: { plans: Map<string, PlanView>; deals: DealsInForce; settings: PlatformSettingsView },
): Promise<Earning> {
  await connectDb();
  return asPlatform(async () => {
    const { plans, deals, settings } = priced ?? (await pricing(now));
    const dealt = [...deals.keys()].map((id) => new Types.ObjectId(id));
    const groups = await SubscriptionModel.aggregate<{
      _id: {
        planId: Types.ObjectId;
        interval: Interval;
        farms?: number | null;
        status: SubscriptionStatus;
        paused: boolean;
        dealt: Types.ObjectId | null;
      };
      n: number;
    }>([
      { $match: { $and: [match, { planId: { $in: [...plans.keys()].map((id) => new Types.ObjectId(id)) } }] } },
      {
        $group: {
          _id: {
            planId: "$planId",
            interval: "$interval",
            farms: "$farmsPaidFor",
            status: "$status",
            paused: { $gt: ["$pausedAt", null] },
            dealt: { $cond: [{ $in: ["$businessId", dealt] }, "$businessId", null] },
          },
          n: { $sum: 1 },
        },
      },
    ]);
    const out: Earning = { subscriptions: 0, paying: 0, mrrKobo: 0, trialing: 0 };
    for (const { _id: g, n } of groups) {
      const monthly = monthlyFor({
        plan: plans.get(String(g.planId))!,
        interval: g.interval,
        farms: g.farms,
        status: g.status,
        paused: g.paused,
        deal: g.dealt ? (deals.get(String(g.dealt)) ?? null) : null,
        settings,
      });
      out.subscriptions += n;
      out.mrrKobo += monthly * n;
      if (monthly > 0) out.paying += n;
      if (g.status === "trialing") out.trialing += n;
    }
    return out;
  });
}

/** Every plan version, the deals in force at `now` and the settings: what a price needs. */
export async function pricing(now = new Date()) {
  const [versions, deals, settings] = await Promise.all([
    asPlatform(() => PlanModel.find({}).lean()),
    dealsInForce(now),
    platformSettings(),
  ]);
  const plans = new Map(versions.map((p) => [String(p._id), toPlanView(p as Parameters<typeof toPlanView>[0])]));
  return { plans, deals, settings };
}

/** One subscription, priced now: what the console's lists, strips and forecasts read. */
export type BookEntry = {
  businessId: string;
  business: string;
  businessStatus: string;
  plan: PlanView;
  /** The version it moves to at renewal, if one is set. */
  pendingPlan: PlanView | null;
  /** The interval and farms it changes to at renewal, if set (src/lib/billing/changes.ts). */
  pendingInterval: Interval | null;
  pendingFarms: number | null;
  status: SubscriptionStatus;
  interval: Interval;
  farms: number;
  paused: boolean;
  cancelAtPeriodEnd: boolean;
  trialEndsAt: Date | null;
  /** A trial waiting for its card check: it reads only until the card is saved. */
  trialAwaitingCard: boolean;
  nextChargeAt: Date | null;
  currentPeriodEnd: Date | null;
  hasCard: boolean;
  deal: DealInForce | null;
  price: Price;
  /** What it brings in a month before VAT, when it's earning (paying, not paused); else 0. */
  monthlyKobo: number;
};

/**
 * Every subscription priced at `now` in one pass (src/lib/billing/price.ts priceOf): its plan
 * version, the deal in force then, and VAT now, as quoteFor would price each one, without a query
 * for each. Fowlex's own, across businesses; or only `businessIds`' (a page of a list).
 */
export async function subscriptionBook(
  now = new Date(),
  { businessIds }: { businessIds?: Types.ObjectId[] } = {},
): Promise<BookEntry[]> {
  await connectDb();
  return asPlatform(async () => {
    const [subs, versions, dealOf, settings] = await Promise.all([
      SubscriptionModel.find(businessIds ? { businessId: { $in: businessIds } } : {}).lean(),
      PlanModel.find({}).lean(),
      dealsInForce(now, businessIds),
      platformSettings(),
    ]);
    const businesses = await BusinessModel.find(
      { _id: { $in: subs.map((s) => s.businessId) } },
      { name: 1, status: 1, pendingPlanId: 1 },
    )
      .setOptions(ALL_BUSINESSES)
      .lean();
    const plans = new Map(versions.map((p) => [String(p._id), toPlanView(p as Parameters<typeof toPlanView>[0])]));
    const business = new Map(businesses.map((b) => [String(b._id), b]));
    const book: BookEntry[] = [];
    for (const s of subs) {
      const plan = plans.get(String(s.planId));
      if (!plan) continue;
      const b = business.get(String(s.businessId));
      const deal = dealOf.get(String(s.businessId)) ?? null;
      const interval = s.interval as Interval;
      const farms = s.farmsPaidFor ?? 1;
      const price = priceOf({ plan, interval, farms, deal, settings });
      const status = s.status as SubscriptionStatus;
      const paused = !!s.pausedAt;
      book.push({
        businessId: String(s.businessId),
        business: b?.name ?? "",
        businessStatus: b?.status ?? "active",
        plan,
        pendingPlan: b?.pendingPlanId ? (plans.get(String(b.pendingPlanId)) ?? null) : null,
        pendingInterval: (s.pendingInterval as Interval | null) ?? null,
        pendingFarms: s.pendingFarms ?? null,
        status,
        interval,
        farms,
        paused,
        cancelAtPeriodEnd: !!s.cancelAtPeriodEnd,
        trialEndsAt: s.trialEndsAt ?? null,
        trialAwaitingCard: !!s.trialAwaitingCard,
        nextChargeAt: s.nextChargeAt ?? null,
        currentPeriodEnd: s.currentPeriodEnd ?? null,
        hasCard: !!s.authorizationCode,
        deal,
        price,
        monthlyKobo: earns(status, paused) ? monthlyOf(price.afterDeal, interval) : 0,
      });
    }
    return book;
  });
}
