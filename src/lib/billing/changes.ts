import "server-only";

import { randomBytes } from "node:crypto";

import { Types } from "mongoose";

import { CHECKOUT_CHANNELS, chosenPlan } from "./checkout";
import { dealAt } from "./deals";
import { deliverInvoice } from "./invoices";
import { applyPaid, type PaymentDoc, pricedFields, recordVerified } from "./payments";
import { chargeCard, openCheckout } from "./paystack";
import { type Price, prorate } from "./price";
import { quoteFor } from "./quote";
import { type Interval, periodEnd } from "./status";
import { setSubscriptionPlan, subscriptionOf } from "./subscriptions";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb, withTransaction } from "@/lib/db";
import { closeFarm } from "@/lib/farms/manage";
import { FEATURES, type FeatureKey, LIMIT_KEYS, type LimitKey } from "@/lib/plans/features";
import type { PlanView } from "@/lib/plans/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { SubscriptionModel } from "@/models/subscription";

const DAY = 86_400_000;

/** A choice that is what the business already has: refused, so a click never records a payment for nothing. */
export const nothingToChange = () =>
  new HttpError(409, "nothing_to_change", "That's your plan now: there's nothing to change.", "plan");

/**
 * Changing plan, farms or monthly/yearly on a subscription that's running (plan step 4.8):
 *
 * - On a trial: the trial carries on with the new choice; nothing is charged.
 * - Costing more before any deal (an upgrade, more farms), same interval: it starts now, and the difference is
 *   charged for the days left in the period (prorate: the new price for those days, less the old
 *   price for them; VAT on the difference), with its own reference, on the saved card, else at
 *   Paystack's checkout. The period stays as it is.
 * - Monthly to yearly: a new year starts now. The year's price is charged, less the unused days of
 *   the month already paid for (credited at the monthly price for those days). A credit larger
 *   than the year's price is never paid out: the charge is at least zero.
 * - Costing the same or less (a downgrade, fewer farms), or yearly to monthly: it takes effect at
 *   the next renewal (Business.pendingPlanId, Subscription.pendingInterval and pendingFarms), and
 *   the owner is told what switches off then. Nothing is refunded for the rest of the period.
 *
 * Whatever the change, the business can't be left with more open farms than the new choice allows
 * (the plan's farm limit, or the farms paid for when it bills extra farms): the owner chooses which
 * to close, and they are closed (the Farms page's close, closeFarm) before the change is accepted.
 */
export type ChangeKind = "trial" | "now" | "yearly_now" | "at_renewal";

type Lost = {
  features: { key: FeatureKey; label: string }[];
  limits: { key: LimitKey; from: number | null; to: number | null }[];
};

export type ChangePreview = {
  kind: ChangeKind;
  plan: { key: string; name: string };
  interval: Interval;
  farms: number;
  /** What is charged now; null when nothing is (a trial, or a change at renewal). */
  charge: Price | null;
  /** The price each period after the change. */
  price: Price;
  /** When it takes effect. */
  effectiveAt: string;
  daysLeft: number;
  daysInPeriod: number;
  /** What the new choice doesn't have that the current one does. */
  lose: Lost;
  /** The farms it allows (null: any number), the open ones, and how many must close first. */
  allowedFarms: number | null;
  openFarms: { id: string; name: string }[];
  mustClose: number;
};

/** What `to` takes away from `from`: features it doesn't include, and limits lower than before. */
export function whatIsLost(
  from: Pick<PlanView, "features" | "limits">,
  to: Pick<PlanView, "features" | "limits">,
): Lost {
  const keep = new Set(to.features);
  const below = (a: number | null, b: number | null) => b != null && (a == null || b < a);
  return {
    features: from.features
      .filter((f) => !keep.has(f) && FEATURES[f])
      .map((key) => ({ key, label: FEATURES[key].label })),
    limits: LIMIT_KEYS.filter((k) => below(from.limits[k] ?? null, to.limits[k] ?? null)).map((key) => ({
      key,
      from: from.limits[key] ?? null,
      to: to.limits[key] ?? null,
    })),
  };
}

