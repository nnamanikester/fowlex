import "server-only";

import { Types } from "mongoose";

import {
  type BookEntry,
  type DealsInForce,
  dealsInForce,
  EARNING,
  monthlyFor,
  monthlyOf,
  subscriptionBook,
} from "./book";
import { manageSubscription } from "./admin";
import { businessBilling } from "./console";
import { platformSettings, type PlatformSettingsView } from "./platform";
import { priceOf } from "./price";
import { quoteFor } from "./quote";
import { type Interval, PAST_DUE_STATUSES, type SubscriptionStatus } from "./status";
import { REASON_MIN } from "@/lib/admin/audit";
import { consoleTitle } from "@/lib/admin/business-profile";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { toCsv } from "@/lib/csv";
import { dirOf, PAGE_SIZE, type PageAsk, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { type PlanView, toPlanView } from "@/lib/plans/service";
import { asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingInvoiceModel } from "@/models/billing-invoice";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";

/**
 * The console's Subscriptions desk (the subscriptions redo): every subscription, in views with
 * counts, narrowed by filters in the address and read a page at a time from the database (7.12),
 * with the revenue of everything shown; the renewals due in the next 30 days, priced as each will
 * be charged; changes to many at once; and one subscription in full.
 */

const DAY = 86_400_000;

type Filter = Record<string, unknown>;
const and = (...filters: Filter[]): Filter => {
  const kept = filters.filter((f) => Object.keys(f).length);
  return kept.length === 0 ? {} : kept.length === 1 ? kept[0] : { $and: kept };
};
const oid = (id: string) => new Types.ObjectId(id);

/** Each view: which subscriptions it holds, as a query (with the deals in force now). */
export const VIEWS = {
  all: () => ({}),
  active: () => ({ status: "active", pausedAt: null }),
  trialing: () => ({ status: "trialing" }),
  trial_ending: (now: Date) => ({
    status: "trialing",
    trialEndsAt: { $ne: null, $lte: new Date(now.getTime() + 7 * DAY) },
  }),
  // As the dashboard and the Businesses view count it: past due or in grace.
  past_due: () => ({ status: { $in: [...PAST_DUE_STATUSES] } }),
  grace: () => ({ status: "grace" }),
  read_only: () => ({ status: "read_only" }),
  paused: () => ({ pausedAt: { $ne: null } }),
  cancelling: () => ({ cancelAtPeriodEnd: true, status: { $ne: "cancelled" } }),
  cancelled: () => ({ status: "cancelled" }),
  deal_ending: (now: Date, deals: DealsInForce) => ({
    businessId: {
      $in: [...deals]
        .filter(([, d]) => !!d.endsAt && d.endsAt > now && d.endsAt.getTime() - now.getTime() <= 14 * DAY)
        .map(([id]) => oid(id)),
    },
  }),
} satisfies Record<string, (now: Date, deals: DealsInForce) => Filter>;
export type DeskView = keyof typeof VIEWS;
export const isView = (v: unknown): v is DeskView => typeof v === "string" && v in VIEWS;

export type DeskFilters = {
  view?: string;
  q?: string;
  plan?: string;
  version?: string;
  interval?: string;
  status?: string;
  from?: string;
  to?: string;
  /** Monthly revenue, in naira. */
  min?: string;
  max?: string;
  deal?: string;
  card?: string;
};

const FILTER_KEYS = ["view", "q", "plan", "version", "interval", "status", "from", "to", "min", "max", "deal", "card"] as const;

/** The desk's view and filters from the address. */
export const deskFilters = (params: URLSearchParams): DeskFilters =>
  Object.fromEntries(FILTER_KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])));

export type DeskRow = {
  businessId: string;
  business: string;
  plan: { key: string; name: string; version: number };
  status: string;
  paused: boolean;
  cancelAtPeriodEnd: boolean;
  interval: string;
  farms: number;
  /** What it pays each period, VAT included. */
  totalKobo: number;
  /** What it brings in a month before VAT, when earning. */
  monthlyKobo: number;
  nextChargeAt: string | null;
  trialEndsAt: string | null;
  hasCard: boolean;
  deal: { kind: string; value: number; endsAt: string | null } | null;
  /** A change waiting for the renewal, in words ("Growth v2, yearly"). */
  pending: string | null;
};

