import "server-only";

import type { Types } from "mongoose";

import { listSubscriptions } from "@/lib/billing/admin";
import { type Interval, isPastDue, type SubscriptionStatus } from "@/lib/billing/status";
import { connectDb } from "@/lib/db";
import { asPlatform } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { AuditLogModel } from "@/models/audit-log";
import { BillingPaymentModel } from "@/models/billing-payment";
import { type BusinessStatus, BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";
import { UserModel } from "@/models/user";

/**
 * The console's list of businesses (plan step 7.2): each with its owner, plan, where its
 * subscription stands, farms, people, when someone last used it, what it brings in a month, its
 * trial's end, and its health. Worked out on the server, with filters and counts for its views.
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
 */

/** The window "use falling" compares, in days. */
export const USE_WINDOW_DAYS = 14;
const DAY = 86_400_000;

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

/** Whether a row is in a view. */
export function inView(row: DirectoryRow, view: DirectoryView) {
  switch (view) {
    case "past_due":
      // The one definition (isPastDue), as on the dashboard and the Subscriptions list.
      return isPastDue(row.subscription?.status);
    case "trialing":
      return row.subscription?.status === "trialing";
    case "at_risk":
      return row.health.length > 0;
    case "suspended":
      return row.status === "suspended";
    default:
      return true;
  }
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

/** The later of two moments, either of which may be missing. */
const latest = (a: Date | null | undefined, b: Date | null | undefined) => (!a ? b : !b ? a : a > b ? a : b);

/** When someone in each business last signed in: its active people's accounts' last sign-in. */
async function signInsByBusiness() {
  const members = await UserModel.find(
    { status: "active", role: { $ne: "customer" } },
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

/** Every business, as the console lists it, before any filter. */
async function rowsOf(now: Date): Promise<DirectoryRow[]> {
  const [businesses, subs, plans, owners, people, farms, charges, activity, money, signIns] = await Promise.all([
    BusinessModel.find({}, { name: 1, slug: 1, status: 1, planId: 1, createdAt: 1 }).sort({ name: 1 }).lean(),
    SubscriptionModel.find(
      {},
      { businessId: 1, status: 1, interval: 1, trialEndsAt: 1, nextChargeAt: 1, pausedAt: 1 },
    ).lean(),
    PlanModel.find({}, { name: 1, version: 1 }).lean(),
    UserModel.find({ role: "owner" }, { businessId: 1, name: 1, email: 1, createdAt: 1 }).sort({ createdAt: 1 }).lean(),
    UserModel.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { status: "active", role: { $ne: "customer" }, deletedAt: null } },
      { $group: { _id: "$businessId", n: { $sum: 1 } } },
    ]),
    FarmModel.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { status: "active", deletedAt: null } },
      { $group: { _id: "$businessId", n: { $sum: 1 } } },
    ]),
    BillingPaymentModel.aggregate<{ _id: Types.ObjectId; status: string }>([
      { $match: { kind: "subscription", status: { $in: ["success", "failed", "refunded"] } } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $group: { _id: "$businessId", status: { $first: "$status" } } },
    ]),
    AuditLogModel.aggregate<{ _id: Types.ObjectId; last: Date; recent: number; before: number }>([
      { $match: { actorId: { $ne: null } } },
      {
        $group: {
          _id: "$businessId",
          last: { $max: "$createdAt" },
          recent: {
            $sum: { $cond: [{ $gte: ["$createdAt", new Date(now.getTime() - USE_WINDOW_DAYS * DAY)] }, 1, 0] },
          },
          before: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gte: ["$createdAt", new Date(now.getTime() - 2 * USE_WINDOW_DAYS * DAY)] },
                    { $lt: ["$createdAt", new Date(now.getTime() - USE_WINDOW_DAYS * DAY)] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    listSubscriptions(),
    signInsByBusiness(),
  ]);

  const by = <T extends { _id: unknown }>(rows: T[]) => new Map(rows.map((r) => [String(r._id), r]));
  const subOf = new Map(subs.map((s) => [String(s.businessId), s]));
  const planOf = by(plans);
  const ownerOf = new Map<string, { name: string; email: string }>();
  for (const o of owners) if (!ownerOf.has(String(o.businessId))) ownerOf.set(String(o.businessId), o);
  const peopleOf = by(people);
  const farmsOf = by(farms);
  const chargeOf = by(charges);
  const activityOf = by(activity);
  const mrrOf = new Map(money.rows.map((r) => [r.businessId, r.mrrKobo]));

  return businesses.map((b) => {
    const id = String(b._id);
    const sub = subOf.get(id);
    const plan = b.planId ? planOf.get(String(b.planId)) : undefined;
    const charge = chargeOf.get(id)?.status;
    const lastCharge = charge === "failed" ? "failed" : charge ? "paid" : null;
    const use = activityOf.get(id);
    const health: DirectoryRow["health"] = [];
    if (lastCharge === "failed" || isPastDue(sub?.status)) health.push("payment_failing");
    if (use && use.before > 0 && use.recent * 2 < use.before) health.push("use_falling");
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
      lastActiveAt: iso(latest(use?.last, signIns.get(id))),
      lastCharge,
      health,
      createdAt: iso(b.createdAt),
    };
  });
}

/**
 * The console's list for a query: `q` (name, short name, owner's name or email), a `view`
 * (DIRECTORY_VIEWS), a plan's name and a subscription status; with how many are in each view.
 */
export async function businessDirectory(query: DirectoryQuery = {}, now: Date = new Date()) {
  await connectDb();
  return asPlatform(async () => {
    const all = await rowsOf(now);
    const view: DirectoryView = (DIRECTORY_VIEWS as readonly string[]).includes(query.view ?? "")
      ? (query.view as DirectoryView)
      : "all";
    const words = (query.q ?? "").trim().toLowerCase().slice(0, 100);
    const like = words ? new RegExp(escape(words), "i") : null;
    const rows = all.filter(
      (r) =>
        inView(r, view) &&
        (!query.plan || r.plan?.name === query.plan) &&
        (!query.status || r.subscription?.status === query.status) &&
        (!like || [r.name, r.slug, r.owner?.name, r.owner?.email].some((t) => t && like.test(t))),
    );
    const counts = Object.fromEntries(
      DIRECTORY_VIEWS.map((v) => [v, all.filter((r) => inView(r, v)).length]),
    ) as Record<DirectoryView, number>;
    const plans = [...new Set(all.map((r) => r.plan?.name).filter((p): p is string => !!p))].sort();
    return { rows, counts, plans };
  });
}
