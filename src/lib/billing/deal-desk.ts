import "server-only";

import { Types } from "mongoose";

import { type BookEntry, monthlyOf, subscriptionBook } from "./book";
import { countsNow, type DealState, forgoneNow } from "./deal-counts";
import { toDealView } from "./deals";
import { platformSettings } from "./platform";
import { type PriceDeal, priceOf } from "./price";
import type { Interval } from "./status";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { planOf } from "@/lib/plans/service";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { type Deal, DealModel } from "@/models/deal";
import { SubscriptionModel } from "@/models/subscription";

/**
 * The console's Deals desk (the deals redo): every deal ever agreed, in views (active, scheduled,
 * ending in 14 days, ended) with counts, each with the revenue it forgoes a month (the business's
 * price without the deal, less with it, priceOf) and in total (what its payments were discounted);
 * a business's terms to price a new deal against as it's typed; moving a deal's dates; and a deal's
 * history. Agreeing and ending stay with createDeal and endDeal (./deals.ts).
 */

const DAY = 86_400_000;
type DealDoc = Deal & { _id: Types.ObjectId; createdAt?: Date };

export type { DealState };
export const DEAL_VIEWS = ["all", "active", "scheduled", "ending", "ended"] as const;
export type DealDeskView = (typeof DEAL_VIEWS)[number];

const stateOf = (d: DealDoc, now: Date): DealState =>
  d.endedAt || (d.endsAt && d.endsAt <= now) ? "ended" : d.startsAt > now ? "scheduled" : "active";
const ending = (d: DealDoc, now: Date) =>
  stateOf(d, now) === "active" && !!d.endsAt && d.endsAt.getTime() - now.getTime() <= 14 * DAY;

export type DealRow = ReturnType<typeof toDealView> & {
  businessId: string;
  business: string;
  state: DealState;
  /** When it stopped: ended early, or reached its end. */
  stoppedAt: string | null;
  plan: string | null;
  interval: string | null;
  /** What the business would bring a month without it, less with it (0 when it doesn't apply). */
  forgoneMonthlyKobo: number;
  /** What its payments were discounted, in all. */
  forgoneTotalKobo: number;
};

/** What a deal takes off a month for a subscription, as priceOf works it out (never below zero). */
function forgoneMonthly(e: BookEntry | undefined, deal: PriceDeal, settings: { vatOn: boolean; vatRate: number }) {
  if (!e) return 0;
  const base = priceOf({ plan: e.plan, interval: e.interval, farms: e.farms, settings });
  const withDeal = priceOf({ plan: e.plan, interval: e.interval, farms: e.farms, deal, settings });
  return Math.max(0, monthlyOf(base.afterDeal, e.interval) - monthlyOf(withDeal.afterDeal, e.interval));
}

/**
 * The deals desk: rows in a view, matching `q` (a business), `kind` and `applies`, newest first;
 * counts by view; and the strip: deals active, what they forgo a month and what they've forgone.
 */