const lagosDay = (iso: string, end = false) => new Date(`${iso}T${end ? "23:59:59.999" : "00:00:00"}+01:00`);
const naira = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) : null);

type Ctx = { plans: Map<string, PlanView>; deals: DealsInForce; settings: PlatformSettingsView };

/**
 * The subscriptions whose monthly revenue (kobo) is from `min` to `max`, as a query: those not
 * earning bring in nothing; those earning without a deal are priced once for each plan version,
 * interval and farms there are; those with a deal (a few) each with its own.
 */
async function monthlyBetween(min: number | null, max: number | null, { plans, deals, settings }: Ctx) {
  const within = (n: number) => (min == null || n >= min) && (max == null || n <= max);
  const or: Filter[] = [];
  if (within(0)) or.push({ status: { $nin: EARNING } }, { pausedAt: { $ne: null } });
  const dealt = [...deals.keys()].map(oid);
  const earning = { status: { $in: EARNING }, pausedAt: null };
  const kinds = await SubscriptionModel.aggregate<{
    _id: { planId: Types.ObjectId; interval: Interval; farms?: number | null };
  }>([
    { $match: { ...earning, businessId: { $nin: dealt } } },
    { $group: { _id: { planId: "$planId", interval: "$interval", farms: "$farmsPaidFor" } } },
  ]);
  const priced = kinds.filter(({ _id: k }) => {
    const plan = plans.get(String(k.planId));
    return !!plan && within(monthlyFor({ plan, interval: k.interval, farms: k.farms, deal: null, settings }));
  });
  if (priced.length)
    or.push({
      ...earning,
      businessId: { $nin: dealt },
      $or: priced.map(({ _id: k }) => ({ planId: k.planId, interval: k.interval, farmsPaidFor: k.farms ?? null })),
    });
  const withDeals = await SubscriptionModel.find(
    { ...earning, businessId: { $in: dealt } },
    { businessId: 1, planId: 1, interval: 1, farmsPaidFor: 1 },
  ).lean();
  const dealtWithin = withDeals.filter((s) => {
    const plan = plans.get(String(s.planId));
    const deal = deals.get(String(s.businessId)) ?? null;
    return (
      !!plan && within(monthlyFor({ plan, interval: s.interval as Interval, farms: s.farmsPaidFor, deal, settings }))
    );
  });
  if (dealtWithin.length) or.push({ businessId: { $in: dealtWithin.map((s) => s.businessId) } });
  return or.length ? { $or: or } : { _id: { $in: [] } };
}

/** The filters (everything but the view), as a query on subscriptions. */
async function matching(f: DeskFilters, ctx: Ctx): Promise<Filter> {
  // Only subscriptions on a plan version Fowlex has, as the subscription book prices them.
  const versions = [...ctx.plans.values()].filter(
    (p) => (!f.plan || p.key === f.plan) && (!f.version || String(p.version) === f.version),
  );
  const parts: Filter[] = [{ planId: { $in: versions.map((p) => oid(p.id)) } }];
  const words = f.q?.trim().slice(0, 100);
  if (words) {
    const like = new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    parts.push({ businessId: { $in: await BusinessModel.distinct("_id", { name: like }) } });
  }
  if (f.interval) parts.push({ interval: f.interval });
  if (f.status) parts.push({ status: f.status });
  if (f.from || f.to)
    parts.push({
      nextChargeAt: { ...(f.from && { $gte: lagosDay(f.from) }), ...(f.to && { $lte: lagosDay(f.to, true) }) },
    });
  const min = naira(f.min);
  const max = naira(f.max);
  if (min != null || max != null) parts.push(await monthlyBetween(min, max, ctx));
  const dealt = [...ctx.deals.keys()].map(oid);
  if (f.deal === "yes") parts.push({ businessId: { $in: dealt } });
  if (f.deal === "no") parts.push({ businessId: { $nin: dealt } });
  if (f.card === "yes") parts.push({ authorizationCode: { $nin: [null, ""] } });
  if (f.card === "no") parts.push({ authorizationCode: { $in: [null, ""] } });
  return and(...parts);
}

