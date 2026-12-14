import "server-only";

import { subscriptionOf } from "./subscriptions";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { SubscriptionModel } from "@/models/subscription";

/**
 * An owner stops their subscription (the billing page): it isn't renewed, and the business keeps
 * full use to the end of the period it paid for (or its trial), then is cancelled and reads only,
 * every record kept and exportable (src/lib/billing/retention.ts says for how long). Until then
 * they can change their mind (resumeSubscription).
 */
export async function cancelSubscription(actor: Pick<CurrentUser, "businessId">) {
  await connectDb();
  const sub = await subscriptionOf(actor.businessId);
  if (sub?.status !== "active" && sub?.status !== "trialing")
    throw new HttpError(409, "not_running", "Only a subscription that's running can be cancelled.");
  await SubscriptionModel.updateOne(
    { _id: sub._id, businessId: actor.businessId },
    { $set: { cancelAtPeriodEnd: true, nextChargeAt: null } },
  );
  return { endsAt: (sub.status === "trialing" ? sub.trialEndsAt : sub.currentPeriodEnd)?.toISOString() ?? null };
}

/** Takes a cancellation back before the period ends: it renews as before. */
export async function resumeSubscription(actor: Pick<CurrentUser, "businessId">) {
  await connectDb();
  const sub = await subscriptionOf(actor.businessId);
  if (!sub?.cancelAtPeriodEnd || (sub.status !== "active" && sub.status !== "trialing"))
    throw new HttpError(409, "not_cancelling", "There's no cancellation to take back.");
  await SubscriptionModel.updateOne(
    { _id: sub._id, businessId: actor.businessId },
    {
      $set: {
        cancelAtPeriodEnd: false,
        nextChargeAt: sub.authorizationCode
          ? sub.status === "trialing"
            ? sub.trialEndsAt
            : sub.currentPeriodEnd
          : null,
      },
    },
  );
}
