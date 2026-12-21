import "server-only";

import { Types } from "mongoose";

import { subscriptionBook } from "@/lib/billing/book";
import { type Interval, isPastDue, PAST_DUE_STATUSES, type SubscriptionStatus } from "@/lib/billing/status";
import { connectDb } from "@/lib/db";
import { type CsvValue, toCsv } from "@/lib/csv";
import { dirOf, PAGE_SIZE, type PageAsk, pagedOf, skipOf, type SortAsk } from "@/lib/paging";
import { asPlatform } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { AuditLogModel } from "@/models/audit-log";
import { BillingPaymentModel } from "@/models/billing-payment";
import { type Business, type BusinessStatus, BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";
import { UserModel } from "@/models/user";

/**
 * The console's list of businesses (plan step 7.2): each with its owner, plan, where its
 * subscription stands, farms, people, when someone last used it, what it brings in a month, its
 * trial's end, and its health. Filtered, counted and paged in the database (7.12); each row's
 * details are worked out for the page's businesses only.
 *
 * - **Last charge:** the latest subscription charge that settled, paid or failed.
 * - **Past due:** the subscription is being chased to pay (past_due or grace, isPastDue): the same
 *   count as the dashboard's and the Subscriptions list's.
 * - **Health:**
 *   - `payment_failing`: its last charge failed, or its subscription is past due or in grace;
 *   - `use_falling`: its people did less than half as much in the last 14 days as in the 14 before
 *     (counted from the activity log: what people did, not jobs or Paystack).
 * - **Last active:** when someone in it last did something (the activity log) or signed in
 *   (their account's lastLoginAt), whichever is later.
 * - **Monthly amount:** the Subscriptions list's own (priceOf after deals, before VAT, yearly ÷ 12).
 *
 * The views read the subscription's status live; the last charge and falling use, which can't be
 * read cheaply across every business, are kept on the business as its `health`
 * (refreshHealth): worked out again when a payment settles or fails, and every day.
 */

/** The window "use falling" compares, in days. */
export const USE_WINDOW_DAYS = 14;
const DAY = 86_400_000;
/** Businesses whose health is worked out at once. */
export const HEALTH_BATCH = 500;

export type DirectoryRow = {
  id: string;
  name: string;
  slug: string;
  status: BusinessStatus;
  owner: { name: string; email: string } | null;
  plan: { name: string; version: number } | null;
  subscription: {
    status: SubscriptionStatus;
    interval: Interval;
    trialEndsAt: string | null;
    nextChargeAt: string | null;
    paused: boolean;
  } | null;
  mrrKobo: number;
  farms: number;
  people: number;
  lastActiveAt: string | null;
  lastCharge: "paid" | "failed" | null;
  health: ("payment_failing" | "use_falling")[];
  createdAt: string | null;
};

export const DIRECTORY_VIEWS = ["all", "past_due", "trialing", "at_risk", "suspended"] as const;
export type DirectoryView = (typeof DIRECTORY_VIEWS)[number];

export type DirectoryQuery = { q?: string; view?: string; plan?: string; status?: string };

/** The list's filters from the address: search, view, plan and subscription status. */
export const directoryFilters = (params: URLSearchParams): DirectoryQuery => ({
  q: params.get("q") ?? "",
  view: params.get("view") ?? "",
  plan: params.get("plan") ?? "",
  status: params.get("status") ?? "",
});

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const ids = (list: unknown[]) => list.map((id) => new Types.ObjectId(String(id)));

/** The later of two moments, either of which may be missing. */
const latest = (a: Date | null | undefined, b: Date | null | undefined) => (!a ? b : !b ? a : a > b ? a : b);

/** Each business's latest subscription charge that settled. */
async function lastChargesOf(businessIds: Types.ObjectId[]) {
  const rows = await BillingPaymentModel.aggregate<{ _id: Types.ObjectId; status: string }>([
    {
      $match: {
        businessId: { $in: businessIds },
        kind: "subscription",
        status: { $in: ["success", "failed", "refunded"] },
      },
    },
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: "$businessId", status: { $first: "$status" } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.status === "failed" ? ("failed" as const) : ("paid" as const)]));
}

