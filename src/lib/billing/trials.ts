import { withoutSuspended } from "@/lib/businesses/standing";
import "server-only";

import { Types } from "mongoose";

import { chargeDue } from "./charge";
import { CARD_CHECK_KOBO } from "./card";
import { checkoutReference, returnPath } from "./payments";
import { openCheckout } from "./paystack";
import { moveSubscription, subscriptionOf } from "./subscriptions";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin, sendTemplate } from "@/lib/emails/send";
import { trialEnded, trialEnding } from "@/lib/emails/templates";
import { ALL_BUSINESSES, asPlatform, inBusiness } from "@/lib/tenancy/context";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { SubscriptionModel } from "@/models/subscription";
import { UserModel } from "@/models/user";

const DAY = 86_400_000;

/** Days before a trial ends that the owners are reminded. */
export const TRIAL_REMINDER_DAYS = [7, 3, 1];

/** Opens Paystack's card checkout for the card check: card only, refunded once it's saved. */
export async function startCardCheck(actor: CurrentUser, origin: string, returnTo?: unknown) {
  const reference = checkoutReference(actor.businessId);
  await connectDb();
  const sub = await subscriptionOf(actor.businessId);
  await BillingPaymentModel.create({
    businessId: actor.businessId,
    reference,
    kind: "card_check",
    method: "checkout",
    planId: sub?.planId ?? null,
    amountKobo: CARD_CHECK_KOBO,
    baseKobo: CARD_CHECK_KOBO,
    lines: [{ label: "Card check, refunded", amount: CARD_CHECK_KOBO }],
  });
  const url = await openCheckout({
    email: actor.email,
    amountKobo: CARD_CHECK_KOBO,
    reference,
    callbackUrl: `${origin}${returnPath(returnTo)}`,
    channels: ["card"],
    metadata: { purpose: "fowlex_card_check", businessId: actor.businessId },
  });
  return { url, reference };
}

/**
 * Gives one business more trial, from the console (subscription.change), with a reason: `days`
 * more from its current end (1 to 90). Only a trial that's running can be extended; its
 * reminders start again for the new end.
 */
export async function extendTrial(businessId: string, input: Record<string, unknown>) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const days = input.days;
  if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 90)
    throw new HttpError(400, "invalid", "Enter the days to add, from 1 to 90.", "days");
  await connectDb();
  const business = Types.ObjectId.isValid(businessId)
    ? await BusinessModel.findOne({ _id: businessId }, { _id: 1 }).setOptions(ALL_BUSINESSES).lean()
    : null;
  if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
  const sub = await subscriptionOf(businessId);
  if (sub?.status !== "trialing" || !sub.trialEndsAt)
    throw new HttpError(409, "not_trialing", "Only a trial that's running can be extended.");
  const endsAt = new Date(sub.trialEndsAt.getTime() + days * DAY);
  return adminAction(
    {
      action: "subscription.change",
      kind: "extend_trial",
      target: { businessId, type: "subscription", id: sub._id },
      reason,
      before: { trialEndsAt: sub.trialEndsAt.toISOString() },
      after: { trialEndsAt: endsAt.toISOString(), days },
    },
    async (session) => {
      await SubscriptionModel.updateOne(
        { _id: sub._id, businessId },
        {
          $set: {
            trialEndsAt: endsAt,
            currentPeriodEnd: endsAt,
            trialRemindersSent: [],
            ...(sub.authorizationCode && { nextChargeAt: endsAt }),
          },
        },
        { session },
      );
      return { trialEndsAt: endsAt.toISOString() };
    },
  );
}

/** The active owners of a business, to email. */
const ownersOf = (businessId: unknown) =>
  UserModel.find({ businessId: String(businessId), role: "owner", status: "active" }, { email: 1, name: 1 }).lean();

/**
 * Daily: owners of a business whose trial ends in 7, 3 or 1 days are reminded, once for each, in
 * its brand: when it ends and, with a card on file, that it's charged then; without one, that
 * it'll read only until it's paid. Returns how many businesses were reminded.
 */
export async function sendTrialReminders(now = new Date(), origin = appOrigin()) {
  const running = await asPlatform(async () => {
    await connectDb();
    return SubscriptionModel.find(
      { status: "trialing", trialAwaitingCard: { $ne: true }, trialEndsAt: { $gt: now } },
      { businessId: 1, trialEndsAt: 1, trialRemindersSent: 1, authorizationCode: 1 },
    ).lean();
  });
  let told = 0;
  for (const sub of await withoutSuspended(running)) {
    const left = Math.ceil((sub.trialEndsAt!.getTime() - now.getTime()) / DAY);
    if (!TRIAL_REMINDER_DAYS.includes(left) || (sub.trialRemindersSent ?? []).includes(left)) continue;
    await inBusiness(sub.businessId, async () => {
      // Claimed first, so two runs at once remind once.
      const claimed = await SubscriptionModel.updateOne(
        { _id: sub._id, trialRemindersSent: { $ne: left } },
        { $addToSet: { trialRemindersSent: left } },
      );
      if (!claimed.modifiedCount) return;
      for (const owner of await ownersOf(sub.businessId))
        await sendTemplate(
          String(sub.businessId),
          owner.email,
          trialEnding({
            name: owner.name,
            days: left,
            endDate: lagosToday(sub.trialEndsAt!),
            hasCard: !!sub.authorizationCode,
            link: `${origin}/settings/billing`,
          }),
          { origin },
        ).catch((error) => console.error("[billing] trial reminder", String(sub.businessId), error));
      told++;
    });
  }
  return told;
}

/**
 * Daily: trials that have ended. With a card on file, it's charged for the first period
 * (chargeDue: active, or past_due if refused); without one, the business reads only, nothing lost,
 * and its owners are told how to pay. Returns how many trials ended.
 */
export async function endTrials(now = new Date(), origin = appOrigin()) {
  const ended = await asPlatform(async () => {
    await connectDb();
    return SubscriptionModel.find(
      { status: "trialing", trialAwaitingCard: { $ne: true }, trialEndsAt: { $lte: now } },
      { businessId: 1, authorizationCode: 1, cancelAtPeriodEnd: 1 },
    ).lean();
  });
  for (const sub of await withoutSuspended(ended))
    await inBusiness(sub.businessId, async () => {
      // Cancelled during the trial: it ends there, nothing charged.
      if (sub.cancelAtPeriodEnd)
        return moveSubscription(sub.businessId, "cancelled", { cancelledAt: now, nextChargeAt: null }, { now });
      if (sub.authorizationCode) return chargeDue(sub.businessId, "trial_end", now, { origin });
      const moved = await moveSubscription(sub.businessId, "read_only", { nextChargeAt: null }, { now });
      if (!moved) return;
      for (const owner of await ownersOf(sub.businessId))
        await sendTemplate(
          String(sub.businessId),
          owner.email,
          trialEnded({ name: owner.name, link: `${origin}/settings/billing` }),
          { origin },
        ).catch((error) => console.error("[billing] trial ended", String(sub.businessId), error));
    });
  return ended.length;
}
