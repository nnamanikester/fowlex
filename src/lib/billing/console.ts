import "server-only";

import { Types } from "mongoose";

import { dealAt, dealsOf } from "./deals";
import { paymentsOf } from "./payments";
import { quoteFor } from "./quote";
import { deletionOf } from "./retention";
import { subscriptionOf, toSubscriptionView } from "./subscriptions";
import { HttpError } from "@/lib/auth/guard";
import { listPlans } from "@/lib/plans/service";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";

/**
 * One business's billing for the console: its subscription, the plan it's on, the price it pays
 * now (priceOf, the same as its billing page and its next charge), its deal in force, and every
 * deal it has had.
 */
export async function businessBilling(id: string, now = new Date()) {
  await connectDb();
  const business = Types.ObjectId.isValid(id)
    ? await BusinessModel.findOne({ _id: id }, { name: 1 }).setOptions(ALL_BUSINESSES).lean()
    : null;
  if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
  const [sub, deal, deals] = await Promise.all([subscriptionOf(id), dealAt(id, now), dealsOf(id)]);
  const quote = sub
    ? await quoteFor(id, { planId: sub.planId, interval: sub.interval, farms: sub.farmsPaidFor ?? 1, at: now })
    : null;
  return {
    deletion: await deletionOf(id),
    payments: await paymentsOf(id),
    /** The plans staff may put it on (their current versions). */
    plans: (await listPlans()).map((p) => ({ key: p.key, name: p.name })),
    subscription: sub ? toSubscriptionView(sub) : null,
    plan: quote && { id: quote.plan.id, name: quote.plan.name, version: quote.plan.version },
    price: quote?.price ?? null,
    deal,
    deals,
  };
}

export type BusinessBilling = Awaited<ReturnType<typeof businessBilling>>;