/** What each business's people did in the last two windows (and, with `last`, when they last did). */
async function activityOf(businessIds: Types.ObjectId[], now: Date, { last = false } = {}) {
  const recentFrom = new Date(now.getTime() - USE_WINDOW_DAYS * DAY);
  const beforeFrom = new Date(now.getTime() - 2 * USE_WINDOW_DAYS * DAY);
  const rows = await AuditLogModel.aggregate<{ _id: Types.ObjectId; last: Date; recent: number; before: number }>([
    {
      $match: {
        businessId: { $in: businessIds },
        actorId: { $ne: null },
        ...(!last && { createdAt: { $gte: beforeFrom } }),
      },
    },
    {
      $group: {
        _id: "$businessId",
        last: { $max: "$createdAt" },
        recent: { $sum: { $cond: [{ $gte: ["$createdAt", recentFrom] }, 1, 0] } },
        before: {
          $sum: {
            $cond: [{ $and: [{ $gte: ["$createdAt", beforeFrom] }, { $lt: ["$createdAt", recentFrom] }] }, 1, 0],
          },
        },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}

const falling = (use: { recent: number; before: number } | undefined) =>
  !!use && use.before > 0 && use.recent * 2 < use.before;

/**
 * Works out the health (Business.health) of `businessIds`, or of every business, a batch at a
 * time: its last charge and whether its use is falling. Safe to run any time, as often as wanted.
 * Returns how many it worked out.
 */
export async function refreshHealth(businessIds?: unknown[], now: Date = new Date()) {
  await connectDb();
  return asPlatform(async () => {
    let done = 0;
    const write = async (batch: Types.ObjectId[]) => {
      const [charges, use] = await Promise.all([lastChargesOf(batch), activityOf(batch, now)]);
      await BusinessModel.collection.bulkWrite(
        batch.map((_id) => ({
          updateOne: {
            filter: { _id },
            update: {
              $set: {
                health: {
                  lastCharge: charges.get(String(_id)) ?? null,
                  useFalling: falling(use.get(String(_id))),
                  at: now,
                },
              },
            },
          },
        })),
        { ordered: false },
      );
      done += batch.length;
    };
    if (businessIds) {
      for (let i = 0; i < businessIds.length; i += HEALTH_BATCH)
        await write(ids(businessIds.slice(i, i + HEALTH_BATCH)));
      return done;
    }
    let after: Types.ObjectId | null = null;
    for (;;) {
      const batch: Types.ObjectId[] = (
        await BusinessModel.find(after ? { _id: { $gt: after } } : {}, { _id: 1 })
          .sort({ _id: 1 })
          .limit(HEALTH_BATCH)
          .lean()
      ).map((b) => b._id as Types.ObjectId);
      if (!batch.length) return done;
      await write(batch);
      after = batch[batch.length - 1];
    }
  });
}

/**
 * Works out one business's health again after something that changes it (a charge paid or
 * failed); never in the way of what changed it: a failure here is put right by the daily run.
 */
export async function noteHealth(businessId: unknown, now: Date = new Date()) {
  await refreshHealth([businessId], now).catch((error) =>
    console.error("[businesses] working out health", String(businessId), error),
  );
}

/** When someone in each business last signed in: its active people's accounts' last sign-in. */
async function signInsOf(businessIds: Types.ObjectId[]) {
  const members = await UserModel.find(
    { businessId: { $in: businessIds }, status: "active", role: { $ne: "customer" } },
    { businessId: 1, accountId: 1 },
  ).lean();
  const accounts = await AccountModel.find(
    { _id: { $in: [...new Set(members.map((m) => String(m.accountId)))] }, lastLoginAt: { $ne: null } },
    { lastLoginAt: 1 },
  ).lean();
  const lastOf = new Map(accounts.map((a) => [String(a._id), a.lastLoginAt as Date]));
  const byBusiness = new Map<string, Date>();
  for (const m of members) {
    const at = lastOf.get(String(m.accountId));
    const key = String(m.businessId);
    if (at) byBusiness.set(key, latest(byBusiness.get(key), at)!);
  }
  return byBusiness;
}

type Listed = Pick<Business, "name" | "slug" | "status" | "planId" | "createdAt"> & { _id: Types.ObjectId };

/** The page's businesses, as the console lists them, worked out from their records now. */
async function rowsOf(businesses: Listed[], now: Date): Promise<DirectoryRow[]> {
  const page = businesses.map((b) => b._id);
  const [subs, plans, owners, people, farms, charges, use, book, signIns] = await Promise.all([
    SubscriptionModel.find(
      { businessId: { $in: page } },
      { businessId: 1, status: 1, interval: 1, trialEndsAt: 1, nextChargeAt: 1, pausedAt: 1 },
    ).lean(),
    PlanModel.find({ _id: { $in: businesses.map((b) => b.planId).filter(Boolean) } }, { name: 1, version: 1 }).lean(),
    UserModel.find({ businessId: { $in: page }, role: "owner" }, { businessId: 1, name: 1, email: 1, createdAt: 1 })
      .sort({ createdAt: 1 })
      .lean(),
    UserModel.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { businessId: { $in: page }, status: "active", role: { $ne: "customer" }, deletedAt: null } },
      { $group: { _id: "$businessId", n: { $sum: 1 } } },
    ]),
    FarmModel.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { businessId: { $in: page }, status: "active", deletedAt: null } },
      { $group: { _id: "$businessId", n: { $sum: 1 } } },
    ]),
    lastChargesOf(page),
    activityOf(page, now, { last: true }),
    subscriptionBook(now, { businessIds: page }),
    signInsOf(page),
  ]);

  const by = <T extends { _id: unknown }>(rows: T[]) => new Map(rows.map((r) => [String(r._id), r]));
  const subOf = new Map(subs.map((s) => [String(s.businessId), s]));
  const planOf = by(plans);
  const ownerOf = new Map<string, { name: string; email: string }>();
  for (const o of owners) if (!ownerOf.has(String(o.businessId))) ownerOf.set(String(o.businessId), o);
  const peopleOf = by(people);
  const farmsOf = by(farms);
  const mrrOf = new Map(book.map((e) => [e.businessId, e.monthlyKobo]));

  return businesses.map((b) => {
    const id = String(b._id);
    const sub = subOf.get(id);
    const plan = b.planId ? planOf.get(String(b.planId)) : undefined;
    const lastCharge = charges.get(id) ?? null;
    const used = use.get(id);
    const health: DirectoryRow["health"] = [];
    if (lastCharge === "failed" || isPastDue(sub?.status)) health.push("payment_failing");
    if (falling(used)) health.push("use_falling");
    const owner = ownerOf.get(id);
    return {
      id,
      name: b.name,
      slug: b.slug,
      status: b.status as BusinessStatus,
      owner: owner ? { name: owner.name, email: owner.email } : null,
      plan: plan ? { name: plan.name, version: plan.version } : null,
      subscription: sub
        ? {
            status: sub.status as SubscriptionStatus,
            interval: sub.interval as Interval,
            trialEndsAt: iso(sub.trialEndsAt),
            nextChargeAt: iso(sub.nextChargeAt),
            paused: !!sub.pausedAt,
          }
        : null,
      mrrKobo: mrrOf.get(id) ?? 0,
      farms: farmsOf.get(id)?.n ?? 0,
      people: peopleOf.get(id)?.n ?? 0,
      lastActiveAt: iso(latest(used?.last, signIns.get(id))),
      lastCharge,
      health,
      createdAt: iso(b.createdAt),
    };
  });
}