export async function dealDesk(
  {
    view = "all",
    q = "",
    kind = "",
    applies = "",
    page = 1,
    size = 50,
  }: { view?: string; q?: string; kind?: string; applies?: string; page?: number; size?: number } = {},
  now = new Date(),
) {
  await connectDb();
  return asPlatform(async () => {
    const [deals, book, settings] = await Promise.all([
      DealModel.find({}).sort({ startsAt: -1 }).lean<DealDoc[]>(),
      subscriptionBook(now),
      platformSettings(),
    ]);
    const since = new Date(now.getTime() - 365 * DAY);
    const [names, discounts, months] = await Promise.all([
      BusinessModel.find({ _id: { $in: deals.map((d) => d.businessId) } }, { name: 1 })
        .setOptions(ALL_BUSINESSES)
        .lean(),
      BillingPaymentModel.aggregate<{ _id: Types.ObjectId; total: number }>([
        { $match: { dealId: { $ne: null }, status: { $in: ["success", "refunded"] } } },
        { $group: { _id: "$dealId", total: { $sum: "$discountKobo" } } },
      ]),
      // What deals took off, by Lagos month, over the last year.
      BillingPaymentModel.aggregate<{ _id: string; total: number }>([
        {
          $match: {
            dealId: { $ne: null },
            status: { $in: ["success", "refunded"] },
            paidAt: { $gte: since },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$paidAt", timezone: "Africa/Lagos" } },
            total: { $sum: "$discountKobo" },
          },
        },
      ]),
    ]);
    const nameOf = new Map(names.map((b) => [String(b._id), b.name]));
    const forgone = new Map(discounts.map((d) => [String(d._id), d.total]));
    const entry = new Map(book.map((e) => [e.businessId, e]));
    const all: DealRow[] = deals.map((d) => {
      const e = entry.get(String(d.businessId));
      const state = stateOf(d, now);
      return {
        ...toDealView(d),
        businessId: String(d.businessId),
        business: nameOf.get(String(d.businessId)) ?? "",
        state,
        stoppedAt: d.endedAt ? d.endedAt.toISOString() : state === "ended" && d.endsAt ? d.endsAt.toISOString() : null,
        plan: e ? e.plan.name : null,
        interval: e?.interval ?? null,
        forgoneMonthlyKobo: state === "ended" ? 0 : forgoneMonthly(e, d as unknown as PriceDeal, settings),
        forgoneTotalKobo: forgone.get(String(d._id)) ?? 0,
      };
    });
    const isIn = (r: DealRow, v: DealDeskView) =>
      v === "all"
        ? true
        : v === "ending"
          ? ending(
              deals.find((d) => String(d._id) === r.id)!,
              now,
            )
          : r.state === v;
    const words = q.trim().toLowerCase();
    const matching = all.filter(
      (r) =>
        (!words || r.business.toLowerCase().includes(words) || r.reason.toLowerCase().includes(words)) &&
        (!kind || r.kind === kind) &&
        (!applies || r.applies === applies),
    );
    const chosen: DealDeskView = (DEAL_VIEWS as readonly string[]).includes(view) ? (view as DealDeskView) : "all";
    const active = all.filter(countsNow);
    const inView = matching.filter((r) => isIn(r, chosen));
    const pageSize = Math.min(100, Math.max(5, Math.floor(size) || 50));
    const at = Math.max(1, Math.floor(page) || 1);
    const monthOf = new Map(months.map((m) => [m._id, m.total]));
    // Lagos is UTC+1 all year: its month is the UTC month an hour on.
    const lagos = new Date(now.getTime() + 3_600_000);
    const byMonth = Array.from({ length: 12 }, (_, i) => {
      const m = new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth() - (11 - i), 1));
      const key = `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, "0")}`;
      return { month: key, kobo: monthOf.get(key) ?? 0 };
    });
    return {
      rows: inView.slice((at - 1) * pageSize, at * pageSize),
      page: at,
      size: pageSize,
      total: inView.length,
      // The table's totals row: over every deal in the view and filters, not just the page.
      sums: {
        forgoneMonthlyKobo: forgoneNow(inView),
        forgoneTotalKobo: inView.reduce((n, r) => n + r.forgoneTotalKobo, 0),
      },
      counts: Object.fromEntries(DEAL_VIEWS.map((v) => [v, matching.filter((r) => isIn(r, v)).length])) as Record<
        DealDeskView,
        number
      >,
      strip: {
        active: active.length,
        forgoneMonthlyKobo: forgoneNow(all),
        forgoneTotalKobo: all.reduce((n, r) => n + r.forgoneTotalKobo, 0),
        endingSoon: all.filter((r) => isIn(r, "ending")).length,
        byMonth,
      },
    };
  });
}

/**
 * What a new deal would be priced against for one business: its plan's prices, the interval and
 * farms it pays for, VAT now, and its deal in force, so the console works out before and after with
 * priceOf as it's typed. Without a subscription: its plan (or none), monthly, one farm.
 */
export async function dealTerms(businessId: string, now = new Date()) {
  await connectDb();
  const business = Types.ObjectId.isValid(businessId)
    ? await BusinessModel.findOne({ _id: businessId }, { name: 1 }).setOptions(ALL_BUSINESSES).lean()
    : null;
  if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
  const [e, settings] = await Promise.all([
    subscriptionBook(now).then((b) => b.find((x) => x.businessId === businessId)),
    platformSettings(),
  ]);
  const plan = e?.plan ?? (await planOf(businessId));
  return {
    business: { id: businessId, name: business.name },
    plan: plan && {
      name: plan.name,
      version: plan.version,
      monthlyKobo: plan.monthlyKobo,
      yearlyKobo: plan.yearlyKobo,
      farmsIncluded: plan.farmsIncluded,
      extraFarmKobo: plan.extraFarmKobo,
    },
    interval: (e?.interval ?? "monthly") as Interval,
    farms: e?.farms ?? 1,
    status: e?.status ?? null,
    current: e?.deal ? { kind: e.deal.kind, value: e.deal.value, applies: e.deal.applies } : null,
    vat: { vatOn: settings.vatOn, vatRate: settings.vatRate },
  };
}

/**
 * Moves a deal's dates (deal.create), with a reason: when it starts (only one still to start) and
 * when it ends (still to come, after it starts, or until changed). An ended deal stays as it was.
 */
