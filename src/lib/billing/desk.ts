import "server-only";

import { type BookEntry, monthlyOf, subscriptionBook } from "./book";
import { manageSubscription } from "./admin";
import { businessBilling } from "./console";
import { platformSettings } from "./platform";
import { priceOf } from "./price";
import { quoteFor } from "./quote";
import { isPastDue } from "./status";
import { REASON_MIN } from "@/lib/admin/audit";
import { consoleTitle } from "@/lib/admin/business-profile";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingInvoiceModel } from "@/models/billing-invoice";

/**
 * The console's Subscriptions desk (the subscriptions redo): every subscription priced now (the
 * subscription book), in views with counts, narrowed by filters in the address, with the revenue
 * of what's shown; the renewals due in the next 30 days, priced as each will be charged; changes to
 * many at once; and one subscription in full.
 */

const DAY = 86_400_000;

/** Each view: which subscriptions it holds. */
export const VIEWS = {
  all: () => true,
  active: (e: BookEntry) => e.status === "active" && !e.paused,
  trialing: (e: BookEntry) => e.status === "trialing",
  trial_ending: (e: BookEntry, now: Date) =>
    e.status === "trialing" && !!e.trialEndsAt && e.trialEndsAt.getTime() - now.getTime() <= 7 * DAY,
  // As the dashboard and the Businesses view count it: past due or in grace.
  past_due: (e: BookEntry) => isPastDue(e.status),
  grace: (e: BookEntry) => e.status === "grace",
  read_only: (e: BookEntry) => e.status === "read_only",
  paused: (e: BookEntry) => e.paused,
  cancelling: (e: BookEntry) => e.cancelAtPeriodEnd && e.status !== "cancelled",
  cancelled: (e: BookEntry) => e.status === "cancelled",
  deal_ending: (e: BookEntry, now: Date) =>
    !!e.deal?.endsAt && e.deal.endsAt.getTime() > now.getTime() && e.deal.endsAt.getTime() - now.getTime() <= 14 * DAY,
} satisfies Record<string, (e: BookEntry, now: Date) => boolean>;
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

/** Whether an entry matches the filters (everything but the view). */
function matches(e: BookEntry, f: DeskFilters) {
  if (f.q && !e.business.toLowerCase().includes(f.q.trim().toLowerCase())) return false;
  if (f.plan && e.plan.key !== f.plan) return false;
  if (f.version && String(e.plan.version) !== f.version) return false;
  if (f.interval && e.interval !== f.interval) return false;
  if (f.status && e.status !== f.status) return false;
  if (f.from && (!e.nextChargeAt || e.nextChargeAt < lagosDay(f.from))) return false;
  if (f.to && (!e.nextChargeAt || e.nextChargeAt > lagosDay(f.to, true))) return false;
  const min = naira(f.min);
  const max = naira(f.max);
  if (min != null && e.monthlyKobo < min) return false;
  if (max != null && e.monthlyKobo > max) return false;
  if (f.deal === "yes" && !e.deal) return false;
  if (f.deal === "no" && e.deal) return false;
  if (f.card === "yes" && !e.hasCard) return false;
  if (f.card === "no" && e.hasCard) return false;
  return true;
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

/**
 * The desk: the rows in the view that match the filters (newest charge first), how many each view
 * holds with these filters, the strip for what's shown (subscriptions, paying, monthly revenue,
 * revenue per paying business, trials), and the plans to filter by.
 */
export async function subscriptionDesk(filters: DeskFilters = {}, now = new Date()) {
  const book = await subscriptionBook(now);
  const view: DeskView = isView(filters.view) ? filters.view : "all";
  const matching = book.filter((e) => matches(e, filters));
  const counts = Object.fromEntries(
    (Object.keys(VIEWS) as DeskView[]).map((v) => [v, matching.filter((e) => VIEWS[v](e, now)).length]),
  ) as Record<DeskView, number>;
  const shown = matching.filter((e) => VIEWS[view](e, now));
  const paying = shown.filter((e) => e.monthlyKobo > 0);
  const mrrKobo = paying.reduce((n, e) => n + e.monthlyKobo, 0);
  const plans = new Map<string, { key: string; name: string; versions: Set<number> }>();
  for (const e of book) {
    const p = plans.get(e.plan.key) ?? { key: e.plan.key, name: e.plan.name, versions: new Set<number>() };
    p.versions.add(e.plan.version);
    plans.set(e.plan.key, p);
  }
  return {
    rows: shown.map(rowOf).sort((a, b) => a.business.localeCompare(b.business)),
    counts,
    strip: {
      subscriptions: shown.length,
      paying: paying.length,
      mrrKobo,
      // In whole naira: an average, not a price.
      arpuKobo: paying.length ? Math.round(mrrKobo / paying.length / 100) * 100 : 0,
      trialing: shown.filter((e) => e.status === "trialing").length,
    },
    plans: [...plans.values()]
      .map((p) => ({ key: p.key, name: p.name, versions: [...p.versions].sort((a, b) => b - a) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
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
