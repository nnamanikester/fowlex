import "server-only";

import { Types } from "mongoose";

import { dealAt } from "./deals";
import {
  applyPaid,
  checkoutReference,
  type PaymentDoc,
  paymentsOf,
  pricedFields,
  returnPath,
  settleBillingPayment,
} from "./payments";
import { afterPaid } from "./expense";
import { invoicesOf } from "./invoices";
import { openCheckout } from "./paystack";
import { platformSettings } from "./platform";
import { quoteFor } from "./quote";
import { INTERVALS, type Interval, isReadOnly } from "./status";
import { subscriptionOf, toSubscriptionView } from "./subscriptions";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb, withTransaction } from "@/lib/db";
import { regionOfBusiness } from "@/lib/money/region";
import { feeSchedule } from "@/lib/money/schedule";
import { currentPlan, listPlans, planById, planOf, type PlanView } from "@/lib/plans/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { workOutEntitlements } from "@/lib/plans/entitlements";
import { pausedFeatures } from "@/lib/plans/paused";
import { LIMIT_KEYS, type Limits } from "@/lib/plans/features";
import { countOf } from "@/lib/plans/guard";
import type { Usage } from "./recommend";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";

/** How a business may pay Fowlex at checkout. */
export const CHECKOUT_CHANNELS = ["card", "bank_transfer"];

/** A plan as the billing page offers it: the numbers priceOf needs, and what it includes. */
export type PlanChoice = Pick<
  PlanView,
  | "key"
  | "name"
  | "description"
  | "monthlyKobo"
  | "yearlyKobo"
  | "farmsIncluded"
  | "extraFarmKobo"
  | "features"
  | "limits"
> & { id: string; current: boolean };

const choiceOf = (p: PlanView, current: boolean, paused: readonly string[] = []): PlanChoice => ({
  id: p.id,
  key: p.key,
  name: p.name,
  description: p.description,
  monthlyKobo: p.monthlyKobo,
  yearlyKobo: p.yearlyKobo,
  farmsIncluded: p.farmsIncluded,
  extraFarmKobo: p.extraFarmKobo,
  features: p.features.filter((f) => !paused.includes(f)),
  limits: p.limits,
  current,
});

/**
 * The plans a business may pay for: every shown plan's current version, except its own plan, which
 * it keeps at the version (and price) it's on; and its own plan even when it isn't shown. A feature
 * Fowlex has paused for everyone (Settings → Features) is left out of each, so no plan card offers
 * it, and nothing recommends a plan for it.
 */
export async function planChoices(businessId: unknown): Promise<PlanChoice[]> {
  const [own, plans, paused] = await Promise.all([planOf(businessId), listPlans(), pausedFeatures()]);
  const choices = plans
    .filter((p) => p.public || p.key === own?.key)
    .map((p) => (own && p.key === own.key ? choiceOf(own, true, paused) : choiceOf(p, false, paused)));
  if (own && !choices.some((c) => c.key === own.key)) choices.push(choiceOf(own, true, paused));
  return choices;
}

/** The farms a price covers: at least one; a plan that can't add farms covers just its own. */
const farmsFor = (plan: PlanView, farms: number) =>
  plan.extraFarmKobo == null && plan.farmsIncluded != null ? plan.farmsIncluded : farms;

/** Checks what the billing page sent: the plan (one it may choose), the interval and farms. */
export async function chosenPlan(businessId: string, input: Record<string, unknown>) {
  const key = typeof input.plan === "string" ? input.plan : "";
  const choice = (await planChoices(businessId)).find((c) => c.key === key);
  const plan = choice && (await planById(choice.id));
  if (!plan) throw new HttpError(400, "invalid", "Choose a plan.", "plan");
  const interval = input.interval as Interval;
  if (!INTERVALS.includes(interval)) throw new HttpError(400, "invalid", "Choose monthly or yearly.", "interval");
  const farms = input.farms;
  if (typeof farms !== "number" || !Number.isInteger(farms) || farms < 1 || farms > 500)
    throw new HttpError(400, "invalid", "Enter how many farms, from 1.", "farms");
  return { plan, interval, farms: farmsFor(plan, farms) };
}

/**
 * Starts paying for a plan (an owner, on the billing page): works out the price with quoteFor (the
 * same priceOf the page showed), keeps it as a waiting BillingPayment, and opens Paystack's
 * checkout on Fowlex's account (card or bank transfer), marked as this business's subscription
 * payment. Nothing to pay (a 100% deal) applies at once, without Paystack.
 */