type Filter = Record<string, unknown>;

/** The businesses whose subscription is in one of `statuses`. */
const withSubscription = async (statuses: readonly SubscriptionStatus[]): Promise<Filter> => ({
  _id: { $in: await SubscriptionModel.distinct("businessId", { status: { $in: [...statuses] } }) },
});

/** What each view holds, as a query on businesses. */
async function viewFilters(): Promise<Record<DirectoryView, Filter>> {
  const [pastDue, trialing] = await Promise.all([withSubscription(PAST_DUE_STATUSES), withSubscription(["trialing"])]);
  return {
    all: {},
    // The one definition (isPastDue), as on the dashboard and the Subscriptions list.
    past_due: pastDue,
    trialing,
    // Its payments failing (past due, or its last charge failed), or its use falling.
    at_risk: { $or: [pastDue, { "health.lastCharge": "failed" }, { "health.useFalling": true }] },
    suspended: { status: "suspended" },
  };
}

/** The query for `q` (name, short name, any owner's name or email), a plan's name and a status. */
async function filterOf(query: DirectoryQuery): Promise<Filter[]> {
  const and: Filter[] = [];
  const words = (query.q ?? "").trim().slice(0, 100);
  if (words) {
    const like = new RegExp(escape(words), "i");
    const owned = await UserModel.distinct("businessId", {
      role: "owner",
      deletedAt: null,
      $or: [{ name: like }, { email: like }],
    });
    and.push({ $or: [{ name: like }, { slug: like }, { _id: { $in: owned } }] });
  }
  if (query.plan) and.push({ planId: { $in: await PlanModel.distinct("_id", { name: query.plan }) } });
  if (query.status) and.push(await withSubscription([query.status as SubscriptionStatus]));
  return and;
}

