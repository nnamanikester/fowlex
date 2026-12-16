import "server-only";

import { listPlans, type PlanView, termsDiffer, toPlanView, validatePlan } from "./service";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { HttpError } from "@/lib/auth/guard";
import { type BookEntry, monthlyOf, subscriptionBook } from "@/lib/billing/book";
import { platformSettings } from "@/lib/billing/platform";
import { priceOf } from "@/lib/billing/price";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";
import { PlatformUserModel } from "@/models/platform-user";

/**
 * The console's Plans (plan step 7, the plans redo): the catalog with each plan's subscribers by
 * version and the monthly revenue it brings, one plan's record (its versions, who's on it, and
 * everything done to it), what a change would cost each business before it's saved, and archiving.
 * Prices come from the subscription book (priceOf, as quoteFor), never guessed.
 */

export type CatalogPlan = PlanView & {
  /** Businesses on any version of it. */
  subscribers: number;
  /** The same, as the plans list has always called it. */
  businesses: number;
  /** Businesses on each version, newest first. */
  byVersion: { version: number; subscribers: number }[];
  trialing: number;
  /** Of those on it, the ones paying now (active or being chased, not paused). */
  paying: number;
  /** Businesses set to move to its current version at their renewal. */
  movingAtRenewal: number;
  /** What it brings in a month, before VAT, from those paying (not paused). */
  mrrKobo: number;
};

/**
 * A business on a plan: by its Business.planId (what versioning and entitlements read), with its
 * subscription priced from the book when it has one (a business may not have one yet).
 */
type Member = {
  businessId: string;
  name: string;
  planId: string;
  key: string;
  version: number;
  pendingPlanId: string | null;
  entry: BookEntry | null;
};

async function members(book: BookEntry[]): Promise<Member[]> {
  await connectDb();
  const [versions, businesses] = await Promise.all([
    PlanModel.find({}, { key: 1, version: 1 }).lean(),
    BusinessModel.find({ planId: { $ne: null } }, { name: 1, planId: 1, pendingPlanId: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean(),
  ]);
  const plan = new Map(versions.map((v) => [String(v._id), v]));
  const entry = new Map(book.map((e) => [e.businessId, e]));
  return businesses.flatMap((b) => {
    const p = plan.get(String(b.planId));
    if (!p) return [];
    return [
      {
        businessId: String(b._id),
        name: b.name,
        planId: String(b.planId),
        key: p.key,
        version: p.version,
        pendingPlanId: b.pendingPlanId ? String(b.pendingPlanId) : null,
        entry: entry.get(String(b._id)) ?? null,
      },
    ];
  });
}

function summary(plan: PlanView, on: Member[], all: Member[]): CatalogPlan {
  const versions = new Map<number, number>();
  for (const m of on) versions.set(m.version, (versions.get(m.version) ?? 0) + 1);
  return {
    ...plan,
    subscribers: on.length,
    businesses: on.length,
    byVersion: [...versions.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([version, subscribers]) => ({ version, subscribers })),
    trialing: on.filter((m) => m.entry?.status === "trialing").length,
    paying: on.filter((m) => (m.entry?.monthlyKobo ?? 0) > 0).length,
    movingAtRenewal: all.filter((m) => m.pendingPlanId === plan.id).length,
    mrrKobo: on.reduce((n, m) => n + (m.entry?.monthlyKobo ?? 0), 0),
  };
}

/** Every plan's current version, in order (archived ones last), with its subscribers and revenue. */
export async function planCatalog(now = new Date()) {
  const [plans, book, settings] = await Promise.all([listPlans(), subscriptionBook(now), platformSettings()]);
  const all = await members(book);
  const rows = plans
    .map((p) =>
      summary(
        p,
        all.filter((m) => m.key === p.key),
        all,
      ),
    )
    .sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt));
  return {
    plans: rows,
    totals: {
      plans: rows.filter((p) => !p.archivedAt).length,
      subscribers: all.length,
      paying: book.filter((e) => e.monthlyKobo > 0).length,
      mrrKobo: book.reduce((n, e) => n + e.monthlyKobo, 0),
    },
    vat: { vatOn: settings.vatOn, vatRate: settings.vatRate },
  };
}

export type SubscriberRow = {
  businessId: string;
  business: string;
  version: number;
  /** Its subscription's status; "none" before it has one. */
  status: string;
  interval: string | null;
  farms: number | null;
  paused: boolean;
  /** What it pays each period, VAT included; null without a subscription. */
  totalKobo: number | null;
  monthlyKobo: number;
  hasDeal: boolean;
  nextChargeAt: string | null;
  /** The version it moves to at renewal, if set. */
  movingTo: number | null;
};

export type PlanHistoryEntry = {
  id: string;
  at: string;
  title: string;
  reason: string;
  actor: string;
  tone: "neutral" | "brand" | "success" | "warning" | "danger" | "info";
};

const HISTORY: Record<string, { title: string; tone: PlanHistoryEntry["tone"] }> = {
  create: { title: "Plan added", tone: "success" },
  edit: { title: "Plan edited", tone: "info" },
  price: { title: "Prices changed", tone: "warning" },
  show: { title: "Shown on sign-up", tone: "info" },
  hide: { title: "Hidden from sign-up", tone: "neutral" },
  order: { title: "Plans reordered", tone: "neutral" },
  archive: { title: "Archived", tone: "danger" },
  restore: { title: "Restored from the archive", tone: "success" },
};