export async function startCheckout(actor: CurrentUser, input: Record<string, unknown>, origin: string) {
  const businessId = actor.businessId;
  const { plan, interval, farms } = await chosenPlan(businessId, input);
  await connectDb();
  const sub = await subscriptionOf(businessId);
  // A trial that's over (or waiting for its card) only reads: paying for its own plan is what it needs.
  if (sub && (sub.status === "active" || sub.status === "trialing") && !isReadOnly(sub)) {
    // What it has already: nothing to pay for, and nothing recorded (each click used to add a payment).
    if (String(sub.planId) === plan.id && sub.interval === interval && (sub.farmsPaidFor ?? 1) === farms)
      throw new HttpError(409, "nothing_to_change", "That's your plan now: there's nothing to change.", "plan");
    // A paid-up subscription changes (prorated, or at the renewal); it never starts a period again.
    if (sub.status === "active") {
      const { changePlan } = await import("./changes");
      const result = await changePlan(actor, input, origin);
      return "url" in result && result.url
        ? { paid: false as const, url: result.url, change: result.preview }
        : { paid: true as const, change: result.preview };
    }
  }
  const { price } = await quoteFor(businessId, { planId: plan.id, interval, farms });
  const deal = await dealAt(businessId);
  const reference = checkoutReference(businessId);
  const fields = {
    businessId,
    reference,
    kind: "subscription" as const,
    method: "checkout" as const,
    planId: new Types.ObjectId(plan.id),
    ...pricedFields(price, deal?.id ?? null),
  };
  await connectDb();
  if (price.total === 0) {
    const now = new Date();
    const made = await withTransaction(async (session) => {
      const [made] = await BillingPaymentModel.create(
        [{ ...fields, status: "success" as const, channel: "deal", paidAt: now }],
        { session },
      );
      await applyPaid(made.toObject() as PaymentDoc, null, now, session);
      return made;
    });
    await afterPaid(made._id, origin);
    return { paid: true as const, reference, price };
  }
  await BillingPaymentModel.create(fields);
  const url = await openCheckout({
    email: actor.email,
    amountKobo: price.total,
    reference,
    callbackUrl: `${origin}${returnPath(input.returnTo)}`,
    channels: CHECKOUT_CHANNELS,
    metadata: {
      purpose: "fowlex_subscription",
      businessId,
      plan: plan.key,
      planVersion: plan.version,
      interval,
      farms,
    },
  });
  return { paid: false as const, url, reference, price };
}

/**
 * The owner back from Paystack with a reference: checked with Paystack and applied once. Only a
 * reference of this business's own payments is looked at.
 */
export async function confirmCheckout(actor: CurrentUser, reference: unknown) {
  const ref = typeof reference === "string" ? reference : "";
  await connectDb();
  if (!ref || !(await BillingPaymentModel.exists({ reference: ref, businessId: actor.businessId })))
    throw new HttpError(404, "not_found", "That payment isn't one of yours.");
  return { status: await settleBillingPayment(ref) };
}

/** Everything the billing page shows: where the subscription stands, its price now, the plans, payments. */
export async function billingOverview(businessId: string, now = new Date()) {
  await connectDb();
  const [sub, deal, settings, plans, payments, activeFarms, entitlements, business, invoices] = await Promise.all([
    subscriptionOf(businessId),
    dealAt(businessId, now),
    platformSettings(),
    planChoices(businessId),
    paymentsOf(businessId),
    FarmModel.countDocuments({ businessId, status: "active" }),
    workOutEntitlements(businessId),
    BusinessModel.findOne({ _id: businessId }, { planId: 1 }).lean(),
    invoicesOf(businessId),
  ]);
  const usage = await usageOf(businessId, entitlements.limits);
  const quote = sub
    ? await quoteFor(businessId, { planId: sub.planId, interval: sub.interval, farms: sub.farmsPaidFor ?? 1, at: now })
    : null;
  const plan = quote?.plan ?? (await planOf(businessId)) ?? (await currentPlan("starter"));
  const pending = sub ? await pendingChange(businessId, sub) : null;
  return {
    subscription: sub ? toSubscriptionView(sub) : null,
    readOnly: isReadOnly(sub, now),
    plan: plan && { key: plan.key, name: plan.name, version: plan.version },
    /** Whether the business is on that plan (a subscription, or Business.planId), not just shown the default. */
    onPlan: !!sub || !!business?.planId,
    /** What it may use now, and what Fowlex added for it on top of its plan (feature overrides). */
    features: entitlements.features,
    extras: entitlements.extras,
    price: quote?.price ?? null,
    deal,
    settings: { vatOn: settings.vatOn, vatRate: settings.vatRate },
    plans,
    payments,
    activeFarms,
    pending,
    invoices,
    usage,
    paystackFee: await passedOnFee(businessId),
  };
}

/**
 * Paystack's fee on paying, when Fowlex's Paystack passes it on to the payer (the fee schedule's
 * `feePaidBy`, as the Paystack Dashboard is set): its checkout adds it to the price. Null when not.
 */
async function passedOnFee(businessId: string) {
  const region = await regionOfBusiness(businessId);
  const schedule = await feeSchedule(region);
  return schedule.feePaidBy === "customer" ? { region, schedule: schedule.payment } : null;
}

/** How much of each limit its plan sets the business uses now (the billing page's meters). */
async function usageOf(businessId: string, limits: Limits): Promise<Usage[]> {
  return Promise.all(
    LIMIT_KEYS.map(async (key) => ({ key, used: await countOf(key, businessId), limit: limits[key] ?? null })),
  );
}

/** A change waiting for the renewal: the plan it moves to (its name), monthly or yearly, and the farms. */
async function pendingChange(
  businessId: string,
  sub: {
    planId: unknown;
    interval: string;
    farmsPaidFor?: number | null;
    pendingInterval?: string | null;
    pendingFarms?: number | null;
    currentPeriodEnd?: Date | null;
  },
) {
  const business = await BusinessModel.findOne({ _id: businessId }, { pendingPlanId: 1 }).lean();
  if (!business?.pendingPlanId && !sub.pendingInterval && !sub.pendingFarms) return null;
  const plan = business?.pendingPlanId ? await planById(business.pendingPlanId) : await planById(sub.planId);
  return {
    plan: plan?.name ?? "",
    interval: (sub.pendingInterval ?? sub.interval) as Interval,
    farms: sub.pendingFarms ?? sub.farmsPaidFor ?? 1,
    at: sub.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
  };
}

export type BillingOverview = Awaited<ReturnType<typeof billingOverview>>;
