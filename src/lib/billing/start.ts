import { type ClientSession, Types } from "mongoose";

import { SubscriptionModel } from "@/models/subscription";

const DAY = 86_400_000;

/** What starting billing needs to know of the plan a business chose. */
export type StartingPlan = {
  id: string;
  farmsIncluded: number | null;
  trial: { on: boolean; days: number; cardNeeded: boolean };
};

/**
 * Starts billing for a new business on the plan it chose, in the same transaction that makes it
 * (createBusiness). Kept free of server-only imports: the data migrations make businesses too.
 *
 * - a trial with no card needed: trialing at once, for the plan's days;
 * - a trial that needs a card: trialing, but waiting for the card (read-only until it's saved;
 *   the days start then, src/lib/billing/card.ts applyCardCheck);
 * - no trial: nothing is free, so it reads only until its first payment on the billing page.
 */
export async function startSubscription(
  businessId: unknown,
  plan: StartingPlan,
  {
    now = new Date(),
    session,
    interval = "monthly",
  }: { now?: Date; session?: ClientSession; interval?: "monthly" | "yearly" } = {},
) {
  const trial = plan.trial.on && plan.trial.days > 0;
  const endsAt = trial && !plan.trial.cardNeeded ? new Date(now.getTime() + plan.trial.days * DAY) : null;
  const [sub] = await SubscriptionModel.create(
    [
      {
        businessId: new Types.ObjectId(String(businessId)),
        planId: new Types.ObjectId(plan.id),
        // How it chose to pay: what the trial's end (or the first checkout) charges.
        interval,
        farmsPaidFor: plan.farmsIncluded ?? 1,
        status: trial ? ("trialing" as const) : ("read_only" as const),
        statusChangedAt: now,
        trialAwaitingCard: trial && plan.trial.cardNeeded,
        trialDays: trial ? plan.trial.days : 0,
        trialEndsAt: endsAt,
        currentPeriodStart: endsAt ? now : null,
        currentPeriodEnd: endsAt,
        nextChargeAt: null,
      },
    ],
    { session },
  );
  return sub;
}