function rowOf(e: BookEntry): DeskRow {
  const pending = [
    e.pendingPlan && `${e.pendingPlan.name} v${e.pendingPlan.version}`,
    e.pendingInterval && e.pendingInterval !== e.interval && e.pendingInterval,
    e.pendingFarms && e.pendingFarms !== e.farms && `${e.pendingFarms} farms`,
  ].filter(Boolean);
  return {
    businessId: e.businessId,
    business: e.business,
    plan: { key: e.plan.key, name: e.plan.name, version: e.plan.version },
    status: e.status,
    paused: e.paused,
    cancelAtPeriodEnd: e.cancelAtPeriodEnd,
    interval: e.interval,
    farms: e.farms,
    totalKobo: e.price.total,
    monthlyKobo: e.monthlyKobo,
    nextChargeAt: e.nextChargeAt?.toISOString() ?? null,
    trialEndsAt: e.trialEndsAt?.toISOString() ?? null,
    hasCard: e.hasCard,
    deal: e.deal ? { kind: e.deal.kind, value: e.deal.value, endsAt: e.deal.endsAt?.toISOString() ?? null } : null,
    pending: pending.length ? pending.join(", ") : null,
  };
}

/** What the desk sorts by, each one the database orders: business name, status, next charge. */
export const DESK_SORTS = ["business", "status", "next"] as const;
export type DeskSort = (typeof DESK_SORTS)[number];
export const DESK_ORDER: SortAsk<DeskSort> = { sort: "business", dir: "asc" };
const SORT_FIELD: Record<Exclude<DeskSort, "business">, string> = { status: "status", next: "nextChargeAt" };

export type DeskAsk = DeskFilters & Partial<PageAsk> & Partial<SortAsk<DeskSort>>;

/** The plans, deals and settings it's priced with, and the queries for the filters and the view. */
async function deskQuery(filters: DeskFilters, now: Date) {
  const [versions, deals, settings] = await Promise.all([
    PlanModel.find({}).lean(),
    dealsInForce(now),
    platformSettings(),
  ]);
  const plans = new Map(versions.map((p) => [String(p._id), toPlanView(p as Parameters<typeof toPlanView>[0])]));
  const base = await matching(filters, { plans, deals, settings });
  const view: DeskView = isView(filters.view) ? filters.view : "all";
  return { plans, deals, settings, base, shown: and(base, VIEWS[view](now, deals)) };
}

/**
 * The businesses of `limit` subscriptions from `skip`, in the order asked for over the whole list
 * (by business name unless asked), `_id` last so the order never shifts between pages.
 */
async function pageOf(shown: Filter, order: Partial<SortAsk<DeskSort>>, skip: number, limit: number) {
  const sort = order.sort ?? DESK_ORDER.sort;
  const dir = dirOf(order.dir ?? DESK_ORDER.dir);
  if (sort === "business") {
    const ids = await SubscriptionModel.distinct("businessId", shown);
    const page = await BusinessModel.find({ _id: { $in: ids } }, { _id: 1 })
      .sort({ name: dir, _id: dir })
      .skip(skip)
      .limit(limit)
      .lean();
    return page.map((b) => b._id as Types.ObjectId);
  }
  const page = await SubscriptionModel.find(shown, { businessId: 1 })
    .sort({ [SORT_FIELD[sort]]: dir, _id: dir })
    .skip(skip)
    .limit(limit)
    .lean();
  return page.map((s) => s.businessId as Types.ObjectId);
}