export async function moveDealDates(dealId: string, input: Record<string, unknown>, now = new Date()) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  await connectDb();
  const deal = Types.ObjectId.isValid(dealId)
    ? await asPlatform(() => DealModel.findById(dealId).lean<DealDoc>())
    : null;
  if (!deal) throw new HttpError(404, "not_found", "That deal doesn't exist.");
  if (stateOf(deal, now) === "ended") throw new HttpError(409, "ended", "It has ended: agree a new one instead.");
  const at = (v: unknown, field: string) => {
    const d = new Date(String(v));
    if (Number.isNaN(d.getTime())) throw new HttpError(400, "invalid", "Choose a day.", field);
    return d;
  };
  let startsAt = deal.startsAt;
  if (input.startsAt != null && input.startsAt !== "") {
    if (deal.startsAt <= now) throw new HttpError(409, "started", "It has started: only its end can move.", "startsAt");
    startsAt = at(input.startsAt, "startsAt");
    if (startsAt <= now) throw new HttpError(400, "invalid", "Choose a start still to come.", "startsAt");
  }
  const endsAt =
    input.endsAt === null || input.endsAt === ""
      ? null
      : input.endsAt === undefined
        ? deal.endsAt
        : at(input.endsAt, "endsAt");
  if (endsAt && (endsAt <= startsAt || endsAt <= now))
    throw new HttpError(400, "invalid", "Choose an end after it starts, still to come, or until changed.", "endsAt");
  await adminAction(
    {
      action: "deal.create",
      kind: "dates",
      target: { businessId: deal.businessId, type: "deal", id: deal._id },
      reason,
      before: { startsAt: deal.startsAt, endsAt: deal.endsAt },
      after: { startsAt, endsAt },
    },
    async (session) => {
      await DealModel.updateOne(
        { _id: deal._id, businessId: deal.businessId },
        { $set: { startsAt, endsAt, endNoticeSentAt: null } },
        { session },
      );
    },
  );
  return toDealView((await asPlatform(() => DealModel.findById(dealId).lean<DealDoc>()))!);
}

/**
 * One deal's story: every console change to the business's deals (agreed, replaced, dates moved,
 * ended), with who and why, and the payments it discounted.
 */
export async function dealHistory(dealId: string) {
  await connectDb();
  return asPlatform(async () => {
    const deal = Types.ObjectId.isValid(dealId) ? await DealModel.findById(dealId).lean<DealDoc>() : null;
    if (!deal) throw new HttpError(404, "not_found", "That deal doesn't exist.");
    // This deal's own changes: those naming it, and the one that agreed it (or replaced it) in its lifetime.
    const made = deal.createdAt ?? deal.startsAt;
    const until = deal.endedAt ?? new Date();
    const [audits, payments, sub, business] = await Promise.all([
      AdminAuditModel.find({
        action: "deal.create",
        "target.businessId": deal.businessId,
        $or: [
          { "target.id": String(deal._id) },
          // Agreeing and replacing name no deal: those in its lifetime are its own.
          {
            kind: { $in: ["create", "replace"] },
            at: { $gte: new Date(made.getTime() - 5_000), $lte: new Date(until.getTime() + 5_000) },
          },
        ],
      })
        .sort({ at: -1 })
        .limit(100)
        .lean(),
      BillingPaymentModel.find(
        { dealId: deal._id },
        { reference: 1, status: 1, amountKobo: 1, discountKobo: 1, paidAt: 1, createdAt: 1 },
      )
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      SubscriptionModel.exists({ businessId: deal.businessId }),
      BusinessModel.findOne({ _id: deal.businessId }, { name: 1 }).setOptions(ALL_BUSINESSES).lean(),
    ]);
    const mine = String(deal._id);
    const title = (a: (typeof audits)[number]) => {
      const named = String(a.target?.id ?? "") === mine;
      if (a.kind === "dates") return "Dates moved";
      if (a.kind === "end") return "Ended early";
      // A replace's `before` is the deal it replaced: this one, or the one before it.
      const before = a.before as { startsAt?: string; reason?: string } | null;
      const replacedThis = before?.startsAt === new Date(deal.startsAt).toISOString() && before?.reason === deal.reason;
      if (a.kind === "replace")
        return replacedThis || named ? "Replaced by a new deal" : "Agreed, replacing the deal before";
      return "Agreed";
    };
    return {
      deal: toDealView(deal),
      business: { id: String(deal.businessId), name: business?.name ?? "" },
      state: stateOf(deal, new Date()),
      hasSubscription: !!sub,
      events: audits.map((a) => ({
        id: String(a._id),
        at: new Date(a.at).toISOString(),
        title: title(a),
        reason: a.reason,
        actor: `${a.adminName} (Fowlex)`,
      })),
      payments: payments.map((p) => ({
        id: String(p._id),
        reference: p.reference,
        status: p.status,
        amountKobo: p.amountKobo,
        discountKobo: p.discountKobo ?? 0,
        at: new Date(p.paidAt ?? (p as { createdAt?: Date }).createdAt ?? 0).toISOString(),
      })),
    };
  });
}