/** What the list sorts by, each a field the database orders (and indexes): name, or when it joined. */
export const DIRECTORY_SORTS = ["name", "joined"] as const;
export type DirectorySort = (typeof DIRECTORY_SORTS)[number];
export const DIRECTORY_ORDER: SortAsk<DirectorySort> = { sort: "name", dir: "asc" };
const SORT_FIELD: Record<DirectorySort, string> = { name: "name", joined: "createdAt" };

type Ask = DirectoryQuery & Partial<PageAsk> & Partial<SortAsk<DirectorySort>>;

/** The query for a view and the filters, and the order asked for (the whole list's, `_id` last). */
async function directoryQuery(query: Ask) {
  const view: DirectoryView = (DIRECTORY_VIEWS as readonly string[]).includes(query.view ?? "")
    ? (query.view as DirectoryView)
    : "all";
  const [views, filters] = await Promise.all([viewFilters(), filterOf(query)]);
  const and = [views[view], ...filters].filter((f) => Object.keys(f).length);
  const dir = dirOf(query.dir ?? (query.sort && query.sort !== "name" ? "asc" : DIRECTORY_ORDER.dir));
  return {
    views,
    filter: (and.length ? { $and: and } : {}) as Filter,
    order: { [SORT_FIELD[query.sort ?? DIRECTORY_ORDER.sort]]: dir, _id: dir } as Record<string, 1 | -1>,
  };
}

const LISTED = { name: 1, slug: 1, status: 1, planId: 1, createdAt: 1 };

/** Rows of the CSV read at once. */
export const CSV_BATCH = 500;

/**
 * Every business that matches a query, in its order, as CSV (the console's Export): read and
 * worked out `CSV_BATCH` at a time, never all at once. Returns the file and how many rows it holds.
 */
export async function businessesCsv(query: Ask = {}, now: Date = new Date()) {
  await connectDb();
  return asPlatform(async () => {
    const { filter, order } = await directoryQuery(query);
    const lines: CsvValue[][] = [];
    for (let skip = 0; ; skip += CSV_BATCH) {
      const batch = await BusinessModel.find(filter, LISTED).sort(order).skip(skip).limit(CSV_BATCH).lean<Listed[]>();
      for (const r of await rowsOf(batch, now))
        lines.push([
          r.name,
          r.slug,
          r.status,
          r.owner?.name ?? "",
          r.owner?.email ?? "",
          r.plan ? `${r.plan.name} v${r.plan.version}` : "",
          r.subscription?.status ?? "",
          r.subscription?.paused ? "yes" : "no",
          r.subscription?.trialEndsAt ?? "",
          r.farms,
          r.people,
          r.lastActiveAt ?? "",
          r.mrrKobo / 100,
          r.lastCharge ?? "",
          r.health.join("; "),
          r.createdAt ?? "",
        ]);
      if (batch.length < CSV_BATCH) break;
    }
    const csv = toCsv(
      [
        "Business",
        "Short name",
        "Business status",
        "Owner",
        "Owner email",
        "Plan",
        "Subscription",
        "Paused",
        "Trial ends",
        "Farms",
        "People",
        "Last active",
        "A month (₦)",
        "Last charge",
        "Health",
        "Joined",
      ],
      lines,
    );
    return { csv, rows: lines.length };
  });
}

/**
 * One page of the console's list for a query: `q` (name, short name, owner's name or email), a
 * `view` (DIRECTORY_VIEWS), a plan's name and a subscription status, in the order asked for (by
 * name unless asked); with the total, how many are in each view, and the plans businesses are on.
 */
export async function businessDirectory(query: Ask = {}, now: Date = new Date()) {
  const ask: PageAsk = { page: query.page ?? 1, size: query.size ?? PAGE_SIZE };
  await connectDb();
  return asPlatform(async () => {
    const { views, filter, order } = await directoryQuery(query);
    const [businesses, total, counts, planIds] = await Promise.all([
      BusinessModel.find(filter, LISTED).sort(order).skip(skipOf(ask)).limit(ask.size).lean<Listed[]>(),
      BusinessModel.countDocuments(filter),
      Promise.all(DIRECTORY_VIEWS.map(async (v) => [v, await BusinessModel.countDocuments(views[v])] as const)),
      BusinessModel.distinct("planId"),
    ]);
    const plans = (await PlanModel.distinct("name", { _id: { $in: planIds.filter(Boolean) } })).sort();
    return {
      ...pagedOf(await rowsOf(businesses, now), total, ask),
      counts: Object.fromEntries(counts) as Record<DirectoryView, number>,
      plans: plans as string[],
    };
  });
}