/** Those businesses' subscriptions as the desk lists them, priced now, in the same order. */
async function rowsFor(businessIds: Types.ObjectId[], now: Date) {
  const book = new Map((await subscriptionBook(now, { businessIds })).map((e) => [e.businessId, e]));
  return businessIds.flatMap((id) => {
    const e = book.get(String(id));
    return e ? [rowOf(e)] : [];
  });
}

/** Rows of the CSV read at once. */
export const CSV_BATCH = 500;

/**
 * Every subscription that matches the desk's view and filters, in its order, as CSV (the
 * console's Export): read and priced `CSV_BATCH` at a time. Returns the file and how many rows.
 */
export async function subscriptionsCsv(filters: DeskAsk = {}, now = new Date()) {
  await connectDb();
  return asPlatform(async () => {
    const { shown } = await deskQuery(filters, now);
    const lines: (string | number)[][] = [];
    for (let skip = 0; ; skip += CSV_BATCH) {
      const ids = await pageOf(shown, filters, skip, CSV_BATCH);
      for (const r of await rowsFor(ids, now)) lines.push(csvLine(r));
      if (ids.length < CSV_BATCH) break;
    }
    return { csv: toCsv(CSV_HEADER, lines), rows: lines.length };
  });
}

/** The CSV's columns, the desk's own. */
export const CSV_HEADER = [
  "Business",
  "Plan",
  "Version",
  "Status",
  "Paused",
  "Cancelling",
  "Interval",
  "Farms",
  "A month (₦)",
  "Each period (₦)",
  "Next charge",
  "Trial ends",
  "Card",
  "Deal",
  "At renewal",
];
const csvLine = (r: DeskRow) => [
  r.business,
  r.plan.name,
  r.plan.version,
  r.status,
  r.paused ? "yes" : "no",
  r.cancelAtPeriodEnd ? "yes" : "no",
  r.interval,
  r.farms,
  r.monthlyKobo / 100,
  r.totalKobo / 100,
  r.nextChargeAt ?? "",
  r.trialEndsAt ?? "",
  r.hasCard ? "yes" : "no",
  r.deal ? `${r.deal.kind === "percent" ? `${r.deal.value}%` : `₦${r.deal.value / 100}`} off` : "",
  r.pending ?? "",
];

type Group = {
  _id: {
    planId: Types.ObjectId;
    interval: Interval;
    farms?: number | null;
    status: SubscriptionStatus;
    paused: boolean;
    dealt: Types.ObjectId | null;
  };
  n: number;
};

/**
 * The desk: a page of the rows in the view that match the filters (by business name) with the
 * total, how many each view holds with these filters, the strip for everything shown, not only the
 * page (subscriptions, paying, monthly revenue, revenue per paying business, trials), and the plans
 * to filter by. Filtered, counted and paged in the database: only the page's rows are priced one by
 * one; the strip prices each plan version, interval, farms and deal there are once.
 */