/** The farms a choice allows open: the plan's limit, else the farms paid for when it bills extra farms. */
export const farmsAllowed = (plan: Pick<PlanView, "limits" | "farmsIncluded" | "extraFarmKobo">, farms: number) =>
  plan.limits.farms ?? (plan.extraFarmKobo != null && plan.farmsIncluded != null ? farms : null);

async function workOut(businessId: string, input: Record<string, unknown>, now: Date) {
  await connectDb();
  const sub = await subscriptionOf(businessId);
  if (!sub) throw new HttpError(409, "no_subscription", "Choose a plan and pay for it first.");
  if (sub.status !== "active" && sub.status !== "trialing")
    throw new HttpError(409, "pay_first", "Pay what's due first; then change your plan.");
  const { plan, interval, farms } = await chosenPlan(businessId, input);
  const oldFarms = sub.farmsPaidFor ?? 1;
  const oldInterval = sub.interval as Interval;
  const [current, next] = await Promise.all([
    quoteFor(businessId, { planId: sub.planId, interval: oldInterval, farms: oldFarms, at: now }),
    quoteFor(businessId, { planId: plan.id, interval, farms, at: now }),
  ]);
  if (plan.id === current.plan.id && interval === oldInterval && farms === oldFarms) throw nothingToChange();

  const start = sub.currentPeriodStart;
  const end = sub.currentPeriodEnd;
  const daysInPeriod = start && end ? Math.max(1, Math.round((end.getTime() - start.getTime()) / DAY)) : 0;
  const daysLeft = end ? Math.min(daysInPeriod, Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY))) : 0;
  const kind: ChangeKind =
    sub.status === "trialing"
      ? "trial"
      : oldInterval === "monthly" && interval === "yearly"
        ? "yearly_now"
        : oldInterval === "yearly" && interval === "monthly"
          ? "at_renewal"
          : next.price.base > current.price.base
            ? "now"
            : "at_renewal";
  const charge =
    kind === "now" || kind === "yearly_now"
      ? prorate({
          to: next.price,
          from: current.price,
          toName: next.plan.name,
          fromName: current.plan.name,
          daysLeft,
          daysInPeriod,
          fresh: kind === "yearly_now",
        })
      : null;
  const allowedFarms = farmsAllowed(plan, farms);
  const open = await FarmModel.find({ businessId, status: { $ne: "closed" } }, { name: 1 })
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  return {
    sub,
    plan,
    current: current.plan,
    kind,
    preview: {
      kind,
      plan: { key: plan.key, name: plan.name },
      interval,
      farms,
      charge,
      price: next.price,
      effectiveAt: (kind === "at_renewal" && end ? end : now).toISOString(),
      daysLeft,
      daysInPeriod,
      lose: whatIsLost(current.plan, plan),
      allowedFarms,
      openFarms: open.map((f) => ({ id: String(f._id), name: f.name })),
      mustClose: allowedFarms == null ? 0 : Math.max(0, open.length - allowedFarms),
    } satisfies ChangePreview,
  };
}

/** What a change would do, for the billing page to show before the owner confirms. */
export async function previewChange(
  actor: Pick<CurrentUser, "businessId">,
  input: Record<string, unknown>,
  now = new Date(),
) {
  return (await workOut(actor.businessId, input, now)).preview;
}

const changeReference = (businessId: unknown) => `chg_${String(businessId)}_${randomBytes(5).toString("hex")}`;

/**
 * Makes a change the owner confirmed on the billing page (see above). `closeFarmIds` names the
 * farms to close when the new choice allows fewer than are open. Answers what happened: `done`
 * (now, or `at_renewal` with its day), or `url` (Paystack's checkout, to pay the difference).
 */
