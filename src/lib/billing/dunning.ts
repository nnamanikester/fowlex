import { withoutSuspended } from "@/lib/businesses/standing";
import { noteJobFailure } from "@/lib/tenancy/jobs";
import "server-only";

import { platformSettings } from "./platform";
import { moveSubscription, subscriptionOf } from "./subscriptions";
import { noteHealth } from "@/lib/admin/businesses";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin, sendTemplate } from "@/lib/emails/send";
import { paymentFailed, subscriptionReadOnly } from "@/lib/emails/templates";
import { asPlatform, inBusiness } from "@/lib/tenancy/context";
import { SubscriptionModel } from "@/models/subscription";
import { UserModel } from "@/models/user";

/**
 * When a charge for the subscription fails (a renewal, or a trial's end), it is tried again after
 * PlatformSettings.retryDays (1, 3 and 5 days unless the console changes them), counted from the first
 * failure's day in Lagos; each retry has its own reference
 * (`sub_<id>_<yyyymmdd>_r<n>`, src/lib/billing/charge.ts), so none charges twice. The owners are
 * emailed each time, with the way to pay now; the app shows a banner while it's due.
 *
 * After the last retry the business has PlatformSettings.graceDays (grace), then reads only
 * (read_only). Paying at any point (a retry that works, or checkout on the billing page) makes it
 * active at once (applyPaid clears all of this).
 */

/** The start of a Lagos day (UTC+1, no daylight saving), so the daily job meets it whatever minute it runs. */
export const lagosDayStart = (day: string) => new Date(`${day}T00:00:00+01:00`);

/** The active owners of a business, to email. */
export const ownersOf = (businessId: unknown) =>
  UserModel.find({ businessId: String(businessId), role: "owner", status: "active" }, { email: 1, name: 1 }).lean();

const billingLink = (origin: string) => `${origin}/settings/billing`;

async function tellOwners(
  businessId: unknown,
  build: (name: string) => Parameters<typeof sendTemplate>[2],
  origin: string,
) {
  for (const owner of await ownersOf(businessId))
    await sendTemplate(String(businessId), owner.email, build(owner.name), { origin }).catch((error) =>
      console.error("[billing] dunning email", String(businessId), error),
    );
}

/**
 * A charge refused (or no card to charge): `attempt` 0 is the first try, 1 to 3 the retries.
 *
 * - The first: past_due, the retries counted from today, the first one tomorrow.
 * - A retry, with more to come: the next one is set.
 * - The last: grace until PlatformSettings.graceDays from today, then read-only (straight away
 *   with no grace days).
 *
 * Each step is taken once (a second call for the same attempt does nothing), and the owners are
 * told each time.
 */
export async function onChargeFailed(
  businessId: unknown,
  {
    now = new Date(),
    reason = "",
    attempt = 0,
    amountKobo = 0,
    origin = appOrigin(),
  }: { now?: Date; reason?: string; attempt?: number; amountKobo?: number; origin?: string } = {},
) {
  await connectDb();
  const sub = await subscriptionOf(businessId);
  if (!sub) return null;
  // Its last charge failed: at risk in the console's Businesses list.
  await noteHealth(businessId, now);
  const tell = (nextTry: string | null, readOnlyOn: string | null) =>
    tellOwners(
      businessId,
      (name) => paymentFailed({ name, amountKobo, reason, nextTry, readOnlyOn, link: billingLink(origin) }),
      origin,
    );

  // When to try again: the console's days (Settings, Billing), else 1, 3 and 5.
  const { retryDays } = await platformSettings();
  if (attempt === 0) {
    if (sub.status === "past_due" || sub.status === "grace" || sub.status === "read_only") return null;
    const firstDay = lagosToday(now);
    const nextTry = addDays(firstDay, retryDays[0]);
    const moved = await moveSubscription(
      businessId,
      "past_due",
      { nextChargeAt: null, pastDueSince: now, retriesDone: 0, nextRetryAt: lagosDayStart(nextTry), graceEndsAt: null },
      { now },
    );
    if (moved) await tell(nextTry, null);
    return moved;
  }

  if (sub.status !== "past_due" || (sub.retriesDone ?? 0) >= attempt) return null;
  const firstDay = lagosToday(sub.pastDueSince ?? now);
  if (attempt < retryDays.length) {
    const nextTry = addDays(firstDay, retryDays[attempt]);
    const moved = await moveSubscription(
      businessId,
      "past_due",
      { retriesDone: attempt, nextRetryAt: lagosDayStart(nextTry) },
      { now },
    );
    if (moved) await tell(nextTry, null);
    return moved;
  }

  const { graceDays } = await platformSettings();
  const lastDay = addDays(lagosToday(now), graceDays);
  const moved = await moveSubscription(
    businessId,
    "grace",
    { retriesDone: attempt, nextRetryAt: null, graceEndsAt: lagosDayStart(lastDay) },
    { now },
  );
  if (!moved) return null;
  if (graceDays === 0) return endGrace(businessId, now, origin);
  await tell(null, lastDay);
  return moved;
}

/** Grace over: read-only, and the owners are told. */
async function endGrace(businessId: unknown, now: Date, origin: string) {
  const moved = await moveSubscription(businessId, "read_only", { graceEndsAt: null }, { now });
  if (moved) await tellOwners(businessId, (name) => subscriptionReadOnly({ name, link: billingLink(origin) }), origin);
  return moved;
}

/**
 * Daily (runBilling): each past-due subscription whose next retry is due is charged again
 * (`retry`, chargeDue with the retry's own reference), and each whose grace days are over turns
 * read-only. One business's trouble is logged and never stops the rest. Returns how many retries
 * were made and how many turned read-only.
 */
export async function runDunning(
  retry: (businessId: unknown, attempt: number) => Promise<unknown>,
  now = new Date(),
  origin = appOrigin(),
) {
  const [due, overdue] = await asPlatform(async () => {
    await connectDb();
    return Promise.all([
      SubscriptionModel.find(
        { status: "past_due", nextRetryAt: { $ne: null, $lte: now } },
        { businessId: 1, retriesDone: 1 },
      ).lean(),
      SubscriptionModel.find({ status: "grace", graceEndsAt: { $ne: null, $lte: now } }, { businessId: 1 }).lean(),
    ]);
  });
  let retried = 0;
  let readOnly = 0;
  for (const sub of await withoutSuspended(due))
    await inBusiness(sub.businessId, async () => {
      await retry(sub.businessId, (sub.retriesDone ?? 0) + 1);
      retried++;
    }).catch((error) => noteJobFailure(String(sub.businessId), error, "billing: retrying"));
  for (const sub of await withoutSuspended(overdue))
    await inBusiness(sub.businessId, async () => {
      if (await endGrace(sub.businessId, now, origin)) readOnly++;
    }).catch((error) => noteJobFailure(String(sub.businessId), error, "billing: ending grace"));
  return { retried, readOnly };
}