export async function subscriptionDesk(filters: DeskAsk = {}, now = new Date()) {
  const ask: PageAsk = { page: filters.page ?? 1, size: filters.size ?? PAGE_SIZE };
  await connectDb();
  return asPlatform(async () => {
    const { plans, deals, settings, base, shown } = await deskQuery(filters, now);
    const dealt = [...deals.keys()].map(oid);
    const [counts, total, groups, onPlans] = await Promise.all([
      Promise.all(
        (Object.keys(VIEWS) as DeskView[]).map(
          async (v) => [v, await SubscriptionModel.countDocuments(and(base, VIEWS[v](now, deals)))] as const,
        ),
      ),
      SubscriptionModel.countDocuments(shown),
      SubscriptionModel.aggregate<Group>([
        { $match: shown },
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
      ]),
      SubscriptionModel.distinct("planId"),
    ]);
    const rows = await rowsFor(await pageOf(shown, filters, skipOf(ask), ask.size), now);

    const strip = { subscriptions: 0, paying: 0, mrrKobo: 0, trialing: 0 };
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
      strip.subscriptions += n;
      strip.mrrKobo += monthly * n;
      if (monthly > 0) strip.paying += n;
      if (g.status === "trialing") strip.trialing += n;
    }

    const byKey = new Map<string, { key: string; name: string; versions: Set<number> }>();
    for (const id of onPlans) {
      const p = plans.get(String(id));
      if (!p) continue;
      const entry = byKey.get(p.key) ?? { key: p.key, name: p.name, versions: new Set<number>() };
      entry.versions.add(p.version);
      byKey.set(p.key, entry);
    }
    return {
      ...pagedOf(rows, total, ask),
      counts: Object.fromEntries(counts) as Record<DeskView, number>,
      strip: {
        ...strip,
        // In whole naira: an average, not a price.
        arpuKobo: strip.paying ? Math.round(strip.mrrKobo / strip.paying / 100) * 100 : 0,
      },
      plans: [...byKey.values()]
        .map((p) => ({ key: p.key, name: p.name, versions: [...p.versions].sort((a, b) => b - a) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

/** The Lagos day of a moment, "2026-12-16". */
const dayOf = (d: Date) => new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10);

/**
 * What will be charged in the next `days` days, day by day: each renewal or trial ending with a
 * card, priced as chargeDue will price it (the plan, interval and farms it moves to then, its deal
 * still in force then, VAT now). Paused, cancelling, unpaid and card-less ones aren't charged.
 */
export async function renewalsForecast(days = 30, now = new Date()) {
  const [book, settings] = await Promise.all([subscriptionBook(now), platformSettings()]);
  const until = new Date(now.getTime() + days * DAY);
  const due = book.filter(
    (e) =>
      (e.status === "active" || (e.status === "trialing" && e.hasCard && !e.trialAwaitingCard)) &&
      !e.paused &&
      !e.cancelAtPeriodEnd &&
      !!e.nextChargeAt &&
      e.nextChargeAt >= now &&
      e.nextChargeAt <= until,
  );
  const byDay = new Map<
    string,
    {
      date: string;
      count: number;
      totalKobo: number;
      items: { businessId: string; business: string; plan: string; amountKobo: number; withCard: boolean }[];
    }
  >();
  for (const e of due) {
    const at = e.nextChargeAt!;
    const plan = e.pendingPlan ?? e.plan;
    const interval = e.pendingInterval ?? e.interval;
    const farms = e.pendingFarms ?? e.farms;
    const deal = e.deal && (!e.deal.endsAt || e.deal.endsAt > at) ? e.deal : null;
    const price = priceOf({ plan, interval, farms, deal, settings });
    const date = dayOf(at);
    const d = byDay.get(date) ?? { date, count: 0, totalKobo: 0, items: [] };
    d.count++;
    d.totalKobo += price.total;
    d.items.push({
      businessId: e.businessId,
      business: e.business,
      plan: plan.name,
      amountKobo: price.total,
      withCard: e.hasCard,
    });
    byDay.set(date, d);
  }
  const list = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  for (const d of list) d.items.sort((a, b) => b.amountKobo - a.amountKobo);
  return {
    from: dayOf(now),
    to: dayOf(until),
    days: list,
    totalKobo: list.reduce((n, d) => n + d.totalKobo, 0),
    count: due.length,
    // Without a card, a renewal can't be charged: it goes to the retries.
    noCard: due.filter((e) => !e.hasCard).length,
  };
}

const BULK = ["extend_trial", "move_charge"] as const;

/**
 * One change to many subscriptions (subscription.change), each made and audited on its own with the
 * same reason, as if done one by one: trials extended by `days`, or next charges moved to `date`.
 * Those that can't (not on trial, not active) are listed with why; the rest are changed.
 */
export async function bulkChange(input: Record<string, unknown>, now = new Date()) {
  const action = input.action as (typeof BULK)[number];
  if (!BULK.includes(action)) throw new HttpError(400, "invalid", "Choose what to change.", "action");
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const ids = Array.isArray(input.businessIds)
    ? [...new Set(input.businessIds.filter((id): id is string => typeof id === "string"))]
    : [];
  if (!ids.length || ids.length > 500)
    throw new HttpError(400, "invalid", "Choose from 1 to 500 subscriptions.", "businessIds");
  const days = input.days;
  if (action === "extend_trial" && (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 90))
    throw new HttpError(400, "invalid", "Extend by 1 to 90 days.", "days");
  const date = typeof input.date === "string" ? input.date : "";
  if (action === "move_charge" && !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new HttpError(400, "invalid", "Choose the day to charge.", "date");

  const book = new Map((await subscriptionBook(now)).map((e) => [e.businessId, e]));
  const changed: string[] = [];
  const skipped: { businessId: string; business: string; why: string }[] = [];
  for (const id of ids) {
    const e = book.get(id);
    try {
      if (!e) throw new HttpError(404, "not_found", "No subscription.");
      if (action === "extend_trial") {
        if (e.status !== "trialing" || !e.trialEndsAt) throw new HttpError(409, "not_trialing", "Not on a trial.");
        const end = new Date(Math.max(e.trialEndsAt.getTime(), now.getTime()) + (days as number) * DAY);
        await manageSubscription(id, { action: "dates", trialEndsAt: end.toISOString(), reason }, now);
      } else {
        // At the hour renewals run (06:30 Lagos), so the day's job charges it.
        await manageSubscription(id, { action: "dates", nextChargeAt: `${date}T05:30:00.000Z`, reason }, now);
      }
      changed.push(id);
    } catch (error) {
      skipped.push({ businessId: id, business: e?.business ?? "", why: (error as Error).message });
    }
  }
  return { changed: changed.length, skipped };
}

/**
 * One subscription in full, for its panel: what businessBilling gives (the subscription, plan,
 * price now, deal, deals, payments with refunds, the plans to move to), the next charge priced as
 * chargeDue will price it (quoteFor at that moment, with any change waiting for it), its invoices,
 * and its history of console changes.
 */
export async function subscriptionPanel(businessId: string, now = new Date()) {
  const billing = await businessBilling(businessId, now);
  const sub = billing.subscription;
  const entry = sub ? (await subscriptionBook(now)).find((e) => e.businessId === businessId) : undefined;
  let upcoming: {
    at: string;
    plan: string;
    interval: string;
    farms: number;
    totalKobo: number;
    lines: { label: string; amount: number }[];
  } | null = null;
  if (sub?.nextChargeAt && entry) {
    const at = new Date(sub.nextChargeAt);
    const interval = entry.pendingInterval ?? entry.interval;
    const farms = entry.pendingFarms ?? entry.farms;
    const { plan, price } = await quoteFor(businessId, {
      planId: (entry.pendingPlan ?? entry.plan).id,
      interval,
      farms,
      at,
    });
    upcoming = {
      at: sub.nextChargeAt,
      plan: `${plan.name} v${plan.version}`,
      interval,
      farms,
      totalKobo: price.total,
      lines: price.lines,
    };
  }
  await connectDb();
  const [invoices, audits] = await asPlatform(() =>
    Promise.all([
      BillingInvoiceModel.find({ businessId }, { number: 1, totalKobo: 1, issuedAt: 1, paymentId: 1 })
        .sort({ issuedAt: -1 })
        .limit(50)
        .lean(),
      AdminAuditModel.find({
        "target.businessId": businessId,
        action: { $in: ["subscription.change", "deal.create", "refund.issue"] },
      })
        .sort({ at: -1 })
        .limit(100)
        .lean(),
    ]),
  );
  return {
    ...billing,
    business: entry?.business ?? null,
    monthlyKobo: entry ? monthlyOf(entry.price.afterDeal, entry.interval) : 0,
    upcoming,
    invoices: invoices.map((i) => ({
      id: String(i._id),
      number: i.number,
      totalKobo: i.totalKobo,
      issuedAt: new Date(i.issuedAt).toISOString(),
    })),
    history: audits.map((a) => ({
      id: String(a._id),
      at: new Date(a.at).toISOString(),
      title: consoleTitle(a.action, a.kind ?? null),
      reason: a.reason,
      actor: `${a.adminName} (Fowlex)`,
    })),
  };
}