export async function changePlan(actor: CurrentUser, input: Record<string, unknown>, origin: string, now = new Date()) {
  const { sub, plan, kind, preview } = await workOut(actor.businessId, input, now);
  const businessId = actor.businessId;

  if (preview.mustClose > 0) {
    const asked = Array.isArray(input.closeFarmIds) ? input.closeFarmIds.map(String) : [];
    const close = [...new Set(asked)].filter((id) => preview.openFarms.some((f) => f.id === id));
    if (close.length < preview.mustClose)
      throw new HttpError(
        409,
        "choose_farms",
        `${plan.name} allows ${preview.allowedFarms} open farm${preview.allowedFarms === 1 ? "" : "s"}. Choose ${preview.mustClose} to close first.`,
        "closeFarmIds",
        { mustClose: preview.mustClose, openFarms: preview.openFarms },
      );
    for (const id of close) await closeFarm(actor, id);
  }

  if (kind === "trial") {
    await withTransaction(async (session) => {
      await SubscriptionModel.updateOne(
        { _id: sub._id, businessId },
        {
          $set: { interval: preview.interval, farmsPaidFor: preview.farms, pendingInterval: null, pendingFarms: null },
        },
        { session },
      );
      await setSubscriptionPlan(businessId, plan.id, session);
    });
    return { done: "now" as const, preview };
  }

  if (kind === "at_renewal") {
    await withTransaction(async (session) => {
      await SubscriptionModel.updateOne(
        { _id: sub._id, businessId },
        { $set: { pendingInterval: preview.interval, pendingFarms: preview.farms } },
        { session },
      );
      await BusinessModel.updateOne(
        { _id: businessId },
        { $set: { pendingPlanId: plan.id === String(sub.planId) ? null : new Types.ObjectId(plan.id) } },
        { session },
      ).setOptions(ALL_BUSINESSES);
    });
    return { done: "at_renewal" as const, effectiveAt: preview.effectiveAt, preview };
  }

  const charge = preview.charge!;
  const yearly = kind === "yearly_now";
  const deal = await dealAt(businessId, now);
  const fields = {
    businessId,
    kind: "subscription" as const,
    method: "change" as const,
    planId: new Types.ObjectId(plan.id),
    periodStart: yearly ? now : sub.currentPeriodStart,
    periodEnd: yearly ? periodEnd(now, "yearly") : sub.currentPeriodEnd,
    ...pricedFields(charge, deal?.id ?? null),
  };
  if (charge.total === 0) {
    const made = await withTransaction(async (session) => {
      const [made] = await BillingPaymentModel.create(
        [
          {
            ...fields,
            reference: changeReference(businessId),
            status: "success" as const,
            channel: "deal",
            paidAt: now,
          },
        ],
        { session },
      );
      await applyPaid(made.toObject() as PaymentDoc, null, now, session);
      return made;
    });
    await deliverInvoice(made._id, origin);
    return { done: "now" as const, preview };
  }

  if (sub.authorizationCode) {
    const reference = changeReference(businessId);
    const payment = (await BillingPaymentModel.create({ ...fields, reference })).toObject() as PaymentDoc;
    const verified = await chargeCard({
      authorizationCode: sub.authorizationCode,
      email: sub.card?.email || actor.email,
      amountKobo: charge.total,
      reference,
      metadata: { purpose: "fowlex_subscription", businessId, change: kind, plan: plan.key, farms: preview.farms },
    });
    const settled = await recordVerified(payment, verified, now);
    if (settled === "success") return { done: "now" as const, preview };
    if (settled === "pending") return { done: "pending" as const, preview };
    // Refused: the owner pays at checkout instead.
  }

  const reference = changeReference(businessId);
  await BillingPaymentModel.create({ ...fields, reference });
  const url = await openCheckout({
    email: actor.email,
    amountKobo: charge.total,
    reference,
    callbackUrl: `${origin}/settings/billing`,
    channels: CHECKOUT_CHANNELS,
    metadata: { purpose: "fowlex_subscription", businessId, change: kind, plan: plan.key, farms: preview.farms },
  });
  return { url, preview };
}

/** Takes back a change waiting for the renewal: the business renews as it is. */
export async function cancelPendingChange(actor: Pick<CurrentUser, "businessId">) {
  await connectDb();
  await SubscriptionModel.updateOne(
    { businessId: actor.businessId },
    { $set: { pendingInterval: null, pendingFarms: null } },
  );
  await BusinessModel.updateOne({ _id: actor.businessId }, { $set: { pendingPlanId: null } }).setOptions(
    ALL_BUSINESSES,
  );
}