/** One plan in full: its current version, every version, who's on it, and everything done to it. */
export async function planDetail(key: string, now = new Date()) {
  await connectDb();
  const docs = await PlanModel.find({ key }).sort({ version: -1 }).lean();
  if (!docs.length) throw new HttpError(404, "not_found", "That plan doesn't exist.");
  const versions = docs.map((d) => toPlanView(d as Parameters<typeof toPlanView>[0]));
  const current = versions.find((v) => v.current) ?? versions[0];
  const [book, audits, settings] = await Promise.all([
    subscriptionBook(now),
    AdminAuditModel.find({
      action: "plans.edit",
      $or: [{ "target.id": key }, { "after.key": key }, { kind: "order" }],
    })
      .sort({ at: -1 })
      .limit(200)
      .lean(),
    platformSettings(),
  ]);
  const all = await members(book);
  const on = all.filter((m) => m.key === key);
  const makers = new Map(
    (
      await PlatformUserModel.find({ _id: { $in: docs.map((d) => d.createdBy).filter(Boolean) } }, { name: 1 }).lean()
    ).map((u) => [String(u._id), u.name]),
  );
  const versionOf = new Map(versions.map((v) => [v.id, v.version]));
  const subscribers: SubscriberRow[] = on
    .map(({ businessId, name, version, pendingPlanId, entry: e }) => ({
      businessId,
      business: name,
      version,
      status: e?.status ?? "none",
      interval: e?.interval ?? null,
      farms: e?.farms ?? null,
      paused: !!e?.paused,
      totalKobo: e ? e.price.total : null,
      monthlyKobo: e?.monthlyKobo ?? 0,
      hasDeal: !!e?.deal,
      nextChargeAt: e?.nextChargeAt ? e.nextChargeAt.toISOString() : null,
      movingTo: pendingPlanId ? (versionOf.get(pendingPlanId) ?? null) : null,
    }))
    .sort((a, b) => a.business.localeCompare(b.business));
  const history: PlanHistoryEntry[] = audits.map((a) => ({
    id: String(a._id),
    at: new Date(a.at).toISOString(),
    title: HISTORY[a.kind ?? ""]?.title ?? "Plan changed",
    reason: a.reason,
    actor: `${a.adminName} (Fowlex)`,
    tone: HISTORY[a.kind ?? ""]?.tone ?? "info",
  }));
  return {
    plan: summary(current, on, all),
    versions: versions.map((v) => ({
      ...v,
      subscribers: on.filter((m) => m.planId === v.id).length,
      createdByName: makers.get(String(docs.find((d) => String(d._id) === v.id)?.createdBy)) ?? null,
    })),
    subscribers,
    history,
    vat: { vatOn: settings.vatOn, vatRate: settings.vatRate },
  };
}

/**
 * What saving `input` over the plan `key` would do, priced: whether it makes a new version, and
 * for each business on the plan, what it pays now and what it would pay on the new terms (its
 * interval, farms and deal, VAT now), per period and a month.
 */
export async function movePreview(key: string, input: Record<string, unknown>, now = new Date()) {
  const values = validatePlan(input);
  const current = (await listPlans()).find((p) => p.key === key);
  if (!current) throw new HttpError(404, "not_found", "That plan doesn't exist.");
  const [book, settings] = await Promise.all([subscriptionBook(now), platformSettings()]);
  const all = await members(book);
  const on = all.filter((m) => m.key === key);
  const next = { ...current, ...values };
  const changes = termsDiffer(current, next);
  // On the current version, or set to move to it at renewal: its terms are promised to someone.
  const onCurrent = on.some((m) => m.planId === current.id) || all.some((m) => m.pendingPlanId === current.id);
  const businesses = on
    .map(({ businessId, name, version, entry: e }) => {
      const after = e && priceOf({ plan: next, interval: e.interval, farms: e.farms, deal: e.deal, settings });
      return {
        id: businessId,
        name,
        version,
        status: e?.status ?? "none",
        interval: e?.interval ?? null,
        farms: e?.farms ?? null,
        hasDeal: !!e?.deal,
        nowKobo: e ? e.price.total : null,
        afterKobo: after ? after.total : null,
        nowMonthlyKobo: e ? monthlyOf(e.price.afterDeal, e.interval) : 0,
        afterMonthlyKobo: e && after ? monthlyOf(after.afterDeal, e.interval) : 0,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    newVersion: onCurrent && changes,
    changesTerms: changes,
    businesses,
    monthlyChangeKobo: businesses.reduce((n, b) => n + b.afterMonthlyKobo - b.nowMonthlyKobo, 0),
  };
}

/**
 * Retires a plan (plans.edit, with a reason): hidden from sign-up and offered to nobody new; the
 * businesses on it stay on it until moved. Or brings it back (`archived: false`), still hidden
 * until shown. The default plan can't be archived.
 */
export async function archivePlan(key: string, input: Record<string, unknown>) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  if (typeof input.archived !== "boolean")
    throw new HttpError(400, "invalid", "Choose archive or restore.", "archived");
  await connectDb();
  const plan = await PlanModel.findOne({ key, current: true }).lean();
  if (!plan) throw new HttpError(404, "not_found", "That plan doesn't exist.");
  if (input.archived && plan.isDefault)
    throw new HttpError(409, "default_plan", "New businesses get this plan. Make another plan the default first.");
  const archived = input.archived;
  if (archived === !!plan.archivedAt) return;
  await adminAction(
    {
      action: "plans.edit",
      kind: archived ? "archive" : "restore",
      target: { type: "plan", id: key },
      reason,
      after: { archived },
    },
    async (session) => {
      await PlanModel.updateOne(
        { _id: plan._id },
        archived ? { archivedAt: new Date(), public: false } : { archivedAt: null },
        { session },
      );
      // Nobody is moved onto a retired plan at their renewal.
      if (archived)
        await BusinessModel.updateMany({ pendingPlanId: plan._id }, { pendingPlanId: null }, { session }).setOptions(
          ALL_BUSINESSES,
        );
    },
  );
}
